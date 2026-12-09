import { NOTIFICATION_HISTORY_DAYS } from "@ganger/api";
import type {
  AppNotificationHistoryItem,
  AppNotificationOverview,
  AppNotificationRecord,
  AppNotificationTodo,
} from "@ganger/api";
import { sheetTabs } from "@ganger/app/sheet-tabs";
import type { SheetTab } from "@ganger/app/sheet-tabs";
import { useState } from "react";
import type { ReactNode } from "react";
import { ScrollView, StyleSheet, View } from "react-native";

import type { DashboardRun } from "../dashboard/model";
import {
  BusyText,
  Card,
  CardInfo,
  StatusPill,
  useBottomInset,
  usePullRefresh,
} from "../design/components";
import type { PillStatus } from "../design/components";
import { Text } from "../design/text";
import { space } from "../design/tokens";
import { formatAgo } from "../format";
import { t } from "../i18n";
import type { MessageKey } from "../i18n";
import { demoRunPort } from "../runs/run-port";
import type { RunPort } from "../runs/run-port";
import { RunSheets } from "../runs/run-sheets";
import type { OpenRunSheet } from "../runs/run-sheets";
import { openedTabFor } from "../runs/sheet-tab";
import { ScreenHeader } from "../screen-header";
import type { WorkspaceOption } from "../screen-model";

export type NotificationOverview = Extract<AppNotificationOverview, { supported: true }>;

const KINDS = [
  "question",
  "permission",
  "human-check",
  "waiting-for-input",
  "failed",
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

function kindLabel(kind: string): string {
  const known = knownKind(kind);
  return t(`notifications.kind.${known ?? "unknown"}`);
}

function kindPill(kind: string): PillStatus {
  const known = knownKind(kind);
  switch (known) {
    case "runner-offline":
      return "offline";
    case "runner-auth":
    case "runner-usage-limit":
      return "runner-issue";
    case "late-signal":
      return "failed";
    case null:
      return "unknown";
    case "question":
    case "permission":
    case "human-check":
    case "waiting-for-input":
    case "failed":
    case "disconnected":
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

export function NotificationsScreen({
  overview,
  workspaces,
  findRun,
  onBack,
  onOpenRunners,
  now = Date.now,
  band = null,
  port = demoRunPort,
  actionsDisabled = false,
  onRefresh,
  demo = false,
}: {
  overview: NotificationOverview | null;
  workspaces: ReadonlyArray<WorkspaceOption>;
  findRun: (runId: string) => DashboardRun | null;
  onBack: () => void;
  onOpenRunners: () => void;
  now?: () => number;
  band?: ReactNode;
  port?: RunPort;
  actionsDisabled?: boolean;
  onRefresh?: () => Promise<void>;
  demo?: boolean;
}) {
  const [sheet, setSheet] = useState<OpenRunSheet | null>(null);
  const refreshControl = usePullRefresh(onRefresh);
  const bottomInset = useBottomInset();
  const at = now();
  const openHistory = (item: AppNotificationHistoryItem): (() => void) | null => {
    const { target } = item;
    if (target.kind === "runner") return onOpenRunners;
    if (target.kind !== "run") return null;
    const run = findRun(target.runId);
    return run === null ? null : () => setSheet({ kind: "run", run, tab: openedTabFor(run) });
  };
  return (
    <View style={styles.root}>
      {band}
      <ScreenHeader title={t("notifications.title")} onBack={onBack} demo={demo} />
      <ScrollView
        contentContainerStyle={[styles.content, bottomInset]}
        {...(refreshControl === undefined ? {} : { refreshControl })}
      >
        {overview === null ? <BusyText label={t("common.loading")} /> : null}
        {overview !== null && isEmpty(overview) ? (
          <Text variant="body">{t("notifications.empty")}</Text>
        ) : null}
        {overview === null || overview.todo.length === 0 ? null : (
          <Section title={t("notifications.todo", { count: overview.todoCount })}>
            {overview.todo.map((todo) => (
              <NotificationCard
                key={todo.run.id}
                view={todoView(todo, at)}
                onPress={() => setSheet({ kind: "run", run: todo.run, tab: todoSheetTab(todo) })}
              />
            ))}
          </Section>
        )}
        {overview === null || overview.runners.length === 0 ? null : (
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
        {overview === null || overview.history.length === 0 ? null : (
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
      </ScrollView>
      <RunSheets
        sheet={sheet}
        port={port}
        disabled={actionsDisabled}
        onClose={() => setSheet(null)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { padding: space.s4, gap: space.s6 },
  section: { gap: space.s2 },
  cards: { gap: space.s3 },
  head: { flexDirection: "row", alignItems: "center", gap: space.s2 },
  headText: { flexShrink: 1 },
  headTime: { marginLeft: "auto", flexShrink: 0 },
});
