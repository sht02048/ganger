import { inTransaction, syncNotificationEvents } from "@ganger/db";
import type { Database, NotificationSyncResult } from "@ganger/db";
import { log } from "@ganger/log";
import { loadNotificationCauses } from "./causes.js";

export function syncNotifications(db: Database, now: Date): NotificationSyncResult {
  return inTransaction(db, () => syncNotificationEvents(db, loadNotificationCauses(db, now), now));
}

export function syncNotificationsAfterWrite(db: Database, now: Date): void {
  try {
    syncNotifications(db, now);
  } catch (error) {
    log().warn("notifications.sync_failed", { error });
  }
}
