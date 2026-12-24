import type {
  Tracker,
  TrackerConnectionId,
  TrackerLabel,
  TrackerListedTicket,
  TrackerProject,
  TrackerProjectId,
  TrackerState,
} from "@ganger/core";
import { trackerReadGeneration } from "@ganger/db";
import type { Database } from "@ganger/db";

export const TRACKER_READ_FRESH_MS = 30_000;
export const TRACKER_READ_MAX_AGE_MS = 5 * 60_000;

export interface TrackerReadTiming {
  now: () => number;
  freshMs: number;
  maxAgeMs: number;
}

export interface TrackerRead<T> {
  value: T;
  readAt: Date;
  refreshing: boolean;
  failure: { error: unknown } | null;
}

interface Failure {
  error: unknown;
  failedAt: number;
  generation: number;
}

interface Entry<T> {
  value: T;
  fetchedAt: number;
  finishedAt: number;
  generation: number;
  failure: Failure | null;
}

interface Running<T> {
  promise: Promise<Entry<T>>;
  generation: number;
}

class StaleWhileRevalidate<T> {
  readonly #entries = new Map<string, Entry<T>>();
  readonly #running = new Map<string, Running<T>>();
  readonly #timing: TrackerReadTiming;

  constructor(timing: TrackerReadTiming) {
    this.#timing = timing;
  }

