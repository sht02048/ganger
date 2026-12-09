import { memo, useEffect, useMemo, useRef, useState } from "react";
import type { ComponentRef, ReactNode } from "react";
import { AccessibilityInfo, ScrollView, StyleSheet, View } from "react-native";

import { useReduceMotion } from "../design/accessibility";
import { RestingMascot } from "../design/brand";
import {
  BusyText,
  Button,
  Chip,
  ChoiceChips,
  Glass,
  GlassGroup,
  IconButton,
  PickerButton,
  RadioRow,
  Sheet,
  TabBar,
  TopEdgeFade,
  useBottomInset,
  useFloatingBarInset,
  usePullRefresh,
} from "../design/components";
import type { IconName } from "../design/icons";
import { Text } from "../design/text";
import { radius, space, topChrome } from "../design/tokens";
import { dashboardSummary } from "../format";
import { t } from "../i18n";
import { demoRunPort } from "../runs/run-port";
import type { RunPort } from "../runs/run-port";
import { RunSheets, outcomeMessage } from "../runs/run-sheets";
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
  SETTLED_VISIBLE,
} from "./model";
import type { Board, ColumnKey, DashboardRun, EndedRun } from "./model";
import { RunCard, SettledRow } from "./run-card";
import type { RunCardAction } from "./run-card";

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
          {todoOnly
            ? null
            : board.done.settled.map((run) => (
                <SettledItem key={run.id} run={run} showWorkspace={showWorkspace} onOpen={onOpen} />
              ))}
          {todoOnly || board.done.settledTotal <= board.done.settled.length ? null : (
            <Text variant="meta">{t("dashboard.settledLimit", { count: SETTLED_VISIBLE })}</Text>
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
  onOpenNotifications = () => undefined,
  band = null,
  actionsDisabled = false,
  port = demoRunPort,
  onRetry,
  retrying = false,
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
  onOpenNotifications?: () => void;
  band?: ReactNode;
  actionsDisabled?: boolean;
  port?: RunPort;
  onRetry?: () => void;
  retrying?: boolean;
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
  const openCard: RunOpenHandler = (run) => setSheet({ kind: "run", run, tab: "run" });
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
  const { workspaceId } = view;
  const dashboard = useMemo(() => snapshot.dashboardFor(workspaceId), [snapshot, workspaceId]);
  const board = useMemo(() => (dashboard === null ? null : buildBoard(dashboard)), [dashboard]);
  const column = view.column ?? (board === null ? "running" : firstColumn(board));
  const todoOnly = view.todoOnly && column !== "queued";
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const reduceMotion = useReduceMotion();
  const chooseColumn = (next: ColumnKey) => {
    scroll.current?.scrollTo({ y: 0, animated: next === column && !reduceMotion });
    if (next !== column) onViewChange({ ...view, column: next });
  };
  const issues = dashboard?.summary.runnerIssues ?? 0;
  const notifications = snapshot.notifications ?? null;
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
  const bottomInset = useBottomInset();
  const floatingBarInset = useFloatingBarInset();
  const [headerHeight, setHeaderHeight] = useState<number>(topChrome.height);

  const header = (
    <View
      testID="dashboard-header"
      style={styles.header}
      onLayout={(event) => setHeaderHeight(Math.ceil(event.nativeEvent.layout.height))}
    >
      <View style={styles.workspace}>
        <PickerButton
          label={workspaceName}
          accessibilityLabel={t("dashboard.workspaceButton", { name: workspaceName })}
          onPress={() => setPicking(true)}
        />
      </View>
      {demo ? <Chip label={t("common.demoBadge")} /> : null}
      <GlassGroup testID="dashboard-actions">
        <Glass style={styles.actions}>
          {notifications?.supported === true ? (
            <IconButton
              icon="notifications"
              accessibilityLabel={
                notifications.todoCount === 0
                  ? t("dashboard.notifications")
                  : t("dashboard.notificationsWithTodo", { count: notifications.todoCount })
              }
              todoCount={notifications.todoCount}
              onPress={onOpenNotifications}
            />
          ) : null}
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
        </Glass>
      </GlassGroup>
    </View>
  );

  return (
    <View style={styles.root}>
      {band}
      <View style={styles.stage}>
        {header}
        <TopEdgeFade height={headerHeight} />
        <ScrollView
          ref={scroll}
          contentContainerStyle={[
            styles.content,
            { paddingTop: headerHeight },
            showBoard ? floatingBarInset : bottomInset,
          ]}
          scrollIndicatorInsets={{ top: headerHeight }}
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
              {column === "queued" ? null : (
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
              )}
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
                {dashboard === null && onRetry === undefined ? (
                  <BusyText label={t("common.loading")} />
                ) : (
                  <Text variant="meta" tone="secondary">
                    {dashboard === null
                      ? t("connection.noWorkspaceData")
                      : dashboardSummary(dashboard)}
                  </Text>
                )}
              </View>
              {dashboard === null && onRetry !== undefined ? (
                <Button
                  label={retrying ? t("connection.band.reading") : t("common.retry")}
                  disabled={retrying}
                  onPress={onRetry}
                />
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
      </View>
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
          onChange={chooseColumn}
        />
      ) : null}
      <Sheet
        visible={picking}
        title={t("dashboard.chooseWorkspace")}
        closeLabel={t("common.close")}
        onClose={() => setPicking(false)}
      >
        <View
          accessibilityRole="radiogroup"
          accessibilityLabel={t("dashboard.chooseWorkspace")}
          style={styles.workspaceList}
        >
          {[{ id: ALL_WORKSPACES, name: t("dashboard.allWorkspaces") }, ...snapshot.workspaces].map(
            (workspace) => (
              <RadioRow
                key={workspace.id}
                label={workspace.name}
                selected={workspace.id === workspaceId}
                onPress={() => chooseWorkspace(workspace.id)}
              />
            ),
          )}
        </View>
      </Sheet>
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
  stage: { flex: 1 },
  header: {
    position: "absolute",
    zIndex: 2,
    pointerEvents: "box-none",
    top: 0,
    left: 0,
    right: 0,
    minHeight: topChrome.height,
    flexDirection: "row",
    alignItems: "center",
    gap: space.s2,
    paddingHorizontal: space.s4,
    paddingVertical: topChrome.inset,
  },
  workspace: { flex: 1, alignItems: "flex-start" },
  actions: { flexDirection: "row", borderRadius: radius.full },
  content: { padding: space.s4, gap: space.s3 },
  heading: { gap: space.s1 },
  workspaceList: { gap: space.s2 },
  columnEmpty: { paddingVertical: space.s8, alignItems: "center" },
  empty: { alignItems: "center", gap: space.s4, paddingVertical: space.s8 },
});
