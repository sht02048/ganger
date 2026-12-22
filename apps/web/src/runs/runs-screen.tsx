import * as stylex from "@stylexjs/stylex";
import {
  Button,
  GroupHeader,
  MotionList,
  NoticeLayout,
  PageHeader,
  RemovableChip,
  RowTitle,
  ScreenLayout,
  SegmentedTabs,
  Select,
  StatusPill,
  Table,
  TableCell,
  TableEmpty,
  TableFoldedOnly,
  TableRow,
  TableRows,
  Text,
  showToast,
} from "@ganger/ui";
import { breakpoints, size, space } from "@ganger/ui/tokens.stylex";
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useTranslations } from "use-intl";
import { useTime } from "../format/time";
import { useAgentName, useQueuedReasonText } from "../labels";
import type { PanelRun } from "@ganger/app/home/load";
import type { DashboardActions } from "../home/mutations";
import { RunSheet, useSheetControl } from "../home/run-sheet";
import type { SheetSentHandler } from "../home/run-sheet";
import type { SheetMode } from "../home/run-card";
import { initialSheetTab, opensAnswer } from "../home/sheet-tabs";
import type { SheetTab } from "../home/sheet-tabs";
import { runStatus, useStatusName } from "../status";
import { workspacePickerHeader } from "../shell/workspace-picker";
import type { WorkspacePick } from "../shell/workspace-picker";
import { ENDED_PERIOD_CHOICES, endedResultOf, runWord } from "@ganger/app/runs/board";
import type {
  BoardRun,
  RunBoardDays,
  RunGroup,
  RunListView,
  RunsBoardPage,
  RunsSummary,
} from "@ganger/app/runs/board";
import type { ConditionKey } from "@ganger/app/runs/conditions";
import type { RunCondition } from "@ganger/app/runs/model";

export type ClearableCondition = ConditionKey | "f";

const ALL_RUNNERS = "all";

const flexibleTitleColumn = "minmax(0, 1fr)";
const columns = [
  size.runStatusColumn,
  size.ticketKeyColumn,
  flexibleTitleColumn,
  size.runRunnerColumn,
  size.runResultColumn,
  size.runWorkedColumn,
  size.timeColumn,
].join(" ");
const foldedColumns = {
  first: [
    size.runStatusColumn,
    size.ticketKeyColumn,
    flexibleTitleColumn,
    size.runResultColumn,
    size.timeColumn,
  ].join(" "),
  second: [size.runStatusColumn, flexibleTitleColumn, size.runResultColumn, size.timeColumn].join(
    " ",
  ),
};
const narrowColumns = "minmax(0, 1fr)";

export interface RunsScreenProps {
  page: RunsBoardPage;
  drawKey?: string;
  selectedId: string | undefined;
  panelRun?: PanelRun | null | undefined;
  panelActions: DashboardActions;
  runnerId?: string | undefined;
  onSelect: (runId: string | undefined) => void;
  onOpen: (runId: string) => void;
  allView?: WorkspacePick;
  onViewChange?: (view: RunListView) => void;
  onPeriodChange?: (days: RunBoardDays) => void;
  onRunnerChange?: (runnerId: string | undefined) => void;
  onShowMoreEnded?: () => void;
  onClearConditions?: (keys: ReadonlyArray<ClearableCondition>) => void;
  runHref: (runId: string) => string;
}

export function RunsScreen(props: RunsScreenProps) {
  const { page } = props;
  switch (page.workspace.kind) {
    case "none":
    case "all":
      return <Notice body={<NoWorkspace />} />;
    case "one":
      return <RunsBoard {...props} />;
  }
}

function Notice({ body }: { body: ReactNode }) {
  const t = useTranslations("runs");
  return (
    <ScreenLayout header={<PageHeader title={t("title")} />}>
      <NoticeLayout>{body}</NoticeLayout>
    </ScreenLayout>
  );
}

function NoWorkspace() {
  const t = useTranslations("runs");
  return <Text variant="body">{t("noWorkspace")}</Text>;
}

