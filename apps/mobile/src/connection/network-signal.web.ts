import type { NetworkStateSource } from "./app-state";

export const networkSignal: NetworkStateSource = {
  addNetworkStateListener(listener) {
    const online = () => listener({ isConnected: true });
    const offline = () => listener({ isConnected: false });
    globalThis.addEventListener("online", online);
    globalThis.addEventListener("offline", offline);
    return {
      remove: () => {
        globalThis.removeEventListener("online", online);
        globalThis.removeEventListener("offline", offline);
      },
    };
  },
};
