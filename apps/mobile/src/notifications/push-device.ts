import Constants from "expo-constants";
import * as Notifications from "expo-notifications";
import * as SecureStore from "expo-secure-store";
import * as TaskManager from "expo-task-manager";
import { z } from "zod";

import {
  RETIRED_ACTION_CATEGORIES,
  notificationsToDismiss,
  parseBackgroundPush,
} from "./push-data";
import { clearTaskFailureOf, parseBadgeSync } from "./push-diagnostics";
import type { ClearTaskStage } from "./push-diagnostics";
import type { PushDevicePort, PushPermission } from "./push-port";

const CLEAR_TASK = "ganger.clear-notifications";
const BADGE_SYNC_KEY = "ganger.badge-sync";
const CLEAR_TASK_FAILURE_KEY = "ganger.clear-task-failure";
const STORE_OPTIONS = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY };

async function rememberClearTaskFailure(stage: ClearTaskStage, error: unknown): Promise<void> {
  const failure = clearTaskFailureOf(stage, error, new Date());
  await SecureStore.setItemAsync(
    CLEAR_TASK_FAILURE_KEY,
    JSON.stringify(failure),
    STORE_OPTIONS,
  ).catch(() => undefined);
}

const easConfigSchema = z.object({ eas: z.object({ projectId: z.string().min(1) }) });

function projectId(): string | null {
  const parsed = easConfigSchema.safeParse(Constants.expoConfig?.extra);
  return parsed.success ? parsed.data.eas.projectId : null;
}

function permissionOf(status: Notifications.PermissionStatus): PushPermission {
  if (status === Notifications.PermissionStatus.GRANTED) return "granted";
  return status === Notifications.PermissionStatus.DENIED ? "denied" : "undetermined";
}

async function dismiss(push: { device: string; clear: ReadonlyArray<string> }): Promise<void> {
  const presented = await Notifications.getPresentedNotificationsAsync();
  const identifiers = notificationsToDismiss(
    presented.map(({ request }) => ({
      identifier: request.identifier,
      data: request.content.data,
    })),
    push,
  );
  await Promise.all(identifiers.map((id) => Notifications.dismissNotificationAsync(id)));
}

export function setUpPushHandling(): void {
  Notifications.setNotificationHandler({
    handleNotification: () =>
      Promise.resolve({
        shouldPlaySound: true,
        shouldSetBadge: false,
        shouldShowBanner: true,
        shouldShowList: true,
      }),
  });
  TaskManager.defineTask<Notifications.NotificationTaskPayload>(
    CLEAR_TASK,
    async ({ data, error }) => {
      if (error) {
        await rememberClearTaskFailure("task", error);
        return;
      }
      const push = parseBackgroundPush(data);
      if (push === null || !("clear" in push)) return;
      await dismiss(push).catch((failure: unknown) => rememberClearTaskFailure("task", failure));
    },
  );
  void Notifications.registerTaskAsync(CLEAR_TASK).catch((failure: unknown) =>
    rememberClearTaskFailure("register", failure),
  );
  for (const category of RETIRED_ACTION_CATEGORIES) {
    void Notifications.deleteNotificationCategoryAsync(category).catch(() => false);
  }
}

export const pushDevice: PushDevicePort = {
  supported: true,
  permission: async () => permissionOf((await Notifications.getPermissionsAsync()).status),
  requestPermission: async () =>
    permissionOf((await Notifications.requestPermissionsAsync()).status),
  pushAddress: async () => {
    const id = projectId();
    if (id === null) return null;
    try {
      return (await Notifications.getExpoPushTokenAsync({ projectId: id })).data;
    } catch {
      return null;
    }
  },
  subscribeResponses: (handler) => {
    const deliver = (response: Notifications.NotificationResponse) => {
      handler({ data: response.notification.request.content.data });
      Notifications.clearLastNotificationResponse();
    };
    const last = Notifications.getLastNotificationResponse();
    if (last !== null) deliver(last);
    const subscription = Notifications.addNotificationResponseReceivedListener(deliver);
    return () => subscription.remove();
  },
  presentedNotifications: async () =>
    (await Notifications.getPresentedNotificationsAsync()).map(({ request }) => ({
      identifier: request.identifier,
      data: request.content.data,
    })),
  dismissNotifications: async (identifiers) => {
    await Promise.all(identifiers.map((id) => Notifications.dismissNotificationAsync(id)));
  },
  badgeCount: () => Notifications.getBadgeCountAsync().catch(() => null),
  badgeAllowed: async () => {
    const permissions = await Notifications.getPermissionsAsync().catch(() => null);
    return permissions?.ios?.allowsBadge ?? null;
  },
  setBadgeCount: (count) => Notifications.setBadgeCountAsync(count).catch(() => false),
  lastBadgeSync: async () =>
    parseBadgeSync(await SecureStore.getItemAsync(BADGE_SYNC_KEY, STORE_OPTIONS).catch(() => null)),
  rememberBadgeSync: async (sync) => {
    await SecureStore.setItemAsync(BADGE_SYNC_KEY, JSON.stringify(sync), STORE_OPTIONS);
  },
};
