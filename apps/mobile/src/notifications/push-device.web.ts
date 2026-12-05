import type { PushDevicePort } from "./push-port";

export const pushDevice: PushDevicePort = {
  supported: false,
  permission: () => Promise.resolve("denied"),
  requestPermission: () => Promise.resolve("denied"),
  pushAddress: () => Promise.resolve(null),
  subscribeResponses: () => () => undefined,
  presentedNotifications: () => Promise.resolve([]),
  dismissNotifications: () => Promise.resolve(),
  badgeCount: () => Promise.resolve(null),
  badgeAllowed: () => Promise.resolve(null),
  setBadgeCount: () => Promise.resolve(true),
  lastBadgeSync: () => Promise.resolve(null),
  rememberBadgeSync: () => Promise.resolve(),
};

export function setUpPushHandling(): void {
  return undefined;
}
