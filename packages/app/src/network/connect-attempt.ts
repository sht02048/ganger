import net from "node:net";

export const CONNECT_ATTEMPT_TIMEOUT_MS = 2_500;

export interface ConnectAttemptDefault {
  getDefaultAutoSelectFamilyAttemptTimeout(): number;
  setDefaultAutoSelectFamilyAttemptTimeout(value: number): void;
}

export function lengthenConnectAttempts(target: ConnectAttemptDefault = net): number {
  if (target.getDefaultAutoSelectFamilyAttemptTimeout() < CONNECT_ATTEMPT_TIMEOUT_MS) {
    target.setDefaultAutoSelectFamilyAttemptTimeout(CONNECT_ATTEMPT_TIMEOUT_MS);
  }
  return target.getDefaultAutoSelectFamilyAttemptTimeout();
}