function RunsBoard(props: RunsScreenProps) {
  const { page, onClearConditions } = props;
  const t = useTranslations("runs");
  const opener = useRef<HTMLElement | null>(null);
  const onSelect = (id: string | undefined) => {
    if (id !== undefined && document.activeElement instanceof HTMLElement)
      opener.current = document.activeElement;
    props.onSelect(id);
  };
  const filterBar = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLDivElement>(null);
  const focusAfterClear = useRef(false);

  useEffect(() => {
    if (!focusAfterClear.current) return;
    focusAfterClear.current = false;
    (
      filterBar.current?.querySelector<HTMLElement>("[data-condition] button") ?? heading.current
    )?.focus();
  }, [page]);

  const hasChips = page.conditions.length > 0 || page.failedOnly;
  return (
    <ScreenLayout
      header={
        <PageHeader
          title={t("title")}
          {...workspacePickerHeader(props.allView)}
          {...(page.summary.ended === 0
            ? {}
            : { actions: <SummaryFigures summary={page.summary} days={page.days} /> })}
        />
      }
    >
      <div ref={heading} tabIndex={-1} {...stylex.props(styles.board)}>
        {hasChips ? (
          <div ref={filterBar}>
            <ConditionChips
              conditions={page.conditions}
              failedOnly={page.failedOnly}
              onClear={(keys) => {
                focusAfterClear.current = true;
                onClearConditions?.(keys);
              }}
            />
          </div>
        ) : null}
        <ListTools {...props} />
        <RunGroups {...props} onSelect={onSelect} />
      </div>
      <RunsRunSheet
        {...props}
        returnFocus={() =>
          opener.current?.isConnected === true ? opener.current : heading.current
        }
        onClose={() => onSelect(undefined)}
      />
    </ScreenLayout>
  );
}

interface HeldPanel {
  panel: PanelRun;
  mode: SheetMode;
  tab: SheetTab;
  closed: boolean;
  opening: number;
}

function RunsRunSheet({
  selectedId,
  panelRun,
  panelActions: actions,
  onOpen,
  runHref,
  returnFocus,
  onClose,
}: RunsScreenProps & { returnFocus: () => HTMLElement | null; onClose: () => void }) {
  const t = useTranslations("home");
  const loaded = panelRun != null && panelRun.run.id === selectedId ? panelRun : null;
  const [held, setHeld] = useState<HeldPanel | null>(null);
  const liveOpening = useRef<number | null>(null);
  if (loaded !== null) {
    if (held === null || held.closed || held.panel.run.id !== loaded.run.id) {
      const mode: SheetMode = opensAnswer(loaded.run) ? "answer" : "summary";
      setHeld({
        panel: loaded,
        mode,
        tab: initialSheetTab(loaded.run, mode),
        closed: false,
        opening: (held?.opening ?? 0) + 1,
      });
    } else if (held.panel !== loaded) {
      setHeld({ ...held, panel: loaded });
    }
  } else if (held !== null && !held.closed) {
    setHeld({ ...held, closed: true });
  }
  const open = loaded !== null;
  const opening = held?.opening ?? 0;
  useEffect(() => {
    liveOpening.current = open ? opening : null;
  }, [open, opening]);
  const onControl = useSheetControl(actions.onControl);
  const onSent: SheetSentHandler = (run, sent) => {
    const showing = liveOpening.current === opening;
    if (sent === "answered" && showing) return;
    showToast(t(`sheetSent.${sent}`, { key: run.ticketKey }));
    if (showing) onClose();
  };
  return (
    <RunSheet
      target={
        held === null ? null : { run: held.panel.run, tagged: held.panel.tagged, mode: held.mode }
      }
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      finalFocus={returnFocus}
      tab={held?.tab ?? "run"}
      onTabChange={(tab) => setHeld((current) => (current === null ? null : { ...current, tab }))}
      onAnswer={actions.onAnswer}
      onHumanCheck={actions.onHumanCheck}
      onDeny={actions.onDeny}
      onSent={onSent}
      onControl={onControl}
      onMerge={actions.onMerge}
      onLoadCommits={actions.onLoadCommits}
      onLoadInputHistory={actions.onLoadInputHistory}
      onLoadTimeline={actions.onLoadTimeline}
      onClearTodo={actions.onClearTodo}
      onCancel={actions.onCancel}
      detailLink={{ href: (run) => runHref(run.id), onOpen: (run) => onOpen(run.id) }}
    />
  );
}

