import type { NetworkStateSource } from "./app-state";

export const networkSignal: NetworkStateSource = {
  addNetworkStateListener(listener) {
    const online = () => listener({ isConnected: true });
    globalThis.addEventListener("online", online);
    return { remove: () => globalThis.removeEventListener("online", online) };
  },
};
