import type { QueryCacheNotifyEvent, QueryClient, QueryMeta } from "@tanstack/react-query";
import { useQueryClient } from "@tanstack/react-query";
import { createContext, useContext, useEffect, useState, useSyncExternalStore } from "react";
import type { ReactNode } from "react";
import { listenForWake } from "../shell/desktop-navigation";
import { ChangeChannel } from "./channel";
import type { ChangeChannelTarget, ChannelStatus } from "./channel";

export function queryClientTarget(queryClient: QueryClient): ChangeChannelTarget {
  return {
    invalidate: (keys) => {
      for (const queryKey of keys) void queryClient.invalidateQueries({ queryKey });
    },
    invalidateAll: () => void queryClient.invalidateQueries(),
    refetchVisible: () =>
      queryClient.refetchQueries(
        { type: "active", predicate: (query) => !showsOwnErrors(query.meta) },
        { throwOnError: true },
      ),
  };
}

export const OWN_ERRORS_META = { ownErrors: true } as const;

function showsOwnErrors(meta: QueryMeta | undefined): boolean {
  return meta?.["ownErrors"] === true;
}

export function followRead(
  channel: Pick<ChangeChannel, "readSucceeded" | "readFailed">,
  event: QueryCacheNotifyEvent,
): void {
  if (event.type !== "updated") return;
  const { action } = event;
  if (action.type === "success" && action.manual !== true) channel.readSucceeded();
  else if (action.type === "error" && event.query.isActive() && !showsOwnErrors(event.query.meta))
    channel.readFailed();
}

export const LIVE_STATUS: ChannelStatus = {
  connection: "live",
  reason: "unreachable",
  lastReadAt: 0,
  refreshing: false,
};

export class FreshnessStore {
  #status: ChannelStatus;
  #wake: () => void = () => {};
  readonly #listeners = new Set<() => void>();

  constructor(status: ChannelStatus = LIVE_STATUS) {
    this.#status = status;
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  };

  readonly status = (): ChannelStatus => this.#status;

  readonly wake = (): void => this.#wake();

  set(status: ChannelStatus): void {
    if (status === this.#status) return;
    this.#status = status;
    for (const listener of this.#listeners) listener();
  }

  follow(wake: () => void): void {
    this.#wake = wake;
  }
}

const Freshness = createContext<FreshnessStore>(new FreshnessStore());

export function FreshnessProvider({
  store,
  children,
}: {
  store: FreshnessStore;
  children: ReactNode;
}) {
  return <Freshness.Provider value={store}>{children}</Freshness.Provider>;
}

export function useFreshnessValue<T extends string | number | boolean>(
  select: (status: ChannelStatus) => T,
): T {
  const store = useContext(Freshness);
  const read = () => select(store.status());
  return useSyncExternalStore(store.subscribe, read, read);
}

export function useFreshness(): { status: ChannelStatus; wake: () => void } {
  const store = useContext(Freshness);
  const status = useSyncExternalStore(store.subscribe, store.status, store.status);
  return { status, wake: store.wake };
}

interface ChangeSeqMemory {
  seq: number | null;
}

const RenderedChangeSeq = createContext<ChangeSeqMemory>({ seq: null });

export function RenderedChangeSeqProvider({
  seq,
  children,
}: {
  seq: number | null;
  children: ReactNode;
}) {
  const [memory] = useState<ChangeSeqMemory>(() => ({ seq }));
  return <RenderedChangeSeq.Provider value={memory}>{children}</RenderedChangeSeq.Provider>;
}

export function ChangeEventsProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const memory = useContext(RenderedChangeSeq);
  const [store] = useState(() => new FreshnessStore());
  useEffect(() => {
    const channel = new ChangeChannel({
      after: memory.seq,
      open: (url) => new EventSource(url),
      target: queryClientTarget(queryClient),
    });
    const followVisibility = () => {
      if (document.visibilityState === "hidden") channel.hide();
      else channel.show();
    };
    const followFocus = () => channel.show();
    const stopStatus = channel.subscribe((status) => store.set(status));
    const stopReads = queryClient.getQueryCache().subscribe((event) => followRead(channel, event));
    store.follow(() => channel.wake());
    store.set(channel.status);
    channel.start();
    followVisibility();
    const stopWake = listenForWake(() => {
      if (document.visibilityState !== "hidden") channel.wake();
    });
    document.addEventListener("visibilitychange", followVisibility);
    window.addEventListener("pageshow", followVisibility);
    window.addEventListener("focus", followFocus);
    return () => {
      stopWake();
      document.removeEventListener("visibilitychange", followVisibility);
      window.removeEventListener("pageshow", followVisibility);
      window.removeEventListener("focus", followFocus);
      stopStatus();
      stopReads();
      store.follow(() => {});
      memory.seq = channel.lastSeq;
      channel.close();
    };
  }, [memory, queryClient, store]);
  return <FreshnessProvider store={store}>{children}</FreshnessProvider>;
}