function SummaryFigures({ summary, days }: { summary: RunsSummary; days: RunBoardDays }) {
  const t = useTranslations("runs.summary");
  const { duration } = useTime();
  const figure =
    (tone?: "problem") =>
    (chunks: ReactNode): ReactNode => (
      <Text variant="meta" as="span" tone={tone ?? "strong"} numeric>
        {chunks}
      </Text>
    );
  const items: Array<{ key: string; text: ReactNode; problem?: boolean }> = [
    { key: "ended", text: t.rich("ended", { count: summary.ended, n: figure() }) },
    { key: "merged", text: t.rich("merged", { count: summary.merged, n: figure() }) },
    {
      key: "problem",
      problem: summary.problem > 0,
      text: t.rich("problem", {
        count: summary.problem,
        n: figure(summary.problem > 0 ? "problem" : undefined),
      }),
    },
    ...(summary.medianWorkedMs === null
      ? []
      : [
          {
            key: "median",
            text: t.rich("median", { duration: duration(summary.medianWorkedMs), n: figure() }),
          },
        ]),
  ];
  return (
    <div role="group" aria-label={t("label", { days })} {...stylex.props(styles.figures)}>
      {items.map((item) => (
        <span
          key={item.key}
          data-figure={item.key}
          data-problem={item.problem === true ? "" : undefined}
        >
          <Text variant="meta">{item.text}</Text>
        </span>
      ))}
    </div>
  );
}

function ListTools({
  page,
  runnerId,
  onViewChange,
  onPeriodChange,
  onRunnerChange,
}: RunsScreenProps) {
  const t = useTranslations("runs");
  const periodIsChoice = ENDED_PERIOD_CHOICES.some((days) => days === page.days);
  const removedRunnerName = page.conditions.flatMap((condition) =>
    condition.key === "runner" && condition.name !== null ? [condition.name] : [],
  )[0];
  const runnerValue = runnerId === undefined ? ALL_RUNNERS : runnerId === "" ? null : runnerId;
  const views: ReadonlyArray<RunListView> = ["all", "now", "ended", "problem"];
  return (
    <div data-list-tools {...stylex.props(styles.tools)}>
      <SegmentedTabs<RunListView>
        value={page.view}
        onValueChange={(view) => onViewChange?.(view)}
        label={t("views.label")}
        items={views.map((view) => ({
          value: view,
          label: t(`views.${view}`),
          count: page.counts[view],
          ...(view === "problem" ? { attention: true } : {}),
        }))}
      />
      <span {...stylex.props(styles.menus)}>
        <span {...stylex.props(styles.menu)}>
          <Select
            aria-label={t("list.runnerLabel")}
            value={runnerValue}
            placeholder={t("list.noRunner")}
            options={[
              { value: ALL_RUNNERS, label: t("list.allRunners") },
              ...page.runners.map((runner) => ({ value: runner.id, label: runner.name })),
              ...(runnerId === undefined ||
              runnerId === "" ||
              page.runners.some((runner) => runner.id === runnerId)
                ? []
                : [{ value: runnerId, label: removedRunnerName ?? runnerId }]),
            ]}
            onValueChange={(value) => onRunnerChange?.(value === ALL_RUNNERS ? undefined : value)}
          />
        </span>
        <span {...stylex.props(styles.menu)}>
          <Select
            aria-label={t("list.periodLabel")}
            value={periodIsChoice ? String(page.days) : null}
            placeholder={t("list.periodOther", { days: page.days })}
            options={ENDED_PERIOD_CHOICES.map((days) => ({
              value: String(days),
              label: t("list.period", { days }),
            }))}
            onValueChange={(value) => {
              const days = ENDED_PERIOD_CHOICES.find((choice) => String(choice) === value);
              if (days !== undefined) onPeriodChange?.(days);
            }}
          />
        </span>
      </span>
    </div>
  );
}

