export const WAKE_EVENTS = ["resume", "unlock-screen"] as const;

export type WakeEvent = (typeof WAKE_EVENTS)[number];

export interface WakeEvents {
  on(event: WakeEvent, listener: () => void): unknown;
}

export interface WakeTarget {
  isDestroyed(): boolean;
  webContents: { send(channel: string, ...args: unknown[]): void };
}

export function forwardWake(
  events: WakeEvents,
  channel: string,
  target: () => WakeTarget | undefined,
): void {
  const send = (): void => {
    const window = target();
    if (window === undefined || window.isDestroyed()) return;
    window.webContents.send(channel);
  };
  for (const event of WAKE_EVENTS) events.on(event, send);
}
