import type { QueryKey } from "@tanstack/react-query";
import {
  CALM_IDLE,
  OUTAGE_REVEAL,
  REFRESH_REVEAL,
  calmRevealEnded,
  calmRevealNextChangeAt,
  calmRevealShown,
  calmRevealStarted,
  reconnectDelayMs,
} from "@ganger/core";
import type { CalmReveal } from "@ganger/core";
import { changeMessageSchema, invalidatedKeysOf } from "./invalidation";
import type { ReceivedChange } from "./invalidation";

export const CHANGE_STREAM_PATH = "/api/change-events/stream";
export const CHANGE_BATCH_MS = 100;
export const CHANGE_SILENCE_MS = 40_000;
export const CHANGE_OPEN_TIMEOUT_MS = OUTAGE_REVEAL.delayMs;
export const DISCONNECTED_POLL_MS = 30_000;
export const SHOWN_REFRESH_AFTER_MS = 60_000;

export interface ChangeEventSource {
  readonly readyState: number;
  onopen: ((event: Event) => void) | null;
  onerror: ((event: Event) => void) | null;
  addEventListener(type: string, listener: (event: MessageEvent<string>) => void): void;
  close(): void;
}

export const EVENT_SOURCE_OPEN = 1;
export const EVENT_SOURCE_CLOSED = 2;

export interface ChangeChannelTarget {
  invalidate(keys: ReadonlyArray<QueryKey>): void;
  invalidateAll(): void;
  refetchVisible(): Promise<void>;
}

export interface ChangeChannelOptions {
  after: number | null;
  open: (url: string) => ChangeEventSource;
  target: ChangeChannelTarget;
  path?: string;
}

export type ConnectionState = "live" | "reconnecting" | "down";

export type OutageReason = "unreachable" | "server-error";

export interface ChannelStatus {
  connection: ConnectionState;
  reason: OutageReason;
  lastReadAt: number;
  refreshing: boolean;
}

function parseData(text: string): unknown {
  try {
    const value: unknown = JSON.parse(text);
    return value;
  } catch {
    return null;
  }
}

function seqOf(event: MessageEvent<string>): number | null {
  const seq = Number(event.lastEventId);
  return event.lastEventId !== "" && Number.isSafeInteger(seq) && seq >= 0 ? seq : null;
}

export function changeStreamUrl(path: string, after: number | null): string {
  return after === null ? path : `${path}?after=${after}`;
}

function sameStatus(a: ChannelStatus, b: ChannelStatus): boolean {
  return (
    a.connection === b.connection &&
    a.reason === b.reason &&
    a.lastReadAt === b.lastReadAt &&
    a.refreshing === b.refreshing
  );
}

export class ChangeChannel {
  readonly #options: ChangeChannelOptions;
  readonly #listeners = new Set<(status: ChannelStatus) => void>();
  #source: ChangeEventSource | null = null;
  #lastSeq: number | null;
  #pending: ReceivedChange[] = [];
  #batch: ReturnType<typeof setTimeout> | undefined;
  #silence: ReturnType<typeof setTimeout> | undefined;
  #reopen: ReturnType<typeof setTimeout> | undefined;
  #poll: ReturnType<typeof setInterval> | undefined;
  #statusTimer: ReturnType<typeof setTimeout> | undefined;
  #closed = false;
  #hidden = false;
  #heardAt = Date.now();
  #disconnected = false;
  #failures = 0;
  #serverError = false;
  #reason: OutageReason = "unreachable";
  #outage: CalmReveal = CALM_IDLE;
  #refresh: CalmReveal = CALM_IDLE;
  #reading = 0;
  #lastReadAt = Date.now();
  #status: ChannelStatus;

  constructor(options: ChangeChannelOptions) {
    this.#options = options;
    this.#lastSeq = options.after;
    this.#status = this.#computeStatus(Date.now());
  }

  get disconnected(): boolean {
    return this.#disconnected;
  }

  get lastSeq(): number | null {
    return this.#lastSeq;
  }