function RunGroups({ page, drawKey = "", selectedId, onSelect, onShowMoreEnded }: RunsScreenProps) {
  const t = useTranslations("runs.list");
  const more = useRef<HTMLDivElement>(null);
  const conditioned =
    page.conditions.some((condition) => condition.key !== "days") || page.failedOnly;
  const canLoadMore = page.moreEnded && onShowMoreEnded !== undefined;
  const loadMore = useRef(onShowMoreEnded);
  loadMore.current = onShowMoreEnded;
  const shownCount = page.shownEnded;
  useEffect(() => {
    if (!canLoadMore || more.current === null || typeof IntersectionObserver === "undefined")
      return;
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      loadMore.current?.();
    });
    observer.observe(more.current);
    return () => observer.disconnect();
  }, [canLoadMore, shownCount]);
  if (page.groups.length === 0)
    return (
      <TableEmpty>
        {conditioned
          ? t("emptyWithConditions")
          : page.view === "all"
            ? t("empty")
            : t("emptyInView")}
      </TableEmpty>
    );
  const resetKey = JSON.stringify([page.view, page.days, page.conditions, page.failedOnly]);
  return (
    <div {...stylex.props(styles.groups)}>
      {page.groups.map((group) => (
        <GroupRuns
          key={groupKey(group)}
          group={group}
          drawKey={drawKey}
          resetKey={resetKey}
          selectedId={selectedId}
          onSelect={onSelect}
        />
      ))}
      {page.moreEnded ? (
        <div ref={more} {...stylex.props(styles.more)}>
          <Text variant="meta" as="p" role="status">
            {t("loaded", { count: page.shownEnded })}
          </Text>
          {canLoadMore ? <Button onClick={onShowMoreEnded}>{t("loadMore")}</Button> : null}
        </div>
      ) : null}
    </div>
  );
}

function groupKey(group: RunGroup): string {
  return group.kind === "day" ? `day-${group.day}` : group.kind;
}

function GroupRuns({
  group,
  drawKey,
  resetKey,
  selectedId,
  onSelect,
}: {
  group: RunGroup;
  drawKey: string;
  resetKey: string;
  selectedId: string | undefined;
  onSelect: (runId: string) => void;
}) {
  const title = useGroupTitle(group);
  return (
    <section data-run-group={groupKey(group)} {...stylex.props(styles.group)}>
      <span {...stylex.props(styles.groupHead)}>
        <GroupHeader title={title} count={group.count} headingLevel="h2" />
      </span>
      <Table columns={columns} foldedColumns={foldedColumns} narrowColumns={narrowColumns}>
        <TableRows
          label={title}
          value={group.runs.some((run) => run.id === selectedId) ? (selectedId ?? null) : null}
          onValueChange={() => {}}
          motionItems
        >
          <MotionList
            key={drawKey}
            items={group.runs}
            getKey={(run) => run.id}
            itemGap="row"
            resetKey={resetKey}
          >
            {(run, { leaving }) => (
              <RunRow run={run} leaving={leaving} onOpen={() => onSelect(run.id)} />
            )}
          </MotionList>
        </TableRows>
      </Table>
    </section>
  );
}

function useGroupTitle(group: RunGroup): string {
  const t = useTranslations("runs.groups");
  const { statsDay } = useTime();
  switch (group.kind) {
    case "live":
    case "queued":
      return t(group.kind);
    case "day":
      return group.relative === null ? statsDay(group.day).long : t(group.relative);
  }
}

function ConditionChips({
  conditions,
  failedOnly,
  onClear,
}: {
  conditions: ReadonlyArray<RunCondition>;
  failedOnly: boolean;
  onClear: (keys: ReadonlyArray<ClearableCondition>) => void;
}) {
  const t = useTranslations("runs.conditions");
  const agentName = useAgentName();
  const text = (condition: RunCondition): string => {
    switch (condition.key) {
      case "runner":
        return condition.name === null ? t("noRunner") : t("runner", { name: condition.name });
      case "project":
        return t("project", { name: condition.name });
      case "agent":
        return t("agent", { name: agentName(condition.agent) });
      case "days":
        return t("days", { days: condition.days });
    }
  };
  const chips: Array<{ key: ClearableCondition; text: string }> = [
    ...conditions.map((condition) => ({ key: condition.key, text: text(condition) })),
    ...(failedOnly ? [{ key: "f" as const, text: t("failed") }] : []),
  ];
  return (
    <div role="group" aria-label={t("label")} {...stylex.props(styles.conditions)}>
      {chips.map((chip) => (
        <span key={chip.key} data-condition={chip.key}>
          <RemovableChip
            removeLabel={t("remove", { condition: chip.text })}
            onRemove={() => onClear([chip.key])}
          >
            {chip.text}
          </RemovableChip>
        </span>
      ))}
      {chips.length > 1 ? (
        <Button variant="ghost" onClick={() => onClear(chips.map((chip) => chip.key))}>
          {t("clearAll")}
        </Button>
      ) : null}
    </div>
  );
}

