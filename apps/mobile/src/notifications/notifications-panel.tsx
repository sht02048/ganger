import { NOTIFICATION_HISTORY_DAYS } from "@ganger/api";
import type {
  AppNotificationHistoryItem,
  AppNotificationOverview,
  AppNotificationRecord,
  AppNotificationTodo,
} from "@ganger/api";
import { sheetTabs } from "@ganger/app/sheet-tabs";
import type { SheetTab } from "@ganger/app/sheet-tabs";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import type { DashboardRun } from "../dashboard/model";
import { Card, CardInfo, StatusPill } from "../design/components";
import type { PillStatus } from "../design/components";
import { Text } from "../design/text";
import { space } from "../design/tokens";
import { formatAgo } from "../format";
import { t } from "../i18n";
import type { MessageKey } from "../i18n";
import { openedTabFor } from "../runs/sheet-tab";
import type { WorkspaceOption } from "../screen-model";

export type NotificationOverview = Extract<AppNotificationOverview, { supported: true }>;

const KINDS = [
  "question",
  "permission",
  "human-check",
  "waiting-for-input",
  "failed",
  "needs-check",
  "finished",
  "disconnected",
  "late-signal",
  "runner-offline",
  "runner-auth",
  "runner-usage-limit",
] as const;
type KnownKind = (typeof KINDS)[number];

const RUNNER_KINDS = ["runner-offline", "runner-auth", "runner-usage-limit"] as const;
type RunnerKind = (typeof RUNNER_KINDS)[number];

const ANSWER_KINDS: ReadonlyArray<string> = [
  "question",
  "permission",
  "human-check",
  "waiting-for-input",
];

function knownKind(kind: string): KnownKind | null {
  return KINDS.find((known) => known === kind) ?? null;
}

function runnerKind(kind: string): RunnerKind | null {
  return RUNNER_KINDS.find((known) => known === kind) ?? null;
}

export function kindLabel(kind: string): string {
  const known = knownKind(kind);
  return t(`notifications.kind.${known ?? "unknown"}`);
}

export function kindPill(kind: string): PillStatus {
  const known = knownKind(kind);
  switch (known) {
    case "runner-offline":
      return "offline";
    case "runner-auth":
    case "runner-usage-limit":
      return "runner-issue";
    case "finished":
      return "succeeded";
    case null:
      return "unknown";
    case "question":
    case "permission":
    case "human-check":
    case "waiting-for-input":
    case "failed":
    case "needs-check":
    case "disconnected":
    case "late-signal":
      return known;
  }
}

function agoFrom(ms: number, now: number): string {
  return formatAgo(new Date(now - ms).toISOString(), ms);
}

function agoAt(at: string, now: number): string {
  return formatAgo(at, Math.max(0, now - new Date(at).getTime()));
}

function sinceMs(run: DashboardRun): number | null {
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
    case "unknown":
      return null;
  }
}

export function todoSheetTab(todo: AppNotificationTodo): SheetTab {
  return ANSWER_KINDS.includes(todo.kind) && sheetTabs(todo.run.state).includes("question")
    ? "question"
    : "run";
}

function joined(parts: ReadonlyArray<string | null>, separator: MessageKey): string {
  return parts.filter((part) => part !== null && part !== "").join(t(separator));
}

interface CardView {
  pill: PillStatus;
  pillLabel: string;
  name: string;
  time: string | null;
  title: string | null;
  line: string | null;
  meta: string | null;
}

function NotificationCard({ view, onPress }: { view: CardView; onPress: (() => void) | null }) {
  const label = joined(
    [view.pillLabel, view.name, view.title, view.time, view.line, view.meta],
    "card.labelSeparator",
  );
  return (
    <Card {...(onPress === null ? {} : { onPress, accessibilityLabel: label })}>
      <CardInfo {...(onPress === null ? { accessibilityLabel: label } : {})}>
        <View testID="notification-head" style={styles.head}>
          <StatusPill status={view.pill} label={view.pillLabel} />
          <View style={styles.headText}>
            <Text variant="meta" numberOfLines={1}>
              {view.name}
            </Text>
          </View>
          {view.time === null ? null : (
            <View style={styles.headTime}>
              <Text variant="meta" tabular numberOfLines={1}>
                {view.time}
              </Text>
            </View>
          )}
        </View>
        {view.title === null ? null : (
          <Text variant="title" weight="semibold" numberOfLines={2}>
            {view.title}
          </Text>
        )}
        {view.line === null ? null : (
          <Text variant="meta" tone="secondary" numberOfLines={1}>
            {view.line}
          </Text>
        )}
        {view.meta === null ? null : (
          <Text variant="small" numberOfLines={1}>
            {view.meta}
          </Text>
        )}
      </CardInfo>
    </Card>
  );
}

