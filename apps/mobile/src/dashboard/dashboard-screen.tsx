import type { AppDashboard } from "@ganger/api";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ComponentRef, ReactNode } from "react";
import { AccessibilityInfo, Animated, Platform, StyleSheet, View } from "react-native";
import type { ScrollView } from "react-native";

import { useReduceMotion } from "../design/accessibility";
import { RestingMascot } from "../design/brand";
import {
  BottomEdgeFade,
  BusyText,
  Button,
  Chip,
  ChoiceChips,
  MenuButton,
  PickerButton,
  RadioRow,
  Sheet,
  SheetOpenRequest,
  TabBar,
  TopEdgeFade,
  usePullRefresh,
} from "../design/components";
import type { IconName } from "../design/icons";
import type { SheetOpening } from "../design/system-sheet";
import { Text } from "../design/text";
import { floatingBar, maxFontScale, screen, size, space, topChrome } from "../design/tokens";
import { dashboardSummary } from "../format";
import { t } from "../i18n";
import { NotificationsPanel } from "../notifications/notifications-panel";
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

export type DashboardTab = ColumnKey | "notifications";

const TAB_ICONS: Record<DashboardTab, IconName> = {
  queued: "queued",
  running: "running",
  done: "done",
  notifications: "notifications",
};

type CardFilter = "all" | "todo";

export interface DashboardView {
  workspaceId: string;
  column: DashboardTab | null;
  todoOnly: boolean;
}

export const INITIAL_DASHBOARD_VIEW: DashboardView = {
  workspaceId: ALL_WORKSPACES,
  column: null,
  todoOnly: false,
};

function columnCount(board: Board, column: ColumnKey): number {
  return columnTodoCount(board, column) + columnRestCount(board, column);
}