  get status(): ChannelStatus {
    return this.#status;
  }

  subscribe(listener: (status: ChannelStatus) => void): () => void {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  start(): void {
    this.#connect();
  }

  close(): void {
    this.#closed = true;
    this.#stop();
    clearTimeout(this.#statusTimer);
    this.#statusTimer = undefined;
  }

  hide(): void {
    if (this.#closed || this.#hidden) return;
    this.#hidden = true;
    clearTimeout(this.#batch);
    this.#flush();
    this.#stop();
    this.#disconnected = false;
    this.#failures = 0;
    this.#serverError = false;
    this.#outage = CALM_IDLE;
    this.#publish();
  }

  show(): void {
    if (this.#closed) return;
    const unheard = Date.now() - this.#heardAt > SHOWN_REFRESH_AFTER_MS;
    if (this.#hidden) {
      this.#hidden = false;
      this.#connect();
    } else if (unheard) {
      this.#reconnectNow();
    }
    if (!unheard) return;
    this.#heardAt = Date.now();
    this.#refetch();
  }

  wake(): void {
    if (this.#closed) return;
    this.#hidden = false;
    this.#heardAt = Date.now();
    this.#reconnectNow();
    this.#refetch();
  }

  readSucceeded(): void {
    this.#lastReadAt = Date.now();
    this.#serverError = false;
    this.#troubleChanged();
  }

  readFailed(): void {
    if (this.#disconnected) return;
    this.#serverError = true;
    this.#troubleChanged(Date.now(), true);
  }

  get #idle(): boolean {
    return this.#closed || this.#hidden;
  }

  #reconnectNow(): void {
    clearTimeout(this.#batch);
    this.#flush();
    this.#stop();
    this.#connect();
    if (this.#disconnected) this.#startPolling();
  }

  #stop(): void {
    this.#source?.close();
    this.#source = null;
    for (const timer of [this.#batch, this.#silence, this.#reopen]) clearTimeout(timer);
    clearInterval(this.#poll);
    this.#batch = undefined;
    this.#silence = undefined;
    this.#reopen = undefined;
    this.#poll = undefined;
  }

  #connect(): void {
    if (this.#idle) return;
    const source = this.#options.open(
      changeStreamUrl(this.#options.path ?? CHANGE_STREAM_PATH, this.#lastSeq),
    );
    this.#source = source;
    source.onopen = () => this.#opened(source);
    source.onerror = () => this.#failed(source);
    source.addEventListener("change", (event) => this.#onChange(event));
    source.addEventListener("ready", (event) => this.#onSeq(event));
    source.addEventListener("heartbeat", () => this.#alive());
    source.addEventListener("reset", (event) => this.#onReset(event));
    const startedAt = Date.now();
    clearTimeout(this.#silence);
    this.#silence = setTimeout(() => this.#lost(startedAt), CHANGE_OPEN_TIMEOUT_MS);
  }

  #onChange(event: MessageEvent<string>): void {
    this.#onSeq(event);
    const change = changeMessageSchema.safeParse(parseData(event.data));
    if (!change.success) return;
    this.#pending.push(change.data);
    this.#batch ??= setTimeout(() => this.#flush(), CHANGE_BATCH_MS);
  }

  #onReset(event: MessageEvent<string>): void {
    this.#onSeq(event);
    this.#pending = [];
    clearTimeout(this.#batch);
    this.#batch = undefined;
    this.#options.target.invalidateAll();
  }

  #onSeq(event: MessageEvent<string>): void {
    this.#alive();
    const seq = seqOf(event);
    if (seq !== null) this.#lastSeq = seq;
  }

  #flush(): void {
    this.#batch = undefined;
    const changes = this.#pending;
    this.#pending = [];
    const keys = invalidatedKeysOf(changes);
    if (keys.length > 0) this.#options.target.invalidate(keys);
  }

  #opened(source: ChangeEventSource): void {
    if (this.#idle || source !== this.#source) return;
    this.#failures = 0;
    this.#alive();
    if (!this.#disconnected) return;
    this.#disconnected = false;
    clearInterval(this.#poll);
    this.#poll = undefined;
    this.#troubleChanged();
    this.#refetch();
  }

  #alive(): void {
    this.#heardAt = Date.now();
    this.#watchSilence();
  }

  #failed(source: ChangeEventSource): void {
    if (this.#idle || source !== this.#source) return;
    if (source.readyState === EVENT_SOURCE_OPEN) return;
    this.#lost();
  }

  #lost(since = Date.now()): void {
    this.#source?.close();
    this.#source = null;
    clearTimeout(this.#silence);
    this.#silence = undefined;
    if (!this.#disconnected) {
      this.#disconnected = true;
      this.#troubleChanged(since);
    }
    this.#startPolling();
    this.#scheduleReopen();
  }

  #watchSilence(): void {
    clearTimeout(this.#silence);
    this.#silence = setTimeout(() => this.#lost(), CHANGE_SILENCE_MS);
  }

  #scheduleReopen(): void {
    if (this.#idle || this.#reopen !== undefined) return;
    const delay = reconnectDelayMs(this.#failures);
    this.#failures += 1;
    this.#reopen = setTimeout(() => {
      this.#reopen = undefined;
      this.#connect();
    }, delay);
  }

  #startPolling(): void {
    if (this.#idle || this.#poll !== undefined) return;
    this.#poll = setInterval(() => this.#refetch(), DISCONNECTED_POLL_MS);
  }

  #refetch(): void {
    const shown = !this.#disconnected;
    if (shown) {
      if (this.#reading === 0)
        this.#refresh = calmRevealStarted(this.#refresh, Date.now(), REFRESH_REVEAL);
      this.#reading += 1;
      this.#publish();
    }
    this.#options.target.refetchVisible().then(
      () => this.#readDone(shown, false),
      () => this.#readDone(shown, true),
    );
  }

  #readDone(shown: boolean, failed: boolean): void {
    if (shown) {
      this.#reading -= 1;
      if (this.#reading === 0)
        this.#refresh = calmRevealEnded(this.#refresh, Date.now(), REFRESH_REVEAL);
    }
    if (this.#closed) return;
    if (failed) this.readFailed();
    else this.#publish();
  }

  #troubleChanged(since = Date.now(), immediate = false): void {
    const now = Date.now();
    const troubled = this.#disconnected || this.#serverError;
    if (troubled) {
      this.#reason = this.#disconnected ? "unreachable" : "server-error";
      this.#outage = calmRevealStarted(this.#outage, since, OUTAGE_REVEAL, immediate);
    } else {
      this.#outage = calmRevealEnded(this.#outage, now, OUTAGE_REVEAL);
    }
    this.#publish();
  }

  #computeStatus(now: number): ChannelStatus {
    const down = calmRevealShown(this.#outage, now, OUTAGE_REVEAL);
    const troubled = this.#disconnected || this.#serverError;
    return {
      connection: down ? "down" : troubled ? "reconnecting" : "live",
      reason: this.#reason,
      lastReadAt: this.#lastReadAt,
      refreshing: calmRevealShown(this.#refresh, now, REFRESH_REVEAL),
    };
  }

  #publish(): void {
    if (this.#closed) return;
    const now = Date.now();
    const next = this.#computeStatus(now);
    this.#scheduleStatus(now);
    if (sameStatus(next, this.#status)) return;
    this.#status = next;
    for (const listener of this.#listeners) listener(next);
  }

  #scheduleStatus(now: number): void {
    clearTimeout(this.#statusTimer);
    this.#statusTimer = undefined;
    const changes = [
      calmRevealNextChangeAt(this.#outage, now, OUTAGE_REVEAL),
      calmRevealNextChangeAt(this.#refresh, now, REFRESH_REVEAL),
    ].filter((at) => at !== null);
    if (changes.length === 0) return;
    this.#statusTimer = setTimeout(() => this.#publish(), Math.min(...changes) - now);
  }
}
