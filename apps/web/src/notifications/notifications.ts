import {
  listNotificationChanges,
  listOpenNotificationEvents,
  notificationCursor,
} from "@ganger/db";
import type { Database, NotificationEventKind } from "@ganger/db";
import { loadNotificationContents } from "@ganger/app/notifications/causes";
import { toNotificationRecord } from "@ganger/app/notifications/feed";
import type { NotificationContent } from "@ganger/app/notifications/content";
import type { NotificationFeed } from "@ganger/app/notifications/feed";

export { syncNotifications } from "@ganger/app/notifications/sync";

export const NOTIFICATION_SYNC_MIN_MS = 1_000;

export function throttledSync(
  sync: () => void,
  clock: () => number,
  minMs = NOTIFICATION_SYNC_MIN_MS,
): () => void {
  let last: number | null = null;
  return () => {
    const at = clock();
    if (last !== null && at - last < minMs) return;
    last = at;
    sync();
  };
}

export function readNotificationFeed(
  db: Database,
  requested: number | null,
  now: Date = new Date(),
  reaches: (kind: NotificationEventKind) => boolean = () => true,
): NotificationFeed {
  const cursor = notificationCursor(db);
  const after = requested !== null && requested > cursor ? null : requested;
  const changed =
    after === null ? listOpenNotificationEvents(db) : listNotificationChanges(db, after);
  const events = changed.filter((event) => reaches(event.kind));
  const contents: ReadonlyMap<string, NotificationContent> = events.some(
    (event) => event.resolvedAt === null,
  )
    ? loadNotificationContents(db, now)
    : new Map();
  return {
    events: events.map((event) => toNotificationRecord(event, contents)),
    cursor: Math.max(cursor, after ?? 0, ...changed.map((event) => event.seq)),
    open: listOpenNotificationEvents(db)
      .filter((event) => reaches(event.kind))
      .map((event) => event.id),
  };
}