  async refresh(key: string, generation: number, fetch: () => Promise<T>): Promise<T> {
    return (await this.#fetch(key, generation, fetch)).value;
  }

  async readCurrent(key: string, generation: number, fetch: () => Promise<T>): Promise<T> {
    const entry = this.#entries.get(key);
    if (entry !== undefined && entry.generation === generation) {
      const age = this.#timing.now() - entry.fetchedAt;
      if (age < this.#timing.freshMs) return entry.value;
      if (age < this.#timing.maxAgeMs) {
        this.#fetchBehind(key, generation, fetch);
        return entry.value;
      }
    }
    return (await this.#fetch(key, generation, fetch)).value;
  }

  async readPastFirst(
    key: string,
    generation: number,
    fetch: () => Promise<T>,
  ): Promise<TrackerRead<T>> {
    const entry = this.#entries.get(key);
    if (entry === undefined) return toRead(await this.#fetch(key, generation, fetch), false);
    if (this.#isFresh(entry, generation) || this.#failedJustNow(entry, generation))
      return toRead(entry, false);
    if (!this.#running.has(key)) this.#fetchBehind(key, generation, fetch);
    return toRead(entry, true);
  }

  async readNew(key: string, generation: number, fetch: () => Promise<T>): Promise<TrackerRead<T>> {
    const entry = this.#entries.get(key);
    if (entry !== undefined && this.#isFresh(entry, generation)) return toRead(entry, false);
    try {
      return toRead(await this.#fetch(key, generation, fetch), false);
    } catch (error) {
      const past = this.#entries.get(key);
      if (past === undefined) throw error;
      return toRead(past, false);
    }
  }

  get size(): number {
    return this.#entries.size;
  }

  #isFresh(entry: Entry<T>, generation: number): boolean {
    return (
      entry.generation === generation &&
      this.#timing.now() - entry.finishedAt < this.#timing.freshMs
    );
  }

  #failedJustNow({ failure }: Entry<T>, generation: number): boolean {
    return (
      failure !== null &&
      failure.generation === generation &&
      this.#timing.now() - failure.failedAt < this.#timing.freshMs
    );
  }

  #fetchBehind(key: string, generation: number, fetch: () => Promise<T>): void {
    this.#fetch(key, generation, fetch).catch(() => undefined);
  }

  #fetch(key: string, generation: number, fetch: () => Promise<T>): Promise<Entry<T>> {
    const running = this.#running.get(key);
    if (running !== undefined && running.generation === generation) return running.promise;
    const fetchedAt = this.#timing.now();
    const promise = fetch()
      .then(
        (value) => {
          const read: Entry<T> = {
            value,
            fetchedAt,
            finishedAt: this.#timing.now(),
            generation,
            failure: null,
          };
          const current = this.#entries.get(key);
          if (current === undefined || current.generation <= generation)
            this.#entries.set(key, read);
          return read;
        },
        (error: unknown) => {
          const past = this.#entries.get(key);
          if (past !== undefined && past.generation <= generation)
            this.#entries.set(key, {
              ...past,
              failure: { error, failedAt: this.#timing.now(), generation },
            });
          throw error;
        },
      )
      .finally(() => {
        if (this.#running.get(key)?.promise === promise) this.#running.delete(key);
      });
    this.#running.set(key, { promise, generation });
    return promise;
  }
}

function toRead<T>(entry: Entry<T>, refreshing: boolean): TrackerRead<T> {
  return {
    value: entry.value,
    readAt: new Date(entry.fetchedAt),
    refreshing,
    failure: entry.failure === null ? null : { error: entry.failure.error },
  };
}

export interface ProjectTickets {
  tickets: ReadonlyArray<TrackerListedTicket>;
  more: boolean;
}

export interface TrackerReadTarget {
  connection: TrackerConnectionId;
  projectId: TrackerProjectId;
}

export interface TrackerReadOptions {
  needNew?: boolean;
}

interface ConnectionReads {
  tickets: StaleWhileRevalidate<ProjectTickets>;
  projects: StaleWhileRevalidate<ReadonlyArray<TrackerProject>>;
  labels: StaleWhileRevalidate<ReadonlyArray<TrackerLabel>>;
  states: StaleWhileRevalidate<ReadonlyArray<TrackerState>>;
}

function readWith<T>(
  reads: StaleWhileRevalidate<T>,
  key: string,
  generation: number,
  fetch: () => Promise<T>,
  { needNew = false }: TrackerReadOptions,
): Promise<TrackerRead<T>> {
  return needNew
    ? reads.readNew(key, generation, fetch)
    : reads.readPastFirst(key, generation, fetch);
}

export class TrackerReads {
  readonly #connections = new Map<TrackerConnectionId, ConnectionReads>();
  readonly #timing: TrackerReadTiming;

  constructor(timing: Partial<TrackerReadTiming> = {}) {
    this.#timing = {
      now: timing.now ?? Date.now,
      freshMs: timing.freshMs ?? TRACKER_READ_FRESH_MS,
      maxAgeMs: timing.maxAgeMs ?? TRACKER_READ_MAX_AGE_MS,
    };
  }

  wrap(
    db: Database,
    connection: TrackerConnectionId,
    tracker: Tracker,
    options: { fresh?: boolean } = {},
  ): Tracker {
    const reads = this.#readsOf(connection);
    const generation = () => trackerReadGeneration(db, connection);
    const readProjects = (fetch: () => Promise<ReadonlyArray<TrackerProject>>) =>
      options.fresh === true
        ? reads.projects.refresh("", generation(), fetch)
        : reads.projects.readCurrent("", generation(), fetch);
    return {
      kind: tracker.kind,
      checkConnection: () => tracker.checkConnection(),
      verifyWebhook: (input) => tracker.verifyWebhook(input),
      getTicket: (key) => tracker.getTicket(key),
      listProjectTickets: (projectId, scope, page) =>
        tracker.listProjectTickets(projectId, scope, page),
      listLabeledTickets: (input) => tracker.listLabeledTickets(input),
      listComments: (key, page) => tracker.listComments(key, page),
      listProjects: () => readProjects(() => tracker.listProjects()),
      listLabels: (projectId) =>
        reads.labels.readCurrent(projectId, generation(), () => tracker.listLabels(projectId)),
      createLabel: (input) => tracker.createLabel(input),
      listStates: (projectId) =>
        reads.states.readCurrent(projectId, generation(), () => tracker.listStates(projectId)),
      setState: (key, stateId) => tracker.setState(key, stateId),
      addComment: (key, body) => tracker.addComment(key, body),
    };
  }

  projectTickets(
    db: Database,
    { connection, projectId }: TrackerReadTarget,
    fetch: () => Promise<ProjectTickets>,
    options: TrackerReadOptions = {},
  ): Promise<TrackerRead<ProjectTickets>> {
    return readWith(
      this.#readsOf(connection).tickets,
      projectId,
      trackerReadGeneration(db, connection),
      fetch,
      options,
    );
  }

  projectLabels(
    db: Database,
    { connection, projectId }: TrackerReadTarget,
    fetch: () => Promise<ReadonlyArray<TrackerLabel>>,
    options: TrackerReadOptions = {},
  ): Promise<TrackerRead<ReadonlyArray<TrackerLabel>>> {
    return readWith(
      this.#readsOf(connection).labels,
      projectId,
      trackerReadGeneration(db, connection),
      fetch,
      options,
    );
  }

  entryCount(): number {
    let count = 0;
    for (const reads of this.#connections.values())
      count += reads.tickets.size + reads.projects.size + reads.labels.size + reads.states.size;
    return count;
  }

  #readsOf(connection: TrackerConnectionId): ConnectionReads {
    let reads = this.#connections.get(connection);
    if (reads === undefined) {
      reads = {
        tickets: new StaleWhileRevalidate(this.#timing),
        projects: new StaleWhileRevalidate(this.#timing),
        labels: new StaleWhileRevalidate(this.#timing),
        states: new StaleWhileRevalidate(this.#timing),
      };
      this.#connections.set(connection, reads);
    }
    return reads;
  }
}