function tabLabel(label: string, todoCount: number): string {
  return todoCount === 0
    ? label
    : t("dashboard.columnWithTodo", { column: label, count: todoCount });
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

function runIn(dashboard: AppDashboard | null, runId: string): DashboardRun | null {
  if (dashboard === null) return null;
  return runsOf(dashboard).find((run) => run.id === runId) ?? null;
}

interface OpenedSheet extends SheetOpening {
  sheet: OpenRunSheet | null;
}

export function DashboardScreen({
  snapshot,
  view,
  onViewChange,
  onOpenRunners,
  onOpenSettings,
  findRun,
  now = Date.now,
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
  findRun?: (runId: string) => DashboardRun | null;
  now?: () => number;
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
  const [opened, setOpened] = useState<OpenedSheet>({ sheet: null, request: 0, pressed: 0 });
  const { sheet } = opened;
  const openSheet = useCallback(
    (next: OpenRunSheet) =>
      setOpened((current) => ({ ...current, sheet: next, request: current.request + 1 })),
    [],
  );
  const previewedOpenRun = useRef<{ id: string } | null>(null);
  const [noticeSheet, setNoticeSheet] = useState<OpenRunSheet | null>(null);
  const noticeCount = useRef(0);
  const clearClosedNotice = () => {
    if (sheet === null) setNoticeSheet(null);
  };
  const openPressed = (next: OpenRunSheet) => {
    clearClosedNotice();
    setOpened((current) => ({ ...current, sheet: next, pressed: current.pressed + 1 }));
  };
  const closeShownSheet = () => {
    if (sheet === null) {
      setNoticeSheet((current) => (current === noticeSheet ? null : current));
      return;
    }
    setOpened((current) =>
      current.request === opened.request && current.pressed === opened.pressed
        ? { ...current, sheet: null }
        : current,
    );
  };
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
      noticeCount.current += 1;
      setNoticeSheet({ kind: "notice", id: noticeCount.current, title, message });
    }
  };
  const openCard: RunOpenHandler = (run) => openPressed({ kind: "run", run, tab: "run" });
  const runAction = (run: DashboardRun, action: RunCardAction) => {
    switch (action) {
      case "resume":
        clearClosedNotice();
        void resume(run);
        return;
      case "retry":
        openPressed({ kind: "retry", run });
        return;
      case "answer":
      case "human-check":
      case "deny":
        openPressed({ kind: "run", run, tab: sheetTabFor(run, "answer") });
        return;
      case "detail":
        openPressed({ kind: "run", run, tab: sheetTabFor(run, "summary") });
        return;
    }
  };
  const { workspaceId } = view;
  const dashboard = useMemo(() => snapshot.dashboardFor(workspaceId), [snapshot, workspaceId]);
  const board = useMemo(() => (dashboard === null ? null : buildBoard(dashboard)), [dashboard]);
  const notifications = snapshot.notifications?.supported === true ? snapshot.notifications : null;
  const showsNotifications = snapshot.notifications?.supported !== false;
  const chosenTab = view.column === "notifications" && !showsNotifications ? null : view.column;
  const tab: DashboardTab = chosenTab ?? (board === null ? "running" : firstColumn(board));
  const todoOnly = view.todoOnly && tab !== "queued";
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const reduceMotion = useReduceMotion();
  const [scrollY] = useState(() => new Animated.Value(0));
  const [trackScroll] = useState(() =>
    Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], {
      useNativeDriver: Platform.OS !== "web",
    }),
  );
  const chooseTab = (next: DashboardTab) => {
    scroll.current?.scrollTo({ y: 0, animated: next === tab && !reduceMotion });
    if (next !== tab) onViewChange({ ...view, column: next });
  };
  const issues = dashboard?.summary.runnerIssues ?? 0;
  const openingColumn =
    chosenTab === null && dashboard !== null && board !== null && !hasNoRuns(dashboard)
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
      openSheet({ kind: "run", run, tab: "run" });
      return;
    }
    const previewed = previewedOpenRun.current === openRun;
    previewedOpenRun.current = null;
    if (run !== undefined) {
      const tab = openedTabFor(run);
      if (previewed)
        setOpened((current) => {
          if (current.sheet?.kind !== "run" || current.sheet.run.id !== run.id) return current;
          return current.sheet.tab === tab
            ? current
            : { ...current, sheet: { kind: "run", run, tab } };
        });
      else openSheet({ kind: "run", run, tab });
    }
    onOpenRunHandled?.();
  }, [openRun, openRunSettled, dashboard, onOpenRunHandled, port, actionsDisabled, openSheet]);
  const workspaceName =
    snapshot.workspaces.find((workspace) => workspace.id === workspaceId)?.name ??
    t("dashboard.allWorkspaces");
  const chooseWorkspace = (id: string) => {
    onViewChange({ ...view, workspaceId: id, column: id === workspaceId ? view.column : null });
    setPicking(false);
  };

  const refreshControl = usePullRefresh(onRefresh, topChrome.contentTop);
  const tabs: ReadonlyArray<DashboardTab> = showsNotifications
    ? [...COLUMNS, "notifications"]
    : COLUMNS;
  const todoCountOf = (key: DashboardTab): number => {
    if (key === "notifications") return notifications?.todoCount ?? 0;
    return board === null ? 0 : columnTodoCount(board, key);
  };

  const columnContent = (column: ColumnKey) => {
    if (dashboard === null || board === null) {
      return onRetry === undefined ? (
        <BusyText label={t("common.loading")} />
      ) : (
        <>
          <Text variant="meta" tone="secondary">
            {t("connection.noWorkspaceData")}
          </Text>
          <Button
            label={retrying ? t("connection.band.reading") : t("common.retry")}
            disabled={retrying}
            onPress={onRetry}
          />
        </>
      );
    }
    if (hasNoRuns(dashboard)) {
      return (
        <>
          <Text variant="meta" tone="secondary">
            {dashboardSummary(dashboard)}
          </Text>
          <View style={styles.empty}>
            <RestingMascot />
            <Text variant="body">{t("dashboard.empty")}</Text>
          </View>
        </>
      );
    }
    const count = columnCount(board, column);
    const todoCount = columnTodoCount(board, column);
    return (
      <>
        {column === "queued" ? null : (
          <View style={styles.filter}>
            <ChoiceChips<CardFilter>
              label={t("dashboard.filter.label")}
              options={[
                {
                  value: "all",
                  label: t("dashboard.filter.all", { count }),
                  accessibilityLabel: t("dashboard.filter.allLabel", { count }),
                },
                {
                  value: "todo",
                  label: t("dashboard.filter.todo", { count: todoCount }),
                  accessibilityLabel: t("dashboard.filter.todoLabel", { count: todoCount }),
                },
              ]}
              value={todoOnly ? "todo" : "all"}
              onChange={(next) => onViewChange({ ...view, todoOnly: next === "todo" })}
            />
          </View>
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
    );
  };

  return (
    <View style={styles.root}>
      {band}
      <View style={styles.stage}>
        <View testID="dashboard-more" style={styles.more}>
          <MenuButton
            accessibilityLabel={
              issues === 0 ? t("dashboard.more") : t("dashboard.moreWithIssues", { count: issues })
            }
            title={t("dashboard.more")}
            closeLabel={t("common.close")}
            problemDot={issues > 0}
            items={[
              {
                icon: "runners",
                label: t("dashboard.runners"),
                accessibilityLabel:
                  issues === 0
                    ? t("dashboard.runners")
                    : t("dashboard.runnersWithIssues", { count: issues }),
                problemDot: issues > 0,
                onPress: onOpenRunners,
              },
              {
                icon: "settings",
                label: t("dashboard.settings"),
                accessibilityLabel: t("dashboard.settings"),
                problemDot: false,
                onPress: onOpenSettings,
              },
            ]}
          />
        </View>
        <TopEdgeFade scrollY={scrollY} />
        <Animated.ScrollView
          ref={scroll}
          testID="dashboard-scroll"
          contentContainerStyle={styles.content}
          onScroll={trackScroll}
          scrollEventThrottle={16}
          {...(refreshControl === undefined ? {} : { refreshControl })}
        >
          <View testID="dashboard-header" style={styles.header}>
            <View testID="dashboard-eyebrow" style={styles.eyebrow}>
              {tab === "notifications" ? null : (
                <PickerButton
                  label={workspaceName}
                  accessibilityLabel={t("dashboard.workspaceButton", { name: workspaceName })}
                  onPress={() => setPicking(true)}
                />
              )}
              {demo ? <Chip label={t("common.demoBadge")} /> : null}
            </View>
            <Text variant="largeTitle" heading maxFontSizeMultiplier={maxFontScale.largeTitle}>
              {t(`dashboard.column.${tab}`)}
            </Text>
          </View>
          {tab !== "notifications" ? (
            columnContent(tab)
          ) : notifications === null ? (
            <BusyText label={t("common.loading")} />
          ) : (
            <NotificationsPanel
              overview={notifications}
              workspaces={snapshot.workspaces}
              findRun={findRun ?? ((runId) => runIn(snapshot.dashboardFor(ALL_WORKSPACES), runId))}
              onOpenRun={(run, sheetTab) => openPressed({ kind: "run", run, tab: sheetTab })}
              onOpenRunners={onOpenRunners}
              now={now}
            />
          )}
        </Animated.ScrollView>
        <BottomEdgeFade />
      </View>
      <TabBar
        label={showsNotifications ? t("dashboard.tabBarWithNotifications") : t("dashboard.tabBar")}
        options={tabs.map((value) => {
          const todoCount = todoCountOf(value);
          const label = t(`dashboard.column.${value}`);
          return {
            value,
            label,
            icon: TAB_ICONS[value],
            todoCount,
            todoLabel: t("dashboard.todoCount", { count: todoCount }),
            accessibilityLabel: tabLabel(label, todoCount),
          };
        })}
        value={tab}
        onChange={chooseTab}
      />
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
      <SheetOpenRequest value={opened}>
        <RunSheets
          sheet={sheet ?? noticeSheet}
          port={port}
          disabled={actionsDisabled}
          onClose={closeShownSheet}
          onSent={() => setOpened((current) => ({ ...current, sheet: null }))}
        />
      </SheetOpenRequest>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  stage: { flex: 1 },
  more: { position: "absolute", zIndex: 2, top: topChrome.actionTop, right: screen.margin },
  content: {
    paddingTop: topChrome.contentTop,
    paddingHorizontal: screen.margin,
    paddingBottom: floatingBar.height + screen.margin * 2,
    gap: space.s3,
  },
  header: { paddingBottom: space.s1 },
  eyebrow: {
    minHeight: size.touchTarget,
    marginVertical: -(size.touchTarget - topChrome.eyebrowHeight) / 2,
    marginRight: size.touchTarget + space.s3,
    flexDirection: "row",
    alignItems: "center",
    gap: space.s2,
  },
  filter: { paddingBottom: space.s2 },
  workspaceList: { gap: space.s2 },
  columnEmpty: { paddingVertical: space.s8, alignItems: "center" },
  empty: { alignItems: "center", gap: space.s4, paddingVertical: space.s8 },
});
