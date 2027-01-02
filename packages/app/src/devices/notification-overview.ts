import { reportsFailure } from "../notifications/causes.js";
import {
  NOTIFICATION_HISTORY_DAYS,
  NOTIFICATION_HISTORY_LIMIT,
  notificationKindReaches,
  notificationOverviewSchema,
} from "@ganger/api";
import type {
  V1NotificationHistoryItem,
  V1NotificationOverview,
  V1NotificationTodo,
} from "@ganger/api";
import type { RunId } from "@ganger/core";
import {
  getRun,
  getRunWithRecords,
  listOpenNotificationEvents,
  listResolvedNotificationEvents,
  NOTIFICATION_EVENT_KINDS,
} from "@ganger/db";
import type { Database, StoredNotificationEvent } from "@ganger/db";
import { loadHomePage } from "../home/load.js";
import { todoTagOf } from "../home/model.js";
import type { HomePage, HomeRun } from "../home/model.js";
import { loadNotificationContents } from "../notifications/causes.js";
import { todoLine } from "../notifications/content.js";
import type { NotificationContent } from "../notifications/content.js";
import { toNotificationRecord } from "../notifications/feed.js";
import { ALL_WORKSPACES } from "../shell/model.js";
import { localTimeZone } from "../time-zone.js";
import { toV1DashboardRun } from "./dashboard.js";

const DAY_MS = 24 * 60 * 60 * 1000;

export interface NotificationOverviewInput {
  page: HomePage;
  reportOf: (runId: RunId) => string | null;
  openEvents: ReadonlyArray<StoredNotificationEvent>;
  contents: ReadonlyMap<string, NotificationContent>;
  resolvedEvents: ReadonlyArray<StoredNotificationEvent>;
  ticketTitleOf: (runId: RunId) => string | null;
}

function sinceMs(run: HomeRun): number | null {
  switch (run.state) {
    case "waiting-for-input":
      return run.waitingMs;
    case "disconnected":
      return run.unreachableMs;
    case "ended":
      return run.endedAgoMs;
    case "queued":
    case "running":
    case "paused":
      return null;
  }
}

function newestFirst(a: HomeRun, b: HomeRun): number {
  return (sinceMs(a) ?? Number.POSITIVE_INFINITY) - (sinceMs(b) ?? Number.POSITIVE_INFINITY);
}

function toTodo(
  run: HomeRun,
  reportOf: NotificationOverviewInput["reportOf"],
): V1NotificationTodo[] {
  const kind = todoTagOf(run);
  if (kind === null) return [];
  const report =
    run.state === "ended" && (run.summary === "needs-check" || reportsFailure(run.agentResult))
      ? reportOf(run.id)
      : null;
  return [{ kind, line: todoLine(run, report), run: toV1DashboardRun(run) }];
}

function toHistoryItem(
  event: StoredNotificationEvent,
  ticketTitleOf: NotificationOverviewInput["ticketTitleOf"],
): V1NotificationHistoryItem[] {
  if (event.resolvedAt === null) return [];
  return [
    {
      id: event.id,
      kind: event.kind,
      target: event.target,
      subject: event.subject,
      title: event.target.kind === "run" ? ticketTitleOf(event.target.runId) : null,
      createdAt: event.createdAt.toISOString(),
      resolvedAt: event.resolvedAt.toISOString(),
    },
  ];
}

export function toV1NotificationOverview(input: NotificationOverviewInput): V1NotificationOverview {
  const todo = input.page.attention
    .map(({ run }) => run)
    .toSorted(newestFirst)
    .flatMap((run) => toTodo(run, input.reportOf));
  return notificationOverviewSchema.parse({
    todoCount: todo.length,
    todo,
    runners: input.openEvents
      .filter((event) => event.target.kind === "runner")
      .toSorted((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .map((event) => toNotificationRecord(event, input.contents)),
    history: input.resolvedEvents.flatMap((event) => toHistoryItem(event, input.ticketTitleOf)),
  });
}

export function loadV1NotificationOverview(
  db: Database,
  now: Date,
  clientContractVersion: number | null = null,
): V1NotificationOverview {
  const reaches = (event: StoredNotificationEvent) =>
    notificationKindReaches(event.kind, clientContractVersion);
  const openEvents = listOpenNotificationEvents(db).filter(reaches);
  return toV1NotificationOverview({
    page: loadHomePage(db, ALL_WORKSPACES, now, localTimeZone()),
    reportOf: (runId) => getRunWithRecords(db, runId)?.records.reportBody ?? null,
    openEvents,
    contents: openEvents.some((event) => event.target.kind === "runner")
      ? loadNotificationContents(db, now)
      : new Map(),
    resolvedEvents: listResolvedNotificationEvents(
      db,
      new Date(now.getTime() - NOTIFICATION_HISTORY_DAYS * DAY_MS),
      NOTIFICATION_HISTORY_LIMIT,
      NOTIFICATION_EVENT_KINDS.filter((kind) =>
        notificationKindReaches(kind, clientContractVersion),
      ),
    ),
    ticketTitleOf: (runId) => getRun(db, runId)?.ticketTitle ?? null,
  });
}