function todoView(todo: AppNotificationTodo, now: number): CardView {
  const { run } = todo;
  const since = sinceMs(run);
  return {
    pill: kindPill(todo.kind),
    pillLabel: kindLabel(todo.kind),
    name: run.ticketKey,
    time: since === null ? null : agoFrom(since, now),
    title: run.ticketTitle,
    line: todo.line === "" ? null : todo.line,
    meta: joined(
      [run.workspace.name, run.runner?.name ?? t("card.noRunner")],
      "card.metaSeparator",
    ),
  };
}

function runnerView(record: AppNotificationRecord, now: number): CardView {
  const body = record.body?.split("\n").find((line) => line.trim() !== "") ?? null;
  return {
    pill: kindPill(record.kind),
    pillLabel: kindLabel(record.kind),
    name: record.subject,
    time: agoAt(record.createdAt, now),
    title: body ?? t(`notifications.runnerLine.${runnerKind(record.kind) ?? "unknown"}`),
    line: null,
    meta: null,
  };
}

function historyView(
  item: AppNotificationHistoryItem,
  now: number,
  workspaces: ReadonlyArray<WorkspaceOption>,
): CardView {
  const workspaceId = item.target.kind === "run" ? item.target.workspaceId : null;
  const workspace = workspaces.find((candidate) => candidate.id === workspaceId)?.name ?? null;
  return {
    pill: "resolved",
    pillLabel: kindLabel(item.kind),
    name: item.subject,
    time: agoAt(item.createdAt, now),
    title: item.title,
    line: t("notifications.resolved", { time: agoAt(item.resolvedAt, now) }),
    meta: workspace,
  };
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={styles.section}>
      <Text variant="meta" tone="secondary" heading>
        {title}
      </Text>
      <View style={styles.cards}>{children}</View>
    </View>
  );
}

function isEmpty(overview: NotificationOverview): boolean {
  return (
    overview.todo.length === 0 && overview.runners.length === 0 && overview.history.length === 0
  );
}

const AGE_REFRESH_MS = 60_000;

export function NotificationsPanel({
  overview,
  workspaces,
  findRun,
  onOpenRun,
  onOpenRunners,
  now,
}: {
  overview: NotificationOverview;
  workspaces: ReadonlyArray<WorkspaceOption>;
  findRun: (runId: string) => DashboardRun | null;
  onOpenRun: (run: DashboardRun, tab: SheetTab) => void;
  onOpenRunners: () => void;
  now: () => number;
}) {
  const [read, setRead] = useState(() => ({ overview, at: now() }));
  if (read.overview !== overview) setRead({ overview, at: now() });
  useEffect(() => {
    const timer = setInterval(
      () => setRead((current) => ({ ...current, at: now() })),
      AGE_REFRESH_MS,
    );
    return () => clearInterval(timer);
  }, [now]);
  const { at } = read;
  const openHistory = (item: AppNotificationHistoryItem): (() => void) | null => {
    const { target } = item;
    if (target.kind === "runner") return onOpenRunners;
    if (target.kind !== "run") return null;
    const run = findRun(target.runId);
    return run === null ? null : () => onOpenRun(run, openedTabFor(run));
  };
  return (
    <View testID="notifications-panel" style={styles.panel}>
      {isEmpty(overview) ? <Text variant="body">{t("notifications.empty")}</Text> : null}
      {overview.todo.length === 0 ? null : (
        <Section title={t("notifications.todo", { count: overview.todoCount })}>
          {overview.todo.map((todo) => (
            <NotificationCard
              key={todo.run.id}
              view={todoView(todo, at)}
              onPress={() => onOpenRun(todo.run, todoSheetTab(todo))}
            />
          ))}
        </Section>
      )}
      {overview.runners.length === 0 ? null : (
        <Section title={t("notifications.runners")}>
          {overview.runners.map((record) => (
            <NotificationCard
              key={record.id}
              view={runnerView(record, at)}
              onPress={onOpenRunners}
            />
          ))}
        </Section>
      )}
      {overview.history.length === 0 ? null : (
        <Section title={t("notifications.history", { days: NOTIFICATION_HISTORY_DAYS })}>
          {overview.history.map((item) => (
            <NotificationCard
              key={item.id}
              view={historyView(item, at, workspaces)}
              onPress={openHistory(item)}
            />
          ))}
        </Section>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { gap: space.s6 },
  section: { gap: space.s2 },
  cards: { gap: space.s3 },
  head: { flexDirection: "row", alignItems: "center", gap: space.s2 },
  headText: { flexShrink: 1 },
  headTime: { marginLeft: "auto", flexShrink: 0 },
});
