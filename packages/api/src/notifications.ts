import { z } from "zod";
import { TODO_TAGS, dashboardRunSchema } from "./dashboard.js";
import { v1ResponseSchema } from "./envelope.js";

export const V1_NOTIFICATION_PATHS = {
  feed: "/api/v1/notification-events",
  stream: "/api/v1/notification-events/stream",
  overview: "/api/v1/notifications",
} as const;

export const NOTIFICATION_OVERVIEW_MIN_CONTRACT_VERSION = 9;
export const LATE_SIGNAL_MIN_CONTRACT_VERSION = 11;
export const FINISHED_MIN_CONTRACT_VERSION = 12;
export const NOTIFICATION_HISTORY_DAYS = 7;
export const NOTIFICATION_HISTORY_LIMIT = 50;

export function v1NotificationEventPath(id: number): string {
  return `${V1_NOTIFICATION_PATHS.feed}/${id}`;
}

export const NOTIFICATION_KINDS = [
  "question",
  "permission",
  "human-check",
  "failed",
  "finished",
  "disconnected",
  "late-signal",
  "runner-offline",
  "runner-auth",
  "runner-usage-limit",
] as const;
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

export function notificationKindReaches(
  kind: NotificationKind,
  clientContractVersion: number | null,
): boolean {
  const since = minContractVersionOf(kind);
  return since === null || (clientContractVersion !== null && clientContractVersion >= since);
}

function minContractVersionOf(kind: NotificationKind): number | null {
  if (kind === "late-signal") return LATE_SIGNAL_MIN_CONTRACT_VERSION;
  if (kind === "finished") return FINISHED_MIN_CONTRACT_VERSION;
  return null;
}

export const notificationTargetSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("run"),
    runId: z.string(),
    workspaceId: z.string(),
    ticketKey: z.string(),
  }),
  z.object({ kind: z.literal("runner"), runnerId: z.string() }),
]);

export const notificationRecordSchema = z.object({
  id: z.number().int().positive(),
  seq: z.number().int().positive(),
  kind: z.enum(NOTIFICATION_KINDS),
  target: notificationTargetSchema,
  subject: z.string(),
  detail: z.string().nullable(),
  ticketTitle: z.string().nullable().optional(),
  body: z.string().nullable().optional(),
  createdAt: z.iso.datetime(),
  resolvedAt: z.iso.datetime().nullable(),
});
export type NotificationRecord = z.infer<typeof notificationRecordSchema>;

export const notificationReadySchema = z.object({
  cursor: z.number().int().nonnegative(),
  open: z.array(z.number().int().positive()),
});
export type NotificationReady = z.infer<typeof notificationReadySchema>;

export const notificationFeedSchema = notificationReadySchema.extend({
  events: z.array(z.unknown()).transform((items) =>
    items.flatMap((item) => {
      const parsed = notificationRecordSchema.safeParse(item);
      return parsed.success ? [parsed.data] : [];
    }),
  ),
});
export type NotificationFeed = z.infer<typeof notificationFeedSchema>;

export const notificationFeedResponseSchema = v1ResponseSchema(notificationFeedSchema);
export const notificationEventResponseSchema = v1ResponseSchema(notificationRecordSchema);

export const notificationTodoSchema = z.object({
  kind: z.enum(TODO_TAGS),
  line: z.string(),
  run: dashboardRunSchema,
});
export type V1NotificationTodo = z.infer<typeof notificationTodoSchema>;

export const notificationHistoryItemSchema = z.object({
  id: z.number().int().positive(),
  kind: z.enum(NOTIFICATION_KINDS),
  target: notificationTargetSchema,
  subject: z.string(),
  title: z.string().nullable(),
  createdAt: z.iso.datetime(),
  resolvedAt: z.iso.datetime(),
});
export type V1NotificationHistoryItem = z.infer<typeof notificationHistoryItemSchema>;

export const notificationOverviewSchema = z.object({
  todoCount: z.number().int().nonnegative(),
  todo: z.array(notificationTodoSchema),
  runners: z.array(notificationRecordSchema),
  history: z.array(notificationHistoryItemSchema),
});
export type V1NotificationOverview = z.infer<typeof notificationOverviewSchema>;

export const notificationOverviewResponseSchema = v1ResponseSchema(notificationOverviewSchema);

export function eventPushId(eventId: number): string {
  return `event-${eventId}`;
}

export function bundlePushId(firstEventId: number): string {
  return `bundle-${firstEventId}`;
}

const pushIdSchema = z.string().regex(/^(?:event|bundle)-[1-9]\d*$/u);

export const pushDataSchema = z.union([
  z.strictObject({
    device: z.string().min(1),
    eventId: z.number().int().positive(),
    replaces: z.array(pushIdSchema).optional(),
  }),
  z.strictObject({
    device: z.string().min(1),
    bundleId: pushIdSchema,
    replaces: z.array(pushIdSchema).optional(),
  }),
  z.strictObject({ device: z.string().min(1), clear: z.array(pushIdSchema).min(1) }),
]);
export type PushData = z.infer<typeof pushDataSchema>;
