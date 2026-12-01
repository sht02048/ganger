import { memo, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { AccessibilityInfo, Platform, ScrollView, StyleSheet, View } from "react-native";

import {
  Button,
  Chip,
  ChoiceChips,
  IconButton,
  PickerButton,
  RestingMascot,
  Sheet,
  TabBar,
  usePullRefresh,
} from "../design/components";
import type { IconName } from "../design/components";
import { Text } from "../design/text";
import { space } from "../design/tokens";
import { dashboardSummary } from "../format";
import { t } from "../i18n";
import { demoRunPort } from "../runs/run-port";
import type { RunPort } from "../runs/run-port";
import { useOpenLink } from "../runs/link-opening";
import { openTicket } from "../runs/open-link";
import { RunSheets, outcomeMessage, prOpenMessage, ticketOpenMessage } from "../runs/run-sheets";
import type { OpenRunSheet } from "../runs/run-sheets";
import { openedTabFor, sheetTabFor } from "../runs/sheet-tab";
import type { MobileSnapshot } from "../screen-model";
import {
  ALL_WORKSPACES,
  buildBoard,
  columnRestCount,
  columnTodoCount,
  firstColumn,
  hasNoRuns,
  runsOf,
} from "./model";
import type { Board, ColumnKey, DashboardRun, EndedRun } from "./model";
import { RunCardSheet } from "./card-sheet";
import type { CardSheetAction } from "./card-sheet";
import { RunCard, SettledRow } from "./run-card";
import type { RunCardAction, RunMenuAction } from "./run-card";

const COLUMNS: ReadonlyArray<ColumnKey> = ["queued", "running", "done"];

const COLUMN_ICONS: Record<ColumnKey, IconName> = {
  queued: "queued",
  running: "running",
  done: "done",
};

type CardFilter = "all" | "todo";

export interface DashboardView {
  workspaceId: string;
  column: ColumnKey | null;
  todoOnly: boolean;
}

export const INITIAL_DASHBOARD_VIEW: DashboardView = {
  workspaceId: ALL_WORKSPACES,
  column: null,
  todoOnly: false,
};

function countLine(board: Board, column: ColumnKey): string {
  const todo = columnTodoCount(board, column);
  const count = todo + columnRestCount(board, column);
  return todo === 0
    ? t("dashboard.count", { count })
    : t("dashboard.countWithTodo", { count, todo });
}

type RunActionHandler = (run: DashboardRun, action: RunCardAction) => void;
type RunOpenHandler = (run: DashboardRun) => void;

const RunItem = memo(function RunItem({
  run,
  showWorkspace,
  actionsDisabled,
  confirming,
  onAction,
  onOpen,
}: {
  run: DashboardRun;
  showWorkspace: boolean;
  actionsDisabled: boolean;
  confirming: boolean;
  onAction: RunActionHandler;
  onOpen: RunOpenHandler;
}) {
  return (
    <RunCard
      run={run}
      showWorkspace={showWorkspace}
      actionsDisabled={actionsDisabled}
      confirming={confirming}
      onAction={(action) => onAction(run, action)}
      onOpen={() => onOpen(run)}
    />
  );
});

const SettledItem = memo(function SettledItem({
  run,
  showWorkspace,
  onOpen,
}: {
  run: EndedRun;
  showWorkspace: boolean;
  onOpen: RunOpenHandler;
}) {
  return <SettledRow run={run} showWorkspace={showWorkspace} onOpen={() => onOpen(run)} />;
});

function RunList({
  runs,
  showWorkspace,
  actionsDisabled,
  resumingRunIds,
  confirmingRunIds,
  onAction,
  onOpen,
}: {
  runs: DashboardRun[];
  showWorkspace: boolean;
  actionsDisabled: boolean;
  resumingRunIds: ReadonlySet<string>;
  confirmingRunIds: ReadonlySet<string>;
  onAction: RunActionHandler;
  onOpen: RunOpenHandler;
}) {
  return (
    <>
      {runs.map((run) => (
        <RunItem
          key={run.id}
          run={run}
          showWorkspace={showWorkspace}
          actionsDisabled={actionsDisabled || resumingRunIds.has(run.id)}
          confirming={confirmingRunIds.has(run.id)}
          onAction={onAction}
          onOpen={onOpen}
        />
      ))}
    </>
  );
}

function ColumnBody({
  board,
  column,
  todoOnly,
  showWorkspace,
  actionsDisabled,
  resumingRunIds,
  confirmingRunIds,
  onAction,
  onOpen,
}: {
  board: Board;
  column: ColumnKey;
  todoOnly: boolean;
  showWorkspace: boolean;
  actionsDisabled: boolean;
  resumingRunIds: ReadonlySet<string>;
  confirmingRunIds: ReadonlySet<string>;
  onAction: RunActionHandler;
  onOpen: RunOpenHandler;
}) {
  const hasTodo = columnTodoCount(board, column) > 0;
  const hasRest = columnRestCount(board, column) > 0;
  if (todoOnly ? !hasTodo : !hasTodo && !hasRest) {
    return (
      <View style={styles.columnEmpty}>
        <Text variant="meta">
          {todoOnly ? t("dashboard.columnEmpty.todo") : t(`dashboard.columnEmpty.${column}`)}
        </Text>
      </View>
    );
  }
  const list = (runs: DashboardRun[]) => (
    <RunList
      runs={runs}
      showWorkspace={showWorkspace}
      actionsDisabled={actionsDisabled}
      resumingRunIds={resumingRunIds}
      confirmingRunIds={confirmingRunIds}
      onAction={onAction}
      onOpen={onOpen}
    />
  );
  switch (column) {
    case "queued":
      return todoOnly ? null : list(board.queued);
    case "running":
      return (
        <>
          {board.running.humanCheck.length === 0 ? null : (
            <Text variant="meta" tone="secondary" heading>
              {t("dashboard.humanCheckGroup")}
            </Text>
          )}
          {list(board.running.humanCheck)}
          {list(board.running.todo)}
          {todoOnly ? null : list(board.running.rest)}
        </>
      );
    case "done":
      return (
        <>
          {list(board.done.todo)}
          {todoOnly ? null : list(board.done.unknownState)}
          {todoOnly || board.done.settled.length === 0 ? null : (
            <View>
              <Text variant="meta" tone="secondary" heading>
                {t("dashboard.settledGroup")}
              </Text>
              {board.done.settled.map((run) => (
                <SettledItem key={run.id} run={run} showWorkspace={showWorkspace} onOpen={onOpen} />
              ))}
            </View>
          )}
        </>
      );
  }
}

export function DashboardScreen({
  snapshot,
  view,
  onViewChange,
  onOpenRunners,
  onOpenSettings,
  band = null,
  actionsDisabled = false,
  port = demoRunPort,
  onRetry,
  onRefresh,
  openRun = null,
  openRunSettled = false,
  onOpenRunHandled,
  demo = false,
}: {
  snapshot: MobileSnapshot;
  view: DashboardView;
  onViewChange: (next: DashboardView) => void;
  onOpenRunners: () => void;
  onOpenSettings: () => void;
  band?: ReactNode;
  actionsDisabled?: boolean;
  port?: RunPort;
  onRetry?: () => void;
  onRefresh?: () => Promise<void>;
  openRun?: { id: string } | null;
  openRunSettled?: boolean;
  onOpenRunHandled?: () => void;
  demo?: boolean;
}) {
  const [picking, setPicking] = useState(false);
  const refreshControl = usePullRefresh(onRefresh);
  const [sheet, setSheet] = useState<OpenRunSheet | null>(null);
  const previewedOpenRun = useRef<{ id: string } | null>(null);
  const [noticeSheet, setNoticeSheet] = useState<OpenRunSheet | null>(null);
  const [resumingRunIds, setResumingRunIds] = useState<ReadonlySet<string>>(new Set());
  const [confirmingRunIds, setConfirmingRunIds] = useState<ReadonlySet<string>>(new Set());
  const resume = async (run: DashboardRun) => {
    setResumingRunIds((current) => new Set(current).add(run.id));
    const outcome = await port.write(run, { action: "resume" }, () => {
      setConfirmingRunIds((current) => new Set(current).add(run.id));
      AccessibilityInfo.announceForAccessibility(t("actions.confirming"));
    });
    const without = (current: ReadonlySet<string>) =>
      new Set([...current].filter((id) => id !== run.id));
    setResumingRunIds(without);
    setConfirmingRunIds(without);
    const message = outcomeMessage("resume", outcome);
    if (message !== null) {
      const title =
        outcome.kind === "demo"
          ? t("settings.serverDemo")
          : outcome.kind === "unconfirmed"
            ? t("actions.unconfirmedTitle")
            : t("actions.resumeFailedTitle");
      setNoticeSheet({ kind: "notice", title, message });
    }
  };
  const openLink = useOpenLink();
  const openingLinks = useRef(new Set<string>());
  const openOnce = async (key: string, open: () => Promise<void>) => {
    const opening = openingLinks.current;
    if (opening.has(key)) return;
    opening.add(key);
    await open().finally(() => opening.delete(key));
  };
  const clearingRunIds = useRef(new Set<string>());
  const clearTodo = async (run: DashboardRun) => {
    if (clearingRunIds.current.has(run.id)) return;
    clearingRunIds.current.add(run.id);
    const outcome = await port
      .write(run, { action: "clear-todo" })
      .finally(() => clearingRunIds.current.delete(run.id));
    if (outcome.kind === "sent") {
      AccessibilityInfo.announceForAccessibility(t("actions.clearTodo.done"));
      return;
    }
    const message = outcomeMessage("clear-todo", outcome);
    if (message === null) return;
    setNoticeSheet({
      kind: "notice",
      title:
        outcome.kind === "demo" ? t("settings.serverDemo") : t("actions.clearTodo.failedTitle"),
      message,
    });
  };
  const runMenu = async (run: DashboardRun, action: RunMenuAction) => {
    switch (action) {
      case "cancel":
        setSheet({ kind: "cancel", run });
        return;
      case "clear-todo":
        await clearTodo(run);
        return;
      case "retry":
        setSheet({ kind: "retry", run });
        return;
      case "open-pr": {
        const url = run.pullRequest?.url;
        if (url === undefined) return;
        await openOnce(`${run.id}:pr`, async () => {
          const outcome = await openLink(url);
          if (outcome === "opened") return;
          setNoticeSheet({
            kind: "notice",
            title:
              outcome === "demo" ? t("actions.menu.demoTitle") : t("actions.menu.prFailedTitle"),
            message: prOpenMessage(outcome),
          });
        });
        return;
      }
      case "open-ticket":
        await openOnce(`${run.id}:ticket`, async () => {
          const outcome = await openTicket(port, run);
          if (outcome === "opened") return;
          setNoticeSheet({
            kind: "notice",
            title:
              outcome === "demo"
                ? t("actions.menu.demoTitle")
                : t("actions.menu.ticketFailedTitle"),
            message: ticketOpenMessage(outcome),
          });
        });
        return;
    }
  };
  const [card, setCard] = useState<{ run: DashboardRun; open: boolean } | null>(null);
  const chosenFromCard = useRef<{ run: DashboardRun; action: CardSheetAction } | null>(null);
  const actOnCard = (run: DashboardRun, action: CardSheetAction) => {
    if (action === "detail") setSheet({ kind: "run", run, tab: sheetTabFor(run, "summary") });
    else void runMenu(run, action);
  };
  const openCard: RunOpenHandler = (run) => setCard({ run, open: true });
  const closeCard = () => {
    if (Platform.OS === "ios") setCard((current) => current && { ...current, open: false });
    else setCard(null);
  };
  const chooseOnCard = (action: CardSheetAction) => {
    if (card === null) return;
    closeCard();
    const run = latestCardRun ?? card.run;
    if (Platform.OS === "ios") chosenFromCard.current = { run, action };
    else actOnCard(run, action);
  };
  const cardDismissed = () => {
    const chosen = chosenFromCard.current;
    chosenFromCard.current = null;
    setCard(null);
    if (chosen !== null) actOnCard(chosen.run, chosen.action);
  };
  const runAction = (run: DashboardRun, action: RunCardAction) => {
    switch (action) {
      case "resume":
        void resume(run);
        return;
      case "retry":
        setSheet({ kind: "retry", run });
        return;
      case "answer":
      case "human-check":
      case "deny":
        setSheet({ kind: "run", run, tab: sheetTabFor(run, "answer") });
        return;
      case "detail":
        setSheet({ kind: "run", run, tab: sheetTabFor(run, "summary") });
        return;
    }
  };
  const { workspaceId, todoOnly } = view;
  const dashboard = useMemo(() => snapshot.dashboardFor(workspaceId), [snapshot, workspaceId]);
  const latestCardRun =
    card === null || dashboard === null
      ? null
      : (runsOf(dashboard).find((run) => run.id === card.run.id) ?? null);
  const board = useMemo(() => (dashboard === null ? null : buildBoard(dashboard)), [dashboard]);
  const column = view.column ?? (board === null ? "running" : firstColumn(board));
  const issues = dashboard?.summary.runnerIssues ?? 0;
  const openingColumn =
    view.column === null && dashboard !== null && board !== null && !hasNoRuns(dashboard)
      ? firstColumn(board)
      : null;
  useEffect(() => {
    if (openingColumn !== null) onViewChange({ ...view, column: openingColumn });
  }, [openingColumn, onViewChange, view]);
  useEffect(() => {
    if (openRun === null || dashboard === null) return;
    const run = runsOf(dashboard).find((candidate) => candidate.id === openRun.id);
    if (!openRunSettled && run === undefined) return;
    const hasCachedDetail = run !== undefined && (port.cachedDetail?.(run) ?? null) !== null;
    const waitingForActions = actionsDisabled && hasCachedDetail;
    if (!openRunSettled || waitingForActions) {
      if (run === undefined || !hasCachedDetail || previewedOpenRun.current === openRun) return;
      previewedOpenRun.current = openRun;
      setSheet({ kind: "run", run, tab: "run" });
      return;
    }
    const previewed = previewedOpenRun.current === openRun;
    previewedOpenRun.current = null;
    if (run !== undefined) {
      const tab = openedTabFor(run);
      setSheet((current) => {
        if (!previewed) return { kind: "run", run, tab };
        if (current?.kind !== "run" || current.run.id !== run.id) return current;
        return current.tab === tab ? current : { kind: "run", run, tab };
      });
    }
    onOpenRunHandled?.();
  }, [openRun, openRunSettled, dashboard, onOpenRunHandled, port, actionsDisabled]);
  const workspaceName =
    snapshot.workspaces.find((workspace) => workspace.id === workspaceId)?.name ??
    t("dashboard.allWorkspaces");
  const chooseWorkspace = (id: string) => {
    onViewChange({ ...view, workspaceId: id, column: id === workspaceId ? view.column : null });
    setPicking(false);
  };

  const showBoard = dashboard !== null && board !== null && !hasNoRuns(dashboard);

  return (
    <View style={styles.root}>
      {band}
      <View style={styles.topBar}>
        <View style={styles.workspace}>
          <PickerButton
            label={workspaceName}
            accessibilityLabel={t("dashboard.workspaceButton", { name: workspaceName })}
            onPress={() => setPicking(true)}
          />
        </View>
        {demo ? <Chip label={t("common.demoBadge")} /> : null}
        <IconButton
          icon="runners"
          accessibilityLabel={
            issues === 0
              ? t("dashboard.runners")
              : t("dashboard.runnersWithIssues", { count: issues })
          }
          problemDot={issues > 0}
          onPress={onOpenRunners}
        />
        <IconButton
          icon="settings"
          accessibilityLabel={t("dashboard.settings")}
          onPress={onOpenSettings}
        />
      </View>
      <ScrollView
        contentContainerStyle={styles.content}
        {...(refreshControl === undefined ? {} : { refreshControl })}
      >
        {showBoard ? (
          <>
            <View testID="dashboard-count-row" style={styles.heading}>
              <Text variant="page" heading>
                {t(`dashboard.column.${column}`)}
              </Text>
              <Text variant="meta" tone="secondary">
                {countLine(board, column)}
              </Text>
            </View>
            <ChoiceChips<CardFilter>
              label={t("dashboard.filter.label")}
              options={[
                { value: "all", label: t("dashboard.filter.all") },
                {
                  value: "todo",
                  label: t("dashboard.filter.todo", { count: columnTodoCount(board, column) }),
                  accessibilityLabel: t("dashboard.filter.todoLabel", {
                    count: columnTodoCount(board, column),
                  }),
                },
              ]}
              value={todoOnly ? "todo" : "all"}
              onChange={(next) => onViewChange({ ...view, todoOnly: next === "todo" })}
            />
            <ColumnBody
              board={board}
              column={column}
              todoOnly={todoOnly}
              showWorkspace={workspaceId === ALL_WORKSPACES}
              actionsDisabled={actionsDisabled}
              resumingRunIds={resumingRunIds}
              confirmingRunIds={confirmingRunIds}
              onAction={runAction}
              onOpen={openCard}
            />
          </>
        ) : (
          <>
            <View style={styles.heading}>
              <Text variant="page" heading>
                {t("dashboard.title")}
              </Text>
              <Text variant="meta" tone="secondary">
                {dashboard !== null
                  ? dashboardSummary(dashboard)
                  : onRetry === undefined
                    ? t("common.loading")
                    : t("connection.noWorkspaceData")}
              </Text>
            </View>
            {dashboard === null && onRetry !== undefined ? (
              <Button label={t("common.retry")} onPress={onRetry} />
            ) : null}
            {dashboard === null ? null : (
              <View style={styles.empty}>
                <RestingMascot />
                <Text variant="body">{t("dashboard.empty")}</Text>
              </View>
            )}
          </>
        )}
      </ScrollView>
      {showBoard ? (
        <TabBar
          label={t("dashboard.tabBar")}
          options={COLUMNS.map((value) => {
            const todoCount = columnTodoCount(board, value);
            const label = t(`dashboard.column.${value}`);
            return {
              value,
              label,
              icon: COLUMN_ICONS[value],
              todoCount,
              todoLabel: t("dashboard.todoCount", { count: todoCount }),
              accessibilityLabel:
                todoCount === 0
                  ? label
                  : t("dashboard.columnWithTodo", { column: label, count: todoCount }),
            };
          })}
          value={column}
          onChange={(next) => onViewChange({ ...view, column: next })}
        />
      ) : null}
      <Sheet
        visible={picking}
        title={t("dashboard.chooseWorkspace")}
        closeLabel={t("common.close")}
        onClose={() => setPicking(false)}
      >
        <Button
          label={t("dashboard.allWorkspaces")}
          onPress={() => chooseWorkspace(ALL_WORKSPACES)}
        />
        {snapshot.workspaces.map((workspace) => (
          <Button
            key={workspace.id}
            label={workspace.name}
            onPress={() => chooseWorkspace(workspace.id)}
          />
        ))}
      </Sheet>
      {card === null ? null : (
        <RunCardSheet
          run={latestCardRun ?? card.run}
          visible={card.open}
          onChoose={chooseOnCard}
          onClose={closeCard}
          onDismiss={cardDismissed}
        />
      )}
      <RunSheets
        sheet={sheet ?? noticeSheet}
        port={port}
        disabled={actionsDisabled}
        onClose={() => (sheet === null ? setNoticeSheet(null) : setSheet(null))}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.s1,
    paddingLeft: space.s4,
    paddingRight: space.s2,
  },
  workspace: { flex: 1, alignItems: "flex-start" },
  content: { padding: space.s4, gap: space.s3 },
  heading: { gap: space.s1 },
  columnEmpty: { paddingVertical: space.s8, alignItems: "center" },
  empty: { alignItems: "center", gap: space.s4, paddingVertical: space.s8 },
});
