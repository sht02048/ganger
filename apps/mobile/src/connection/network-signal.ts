import { addNetworkStateListener } from "expo-network";

import type { NetworkStateSource } from "./app-state";

export const networkSignal: NetworkStateSource = { addNetworkStateListener };
