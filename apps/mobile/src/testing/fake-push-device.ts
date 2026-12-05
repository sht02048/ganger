import { pushDevice as webPushDevice } from "../notifications/push-device.web";
import type { BadgeSync, PresentedPush, PushDevicePort } from "../notifications/push-port";

export type DeviceCall =
  | { kind: "dismiss"; identifiers: string[] }
  | { kind: "badge"; count: number };

export function fakePushDevice(
  options: {
    presented?: PresentedPush[];
    badge?: number;
    applies?: boolean;
    badgeAllowed?: boolean | null;
    stored?: BadgeSync | null;
    overrides?: Partial<PushDevicePort>;
  } = {},
) {
  const calls: DeviceCall[] = [];
  const state = {
    presented: [...(options.presented ?? [])],
    badge: options.badge ?? 0,
    applies: options.applies ?? true,
    stored: options.stored ?? null,
    calls,
  };
  const device: PushDevicePort = {
    ...webPushDevice,
    supported: true,
    permission: () => Promise.resolve("granted"),
    presentedNotifications: () => Promise.resolve([...state.presented]),
    dismissNotifications: (identifiers) => {
      state.calls.push({ kind: "dismiss", identifiers: [...identifiers] });
      const dismissed = new Set(identifiers);
      state.presented = state.presented.filter(({ identifier }) => !dismissed.has(identifier));
      return Promise.resolve();
    },
    badgeCount: () => Promise.resolve(state.badge),
    badgeAllowed: () => Promise.resolve(options.badgeAllowed ?? true),
    setBadgeCount: (count) => {
      state.calls.push({ kind: "badge", count });
      if (state.applies) state.badge = count;
      return Promise.resolve(state.applies);
    },
    lastBadgeSync: () => Promise.resolve(state.stored),
    rememberBadgeSync: (sync) => {
      state.stored = sync;
      return Promise.resolve();
    },
    ...options.overrides,
  };
  return { device, state };
}
