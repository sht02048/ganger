import type { AppDashboard, AppNotificationOverview } from "@ganger/api";
import { useEffect, useRef, useState } from "react";

import type { V1PushClient } from "../connection/client";
import { gangerNotifications, resolvedNotifications } from "./push-data";
import type { BadgeFailure, BadgeSync, PushDevicePort } from "./push-port";

export function todoCountOf({ summary }: AppDashboard): number {
  const { check, answer, stopped } = summary.todo;
  return check + answer + stopped;
}

export function appBadgeCount({
  pushEnabled,
  allWorkspaces,
  notifications = null,
}: {
  pushEnabled: boolean | null;
  allWorkspaces: AppDashboard | null;
  notifications?: AppNotificationOverview | null;
}): number | null {
  if (pushEnabled === false) return 0;
  if (pushEnabled === null) return null;
  if (notifications?.supported === true) return notifications.todoCount;
  if (allWorkspaces === null) return null;
  return todoCountOf(allWorkspaces);
}

export type OpenNotificationsReader = Pick<V1PushClient, "openNotificationEvents">;

async function notificationsToDismiss({
  device,
  client,
  deviceId,
  pushEnabled,
}: {
  device: PushDevicePort;
  client: OpenNotificationsReader;
  deviceId: string | null;
  pushEnabled: boolean;
}): Promise<string[]> {
  const presented = await device.presentedNotifications().catch(() => []);
  if (presented.length === 0) return [];
  if (!pushEnabled) return gangerNotifications(presented);
  if (deviceId === null) return [];
  const reply = await client.openNotificationEvents();
  if (!reply.ok) return [];
  return resolvedNotifications(presented, { device: deviceId, open: reply.data.open });
}

async function badgeFailureOf(
  device: PushDevicePort,
  applied: boolean,
  after: number | null,
  target: number,
): Promise<BadgeFailure | null> {
  if (!applied) return (await device.badgeAllowed()) === false ? "badge-off" : "rejected";
  return after !== null && after !== target ? "not-applied" : null;
}

export async function matchBadge(
  device: PushDevicePort,
  target: number,
  now: () => Date,
): Promise<BadgeSync> {
  const before = await device.badgeCount().catch(() => null);
  try {
    const applied = await device.setBadgeCount(target);
    const after = await device.badgeCount().catch(() => null);
    const failure = await badgeFailureOf(device, applied, after, target);
    return { before, target, ok: failure === null, after, at: now().toISOString(), failure };
  } catch {
    return { before, target, ok: false, after: null, at: now().toISOString(), failure: "error" };
  }
}

export async function tidyNotifications({
  device,
  client,
  deviceId,
  pushEnabled,
  todoCount,
  now = () => new Date(),
}: {
  device: PushDevicePort;
  client: OpenNotificationsReader;
  deviceId: string | null;
  pushEnabled: boolean;
  todoCount: number;
  now?: () => Date;
}): Promise<BadgeSync> {
  const stale = await notificationsToDismiss({ device, client, deviceId, pushEnabled }).catch(
    () => [],
  );
  if (stale.length > 0) await device.dismissNotifications(stale).catch(() => undefined);
  return matchBadge(device, pushEnabled ? todoCount : 0, now);
}

function sameOutcome(previous: BadgeSync | null, next: BadgeSync): boolean {
  return (
    previous !== null &&
    previous.target === next.target &&
    previous.ok === next.ok &&
    previous.after === next.after &&
    previous.failure === next.failure
  );
}

export function useAppBadge({
  device,
  client,
  deviceId,
  pushEnabled,
  allWorkspaces,
  notifications = null,
  foreground,
}: {
  device: PushDevicePort;
  client: OpenNotificationsReader;
  deviceId: string | null;
  pushEnabled: boolean | null;
  allWorkspaces: AppDashboard | null;
  notifications?: AppNotificationOverview | null;
  foreground: boolean;
}): BadgeSync | null {
  const [lastSync, setLastSync] = useState<BadgeSync | null>(null);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const mounted = useRef(true);
  const remembered = useRef<BadgeSync | null>(null);

  useEffect(() => {
    mounted.current = true;
    void device
      .lastBadgeSync()
      .catch(() => null)
      .then((stored) => {
        if (mounted.current && stored !== null) {
          setLastSync((current) => current ?? stored);
        }
      });
    return () => {
      mounted.current = false;
    };
  }, [device]);

  const count = appBadgeCount({ pushEnabled, allWorkspaces, notifications });
  useEffect(() => {
    if (!foreground || count === null || pushEnabled === null) return;
    const enabled = pushEnabled;
    queue.current = queue.current
      .then(async () => {
        const sync = await tidyNotifications({
          device,
          client,
          deviceId,
          pushEnabled: enabled,
          todoCount: count,
        });
        if (mounted.current) setLastSync(sync);
        if (sameOutcome(remembered.current, sync)) return;
        remembered.current = sync;
        await device.rememberBadgeSync(sync);
      })
      .catch(() => undefined);
  }, [device, client, deviceId, pushEnabled, count, allWorkspaces, notifications, foreground]);

  return lastSync;
}

export function useClearedAppBadge(device: PushDevicePort, clearingScreen: string | null): void {
  useEffect(() => {
    if (clearingScreen !== null) void device.setBadgeCount(0);
  }, [device, clearingScreen]);
}
