export const NOTIFICATION_EVENT_KINDS = [
  "question",
  "permission",
  "human-check",
  "failed",
  "finished",
  "disconnected",
  "runner-offline",
  "runner-auth",
  "runner-usage-limit",
  "late-signal",
] as const;

export type NotificationEventKind = (typeof NOTIFICATION_EVENT_KINDS)[number];