function RunRow({ run, leaving, onOpen }: { run: BoardRun; leaving: boolean; onOpen: () => void }) {
  const t = useTranslations("runs");
  const statusName = useStatusName();
  const { clock, elapsed, duration } = useTime();
  const status = runStatus(run);
  const result = useResultText(run);
  const runner = run.runner?.name ?? t("list.noRunner");
  const worked =
    run.state === "ended"
      ? run.executionMs === null
        ? null
        : duration(run.executionMs)
      : run.state === "queued"
        ? duration(run.waitMs)
        : elapsed(run.executionMs ?? 0);
  return (
    <TableRow value={run.id} label={ticketName(run)} onActivate={onOpen} disabled={leaving}>
      <TableCell>
        <StatusPill status={status}>{statusName(status)}</StatusPill>
      </TableCell>
      <TableCell hideWhen="second">
        <Text variant="meta" numeric>
          {run.ticketKey}
        </Text>
      </TableCell>
      <TableCell>
        {run.ticketTitle === null ? (
          <RowTitle>{run.ticketKey}</RowTitle>
        ) : (
          <span {...stylex.props(styles.titleText)}>
            <TableFoldedOnly when="second" block>
              <Text variant="meta" numeric>
                {run.ticketKey}
              </Text>
            </TableFoldedOnly>
            <RowTitle fullText={run.ticketTitle}>{run.ticketTitle}</RowTitle>
          </span>
        )}
      </TableCell>
      <TableCell hideWhen="first">
        <Text variant="meta">{runner}</Text>
      </TableCell>
      <TableCell>
        <span data-run-result={result.problem ? "problem" : "plain"}>
          <Text variant="meta" {...(result.problem ? { tone: "problem" as const } : {})}>
            {result.text}
          </Text>
        </span>
      </TableCell>
      <TableCell hideWhen="first" align="end" numeric>
        <span data-run-worked>{worked}</span>
      </TableCell>
      <TableCell align="end" numeric>
        {run.state === "ended" ? (
          clock(run.endedAt)
        ) : (
          <TableFoldedOnly when="first">{worked}</TableFoldedOnly>
        )}
      </TableCell>
    </TableRow>
  );
}

function useResultText(run: BoardRun): { text: string; problem: boolean } {
  const t = useTranslations("runs");
  const domain = useTranslations("domain");
  const queuedReason = useQueuedReasonText();
  if (run.state === "ended") {
    const result = endedResultOf(run);
    switch (result.kind) {
      case "agent":
        return { text: domain(`agentResult.${result.agentResult}`), problem: true };
      case "no-pr":
        return { text: t("result.noPr"), problem: false };
      case "pr":
        return {
          text: t(`result.${result.result}`, { pr: result.pr }),
          problem: result.result === "ci-failed",
        };
    }
  }
  if (run.state === "queued" && !run.cancelling) {
    const reason = run.queuedReason;
    return {
      text:
        reason.kind === "blockers-waiting" || reason.kind === "blockers-stuck"
          ? queuedReason(reason)
          : t(`queueReason.${reason.kind}`),
      problem: reason.kind === "blockers-stuck",
    };
  }
  return { text: t(`word.${runWord(run)}`), problem: false };
}

function ticketName(run: BoardRun): string {
  return run.ticketTitle === null ? run.ticketKey : `${run.ticketKey} ${run.ticketTitle}`;
}

const styles = stylex.create({
  board: {
    display: "flex",
    flexDirection: "column",
    gap: space.s6,
    minWidth: 0,
    boxSizing: "border-box",
    containerType: "inline-size",
    outline: "none",
    height: "100%",
    minHeight: 0,
    overflowY: "auto",
    paddingTop: space.s6,
    paddingInline: { default: space.s8, [breakpoints.narrowScreen]: space.s4 },
    paddingBottom: `max(${space.s10}, var(--pinned-toast-space, 0px) + ${space.s10})`,
  },
  figures: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "flex-end",
    columnGap: space.s4,
    rowGap: space.s1,
  },
  tools: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: space.s3,
  },
  menus: { display: "inline-flex", flexWrap: "wrap", alignItems: "center", gap: space.s2 },
  menu: { width: size.runsMenuWidth, maxWidth: "100%" },
  conditions: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: space.s2 },
  groups: { display: "flex", flexDirection: "column", gap: space.s6, minWidth: 0 },
  group: { display: "flex", flexDirection: "column", gap: space.s2, minWidth: 0 },
  groupHead: { display: "block", paddingInline: space.s3 },
  titleText: { display: "flex", flexDirection: "column", gap: space.px2, minWidth: 0 },
  more: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: space.s3,
  },
});
