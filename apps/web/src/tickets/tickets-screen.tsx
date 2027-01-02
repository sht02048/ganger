import * as stylex from "@stylexjs/stylex";
import {
  Actions,
  BlockerChip,
  blockerDotStyles,
  Button,
  Card,
  Chip,
  DefinitionItem,
  DefinitionList,
  DetailPanel,
  ExternalIconLink,
  FlatViewIcon,
  GroupedViewIcon,
  IconToggleGroup,
  InfoTip,
  Input,
  IssueGroupBody,
  IssueGroupLabel,
  IssueGroupLine,
  IssueList,
  IssueListFrame,
  IssueListHead,
  IssueListSkeleton,
  IssueRow,
  IssueStateIcon,
  MascotMessage,
  NoticeLayout,
  PageHeader,
  PanelList,
  PanelListRow,
  RowLink,
  TextLink,
  PanelHeader,
  PanelSection,
  ProgressRing,
  ScreenLayout,
  SegmentedTabs,
  SplitView,
  StatusDot,
  StatusPill,
  TableEmpty,
  Text,
  TimeSlot,
  VisuallyHidden,
  showToast,
  useIssueGroupMotion,
} from "@ganger/ui";
import { size, space } from "@ganger/ui/tokens.stylex";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ReactNode, RefObject } from "react";
import type { IssueGroupPhase, IssueListMove, PillStatus } from "@ganger/ui";
import { useTranslations } from "use-intl";
import { useTime } from "../format/time";
import { useAgoMs } from "../format/use-ago-ms";
import { currentPrState } from "@ganger/app/runs/model";
import { workspacePickerHeader } from "../shell/workspace-picker";
import type { WorkspacePick } from "../shell/workspace-picker";
import { runStatus, runStatusAwaiting, useStatusName } from "../status";
import type {
  AssignInput,
  AssignResult,
  BulkAssignInput,
  BulkAssignResult,
} from "@ganger/app/tickets/assign";
import { assignableChildCount } from "@ganger/app/tickets/bulk-assign";
import { ticketId } from "@ganger/app/tickets/merge";
import { AssignDialog } from "./assign-dialog";
import { BulkAssignDialog } from "./bulk-assign-dialog";
import { TICKET_FILTERS, lastRun } from "@ganger/app/tickets/model";
import type {
  TicketBlockersResult,
  TicketFilter,
  TicketRun,
  TicketRunPullRequest,
  TicketView,
  TicketsPage,
  TrackerLoadError,
} from "@ganger/app/tickets/model";
import { allBlockersOf } from "@ganger/app/runs/model";
import type { BlockerReason } from "@ganger/app/runs/model";
import { RECENT_FINISHED_DAYS, isBlockerFinished } from "@ganger/core";
import { blockerChipState } from "@ganger/core/blockers";
import { useAgentName, useQueuedReasonText } from "../labels";
import { useRowWindow } from "./row-window";
import {
  groupTickets,
  issueGroupsById,
  ticketStage,
  visibleGrouping,
} from "@ganger/app/tickets/groups";
import type { TicketGroup, TicketListView } from "@ganger/app/tickets/groups";
import {
  filterCounts,
  isClosedInTracker,
  isSelectableRow,
  issueStateKind,
  listBlocks,
  listRows,
  movingChildPhases,
  rowActionOf,
  withClosingGroupsOpen,
} from "./ticket-rows";
import type { TicketListBlock, TicketListRow } from "./ticket-rows";
import { ticketRunHistoryQuery } from "./tickets-query";

export type OpenRun = (runId: string, place?: "answer") => void;

export interface OlderTickets {
  readCount: number | null;
  more: boolean;
  reading: boolean;
  failed: boolean;
  errors: ReadonlyArray<TrackerLoadError>;
  onMore: () => void;
}

export interface TrackerListRead {
  loaded: boolean;
  fetching: boolean;
  readAt: string | null;
  refreshing: boolean;
}

const TRACKER_LIST_READ: TrackerListRead = {
  loaded: true,
  fetching: false,
  readAt: null,
  refreshing: false,
};

const SKELETON_ROWS = 8;

export interface TicketsScreenProps {
  page: TicketsPage;
  older?: OlderTickets;
  trackerRead?: TrackerListRead;
  allView?: WorkspacePick;
  filter: TicketFilter;
  view?: TicketListView;
  onViewChange?: (view: TicketListView) => void;
  selectedId: string | undefined;
  onFilterChange: (filter: TicketFilter) => void;
  onSelect: (ticketId: string) => void;
  onOpenRun: OpenRun;
  onOpenRuns: (ticket: TicketView) => void;
  onAssign: (input: AssignInput) => Promise<AssignResult>;
  onAssignMany: (input: BulkAssignInput) => Promise<BulkAssignResult>;
  onAssigned: (ticketId: string) => void;
  onShowInProgress?: (ticketId: string) => void;
  onClearSelection?: () => void;
  query?: string;
  onQueryChange?: (query: string) => void;
  onReadBlockers: (ticket: TicketView) => Promise<TicketBlockersResult>;
  onReread: () => Promise<void>;
}

export function TicketsScreen(props: TicketsScreenProps) {
  const { page } = props;
  switch (page.workspace.kind) {
    case "none":
    case "all":
      return <Notice body={<NoWorkspace />} />;
    case "one":
      return <TicketsOne {...props} workspaceId={page.workspace.workspace.id} />;
  }
}

function TicketsOne({ workspaceId, ...props }: TicketsScreenProps & { workspaceId: string }) {
  const t = useTranslations("tickets");
  const readAt = props.trackerRead?.readAt ?? null;
  const reread = useReread(props.onReread, props.page, readAt, workspaceId);
  return (
    <ScreenLayout
      header={
        <PageHeader
          title={t("title")}
          {...workspacePickerHeader(props.allView)}
          {...(props.page.trackerProjectCount === 0
            ? {}
            : {
                actions: (
                  <>
                    <TrackerReadLine read={props.trackerRead ?? TRACKER_LIST_READ} />
                    <RereadButton result={reread.result} onStart={reread.start} />
                  </>
                ),
              })}
        />
      }
    >
      <TicketsList key={workspaceId} {...props} workspaceId={workspaceId} reread={reread} />
    </ScreenLayout>
  );
}

function TrackerReadLine({ read }: { read: TrackerListRead }) {
  const t = useTranslations("tickets.trackerRead");
  const time = useTime();
  const pastReadAt = read.loaded && read.refreshing ? read.readAt : null;
  const agoMs = useAgoMs(pastReadAt);
  if (pastReadAt !== null) {
    return agoMs === null ? null : (
      <Text variant="meta">{t("refreshing", { ago: time.ago(pastReadAt, agoMs) })}</Text>
    );
  }
  return read.loaded && !read.fetching ? null : <Text variant="meta">{t("reading")}</Text>;
}

function Notice({ body }: { body: ReactNode }) {
  const t = useTranslations("tickets");
  return (
    <ScreenLayout header={<PageHeader title={t("title")} />}>
      <NoticeLayout>{body}</NoticeLayout>
    </ScreenLayout>
  );
}

function NoWorkspace() {
  const t = useTranslations("tickets");
  return <Text variant="body">{t("noWorkspace")}</Text>;
}

type RereadResult = "idle" | "reading" | "checking" | "failed" | "partial";

type Reread = ReturnType<typeof useReread>;

function useReread(
  onReread: () => Promise<void>,
  page: TicketsPage,
  readAt: string | null,
  workspaceId: string,
) {
  const t = useTranslations("tickets.reread");
  const [result, setResult] = useState<RereadResult>("idle");
  const failedProjects = page.errors.length;
  const [failedOn, setFailedOn] = useState<{ readAt: string | null } | null>(null);
  const latestReadAt = useRef(readAt);
  useLayoutEffect(() => {
    latestReadAt.current = readAt;
  }, [readAt]);
  const [rereads, setRereads] = useState(0);
  const [rereadIn, setRereadIn] = useState(workspaceId);
  if (rereadIn !== workspaceId) {
    setRereadIn(workspaceId);
    setResult("idle");
    setFailedOn(null);
  }
  if (result === "failed" && failedOn !== null && failedOn.readAt !== readAt) {
    setResult("idle");
    setFailedOn(null);
  }
  useEffect(() => {
    if (result !== "checking") return;
    if (failedProjects > 0) {
      setResult("partial");
      return;
    }
    setResult("idle");
    showToast(t("done"));
  }, [result, failedProjects, t]);
  const start = () => {
    setResult("reading");
    onReread().then(
      () => {
        setRereads((count) => count + 1);
        setResult("checking");
      },
      () => {
        setFailedOn({ readAt: latestReadAt.current });
        setResult("failed");
      },
    );
  };
  return { result, rereads, start };
}

export const REREAD_ANNOUNCE_MS = 5_000;

function useAnnouncement(result: RereadResult): RereadResult {
  const [announced, setAnnounced] = useState<RereadResult>("idle");
  useEffect(() => {
    setAnnounced(result);
    if (result !== "failed" && result !== "partial") return;
    const timer = setTimeout(() => setAnnounced("idle"), REREAD_ANNOUNCE_MS);
    return () => clearTimeout(timer);
  }, [result]);
  return announced;
}

function RereadButton({ result, onStart }: { result: RereadResult; onStart: () => void }) {
  const t = useTranslations("tickets.reread");
  const announced = useAnnouncement(result);
  return (
    <>
      <Button busy={{ active: result === "reading", label: t("reading") }} onClick={onStart}>
        {t("action")}
      </Button>
      <VisuallyHidden>
        <span role="status">
          {announced === "failed" ? t("failed") : announced === "partial" ? t("partial") : ""}
        </span>
      </VisuallyHidden>
    </>
  );
}

function OlderTicketsFooter({ older }: { older: OlderTickets }) {
  const t = useTranslations("tickets");
  return (
    <div {...stylex.props(styles.older)}>
      <div role="status" {...stylex.props(styles.olderStatus)}>
        {older.readCount === null ? null : (
          <Text variant="meta">{t("older.read", { count: older.readCount })}</Text>
        )}
        {older.failed ? (
          <Text variant="meta" tone="problem">
            {t("older.failed")}
          </Text>
        ) : (
          older.errors.map((error) => (
            <Text key={error.trackerProject} variant="meta" tone="problem">
              {t(`loadError.${error.reason}`, { project: error.trackerProject })}
            </Text>
          ))
        )}
      </div>
      {older.more ? (
        <Button busy={{ active: older.reading, label: t("reread.reading") }} onClick={older.onMore}>
          {t("older.more")}
        </Button>
      ) : null}
    </div>
  );
}

function TicketsList({
  workspaceId,
  page,
  older,
  trackerRead = TRACKER_LIST_READ,
  reread,
  filter,
  view = "grouped",
  onViewChange,
  selectedId,
  onFilterChange,
  onSelect,
  onOpenRun,
  onOpenRuns,
  onAssign,
  onAssignMany,
  onAssigned,
  onShowInProgress: showInProgressOf,
  onClearSelection,
  query: initialQuery = "",
  onQueryChange,
  onReadBlockers,
}: TicketsScreenProps & { workspaceId: string; reread: Reread }) {
  const t = useTranslations("tickets");
  const waitingForTracker = !trackerRead.loaded && page.trackerProjectCount > 0;
  const [bulkTarget, setBulkTarget] = useState<{ group: TicketGroup; opening: number } | null>(
    null,
  );
  const [bulkOpen, setBulkOpen] = useState(false);
  const bulkOpener = useRef<HTMLElement | null>(null);
  const bulkAssigned = useRef(false);
  const parentTitleRef = useRef<HTMLHeadingElement>(null);
  const openBulkAssign = (group: TicketGroup, opener: HTMLElement) => {
    bulkOpener.current = opener;
    bulkAssigned.current = false;
    setBulkTarget((current) => ({ group, opening: (current?.opening ?? 0) + 1 }));
    setBulkOpen(true);
  };
  const bulkFinalFocus = (): HTMLElement | null => {
    const title = parentTitleRef.current;
    if (bulkAssigned.current) {
      const owner = title?.closest<HTMLElement>("[data-group-id]");
      return owner?.dataset["groupId"] === bulkTarget?.group.id ? title : null;
    }
    const opener = bulkOpener.current;
    return opener?.isConnected === true ? opener : title;
  };
  const [query, setQueryState] = useState(initialQuery);
  const [seenQuery, setSeenQuery] = useState(initialQuery);
  const sentQueries = useRef(new Set<string>());
  if (seenQuery !== initialQuery) {
    setSeenQuery(initialQuery);
    if (sentQueries.current.has(initialQuery)) sentQueries.current.delete(initialQuery);
    else if (initialQuery !== query) setQueryState(initialQuery);
  }
  const setQuery = (next: string) => {
    setQueryState(next);
    sentQueries.current.add(next);
    onQueryChange?.(next);
  };
  const [panelPickedId, setPanelPickedId] = useState<string | null>(null);
  const [expansion, setExpansion] = useState<ReadonlyMap<string, boolean>>(new Map());
  const narrowing = `${filter}\u0000${query}`;
  const [expansionNarrowing, setExpansionNarrowing] = useState(narrowing);
  const [clearedId, setClearedId] = useState<string | null>(null);
  const [assignedId, setAssignedId] = useState<string | null>(null);
  if (expansionNarrowing !== narrowing) {
    setExpansionNarrowing(narrowing);
    setExpansion(new Map());
    setPanelPickedId(null);
    setClearedId(null);
    setAssignedId(null);
  }
  if (clearedId !== null && selectedId !== undefined && selectedId !== clearedId) {
    setClearedId(null);
  }
  const groupMotion = useIssueGroupMotion(`${view}\u0000${narrowing}`);
  const presentedExpansion = useMemo(
    () => withClosingGroupsOpen(expansion, groupMotion.phases),
    [expansion, groupMotion.phases],
  );
  const grouping = useMemo(
    () => groupTickets(page.tickets, page.childProgress),
    [page.tickets, page.childProgress],
  );
  const issueGroups = useMemo(
    () => issueGroupsById(page.tickets, grouping),
    [page.tickets, grouping],
  );
  const rows = useMemo(
    () =>
      listRows({
        view,
        tickets: page.tickets,
        grouping,
        filter,
        query,
        overrides: presentedExpansion,
        selectedId,
      }),
    [view, page.tickets, grouping, filter, query, presentedExpansion, selectedId],
  );
  const movingChildren = useMemo(
    () => movingChildPhases(rows, groupMotion.phases),
    [rows, groupMotion.phases],
  );
  const selectableRows = useMemo(
    () => rows.filter((row) => isSelectableRow(row) && movingChildren.get(row.id) !== "closing"),
    [rows, movingChildren],
  );
  const counts = useMemo(
    () => filterCounts(view, page.tickets, grouping, query),
    [view, page.tickets, grouping, query],
  );
  const unsearchedCounts = useMemo(
    () => filterCounts(view, page.tickets, grouping),
    [view, page.tickets, grouping],
  );
  const listedIds = useMemo(
    () =>
      new Set(
        listRows({
          view,
          tickets: page.tickets,
          grouping,
          filter,
          query,
          overrides: new Map(),
          selectedId,
        }).map((row) => row.id),
      ),
    [view, page.tickets, grouping, filter, query, selectedId],
  );
  const selectionExists =
    selectedId !== undefined &&
    (page.tickets.some((ticket) => ticket.id === selectedId) || issueGroups.has(selectedId));
  const effectiveId = selectionExists
    ? selectedId
    : clearedId === null
      ? selectableRows[0]?.id
      : undefined;
  const panelId =
    effectiveId !== undefined && (listedIds.has(effectiveId) || effectiveId === panelPickedId)
      ? effectiveId
      : undefined;
  const autoSelectedId = selectionExists ? undefined : panelId;
  const selectRef = useRef(onSelect);
  selectRef.current = onSelect;
  useEffect(() => {
    if (autoSelectedId !== undefined) selectRef.current(autoSelectedId);
  }, [autoSelectedId]);
  const selectedGroup = panelId === undefined ? null : (issueGroups.get(panelId) ?? null);
  const selectedTicket =
    panelId === undefined ? undefined : page.tickets.find((ticket) => ticket.id === panelId);
  const selectedIndex = rows.findIndex((row) => row.id === effectiveId);
  const rowKeys = useMemo(() => rows.map((row) => row.id), [rows]);
  const scrollRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const rowWindow = useRowWindow(listRef, rowKeys, selectedIndex, movingChildren);
  const moreBelow = useMoreBelow(scrollRef, listRef, rows.length);
  const blocks = listBlocks(rows, rowWindow, groupMotion.phases);
  const renderedRows = blocks.flatMap((block) => {
    if (block.kind === "row") return [block.row];
    if (block.kind !== "body" || block.phase === "closing") return [];
    return block.items.flatMap((item) => (item.kind === "line" ? [item.row] : []));
  });
  const tabbableId = renderedRows.some((row) => row.id === effectiveId)
    ? effectiveId
    : renderedRows.find(isSelectableRow)?.id;
  const [relationPickedId, setRelationPickedId] = useState<string | null>(null);
  const pendingRowFocus = useRef<string | null>(null);
  const onShowInProgress =
    showInProgressOf === undefined
      ? undefined
      : (id: string) => {
          pendingRowFocus.current = id;
          showInProgressOf(id);
        };

  useLayoutEffect(() => {
    const id = pendingRowFocus.current;
    if (id === null) return;
    const row = [...(listRef.current?.querySelectorAll<HTMLElement>("[data-row-key]") ?? [])].find(
      (candidate) => candidate.dataset["rowKey"] === id,
    );
    const button = row?.querySelector<HTMLElement>("[data-issue-select]");
    if (button === undefined || button === null) return;
    button.focus();
    pendingRowFocus.current = null;
  });

  const moveSelection = (move: IssueListMove, fromRowKey: string | null) => {
    const index = selectableRows.findIndex((row) => row.id === (fromRowKey ?? effectiveId));
    const last = selectableRows.length - 1;
    const nextIndex =
      move === "first"
        ? 0
        : move === "last"
          ? last
          : Math.min(Math.max(index + (move === "next" ? 1 : -1), 0), last);
    const next = selectableRows[nextIndex];
    if (next === undefined) return;
    pendingRowFocus.current = next.id;
    setPanelPickedId(null);
    onSelect(next.id);
  };
  const selectFromList = (id: string) => {
    pendingRowFocus.current = null;
    setPanelPickedId(null);
    onSelect(id);
  };
  const selectFromPanel = (id: string) => {
    setRelationPickedId(id);
    setPanelPickedId(id);
    for (const group of grouping.groups) {
      if (group.children.some((child) => child.id === id)) groupMotion.cancel(group.id);
    }
    setExpansion((current) => {
      const next = new Map(current);
      for (const group of grouping.groups) {
        if (group.children.some((child) => child.id === id)) next.delete(group.id);
      }
      return next;
    });
    onSelect(id);
  };
  const toggleGroup = (group: TicketGroup, expanded: boolean) => {
    const shownChildren = visibleGrouping(grouping, filter, query).groups.find(
      (visible) => visible.group.id === group.id,
    )?.children.length;
    groupMotion.toggle(group.id, !expanded, shownChildren ?? group.children.length);
    setExpansion((current) => new Map(current).set(group.id, !expanded));
  };
  const renderRow = (row: TicketListRow) => (
    <TicketListRowView
      key={row.id}
      row={row}
      page={page}
      issueGroups={issueGroups}
      selected={row.id === effectiveId}
      tabbable={row.id === tabbableId}
      groupPhase={groupMotion.phases.get(row.id)}
      onSelect={selectFromList}
      onToggle={toggleGroup}
      onOpenRun={onOpenRun}
      onAssign={onAssign}
      onAssigned={assignedFromList}
      {...(onShowInProgress === undefined ? {} : { onShowInProgress })}
      onBulkAssign={openBulkAssign}
    />
  );
  const renderBlock = (block: TicketListBlock) => {
    switch (block.kind) {
      case "space":
        return <div key={block.key} aria-hidden="true" style={{ height: block.height }} />;
      case "row":
        return renderRow(block.row);
      case "body":
        return (
          <IssueGroupBody
            key={`body-${block.groupId}`}
            phase={block.phase}
            childCount={block.childCount}
          >
            {block.items.map((item) =>
              item.kind === "space" ? (
                <div key={item.key} aria-hidden="true" style={{ height: item.height }} />
              ) : (
                <IssueGroupLine key={item.row.id} index={item.index}>
                  {renderRow(item.row)}
                </IssueGroupLine>
              ),
            )}
          </IssueGroupBody>
        );
    }
  };
  const assignedFromList = (id: string) => {
    setAssignedId(id);
    onAssigned(id);
  };

  let empty: string;
  const searchedOut = query.trim() !== "" && unsearchedCounts[filter] > 0;
  if (searchedOut) empty = t("noMatch", { query: query.trim() });
  else if (page.tickets.length > 0 || page.errors.length > 0) empty = t("empty");
  else if (page.trackerProjectCount === 0) empty = t("noProjects");
  else empty = t("noTickets");

  return (
    <>
      <SplitView
        fill={false}
        stackedListShare="larger"
        list={
          <div {...stylex.props(styles.listFrame)}>
            <div {...stylex.props(styles.listTop)}>
              {page.errors.length === 0 && reread.result !== "failed" ? null : (
                <Card surface="problem">
                  <div {...stylex.props(styles.lines)}>
                    {reread.result === "failed" ? (
                      <Text variant="body">{t("reread.failed")}</Text>
                    ) : null}
                    {page.errors.map((error) => (
                      <Text key={error.trackerProject} variant="body">
                        {t(`loadError.${error.reason}`, { project: error.trackerProject })}
                      </Text>
                    ))}
                  </div>
                </Card>
              )}
              {page.truncated.length === 0 ? null : (
                <div {...stylex.props(styles.lines)}>
                  {page.truncated.map((cut) => (
                    <Text key={cut.trackerProject} variant="meta">
                      {t("truncated", { project: cut.trackerProject, limit: cut.limit })}
                    </Text>
                  ))}
                </div>
              )}
              {filter === "done" && older?.readCount === null && older.more ? (
                <Text variant="meta" as="p">
                  {t("older.range", { days: RECENT_FINISHED_DAYS })}
                </Text>
              ) : null}
              <div data-tickets-toolbar="" {...stylex.props(styles.toolbar)}>
                <SegmentedTabs<TicketFilter>
                  value={filter}
                  onValueChange={onFilterChange}
                  label={t("filter.label")}
                  items={TICKET_FILTERS.map((key) => ({
                    value: key,
                    label: t(`filter.${key}`),
                    ...(waitingForTracker ? {} : { count: counts[key] }),
                  }))}
                />
                <div data-tickets-toolbar-end="" {...stylex.props(styles.toolbarEnd)}>
                  <div {...stylex.props(styles.toolbarTools)}>
                    <div {...stylex.props(styles.search)}>
                      <Input
                        type="search"
                        toolbar
                        aria-label={t("search.label")}
                        value={query}
                        onValueChange={setQuery}
                        placeholder={t("search.placeholder")}
                        autoComplete="off"
                      />
                    </div>
                    <IconToggleGroup<TicketListView>
                      label={t("view.label")}
                      value={view}
                      onValueChange={(next) => onViewChange?.(next)}
                      items={[
                        { value: "grouped", label: t("view.grouped"), icon: <GroupedViewIcon /> },
                        { value: "flat", label: t("view.flat"), icon: <FlatViewIcon /> },
                      ]}
                    />
                  </div>
                </div>
              </div>
            </div>
            <div aria-busy={waitingForTracker} {...stylex.props(styles.tableFrame)}>
              <IssueListFrame>
                <IssueListHead
                  keyLabel={t("columns.key")}
                  titleLabel={t("columns.title")}
                  runLabel={t("columns.lastRun")}
                  indented={view === "grouped"}
                />
                <div
                  ref={scrollRef}
                  data-more-below={moreBelow}
                  {...stylex.props(styles.scroll, moreBelow && styles.fadeBottom)}
                >
                  <div ref={listRef}>
                    {waitingForTracker ? (
                      <IssueListSkeleton rows={SKELETON_ROWS} indented={view === "grouped"} />
                    ) : rows.length === 0 ? (
                      <TableEmpty>
                        {page.tickets.length === 0 && page.errors.length === 0 ? (
                          <MascotMessage mood="resting" size="small">
                            {empty}
                          </MascotMessage>
                        ) : searchedOut ? (
                          <span {...stylex.props(styles.emptySearch)}>
                            <span>{empty}</span>
                            {older?.more === true ? <span>{t("older.searchHint")}</span> : null}
                            <Button onClick={() => setQuery("")}>{t("search.clear")}</Button>
                          </span>
                        ) : (
                          empty
                        )}
                      </TableEmpty>
                    ) : (
                      <IssueList label={t("listLabel")} onMove={moveSelection}>
                        {blocks.map(renderBlock)}
                      </IssueList>
                    )}
                  </div>
                  {filter === "done" &&
                  older !== undefined &&
                  (older.more || older.readCount !== null) ? (
                    <OlderTicketsFooter older={older} />
                  ) : null}
                </div>
              </IssueListFrame>
            </div>
          </div>
        }
        panel={
          selectedGroup !== null ? (
            <section aria-label={t("panel.label")}>
              <ParentIssuePanel
                key={selectedGroup.id}
                workspaceId={workspaceId}
                group={selectedGroup}
                titleRef={parentTitleRef}
                onBulkAssign={openBulkAssign}
                onSelectTicket={selectFromPanel}
                onOpenRun={onOpenRun}
                onOpenRuns={onOpenRuns}
                focusTitle={relationPickedId === selectedGroup.id}
                onFocusedTitle={() => setRelationPickedId(null)}
              />
            </section>
          ) : selectedTicket === undefined ? (
            <PanelEmpty
              takeFocus={assignedId !== null}
              onTookFocus={() => {
                if (assignedId !== null && assignedId === selectedId) {
                  setClearedId(assignedId);
                  onClearSelection?.();
                }
                setAssignedId(null);
              }}
            />
          ) : (
            <section aria-label={t("panel.label")}>
              <TicketPanel
                key={selectedTicket.id}
                workspaceId={workspaceId}
                ticket={selectedTicket}
                page={page}
                onOpenRun={onOpenRun}
                onOpenRuns={onOpenRuns}
                onSelectTicket={selectFromPanel}
                focusTitle={relationPickedId === selectedTicket.id}
                onFocusedTitle={() => setRelationPickedId(null)}
                onAssign={onAssign}
                onReadBlockers={onReadBlockers}
                rereads={reread.rereads}
                onAssigned={() => {
                  setAssignedId(selectedTicket.id);
                  onAssigned(selectedTicket.id);
                }}
                {...(onShowInProgress === undefined
                  ? {}
                  : { onShowInProgress: () => onShowInProgress(selectedTicket.id) })}
                focusOpenRun={assignedId === selectedTicket.id}
                onFocusedOpenRun={() => setAssignedId(null)}
              />
            </section>
          )
        }
      />
      {bulkTarget === null ? null : (
        <BulkAssignDialog
          key={bulkTarget.opening}
          group={issueGroups.get(bulkTarget.group.id) ?? bulkTarget.group}
          open={bulkOpen}
          onOpenChange={(next) => {
            setBulkOpen(next);
            if (!next && bulkAssigned.current) {
              setRelationPickedId(bulkTarget.group.id);
              onAssigned(bulkTarget.group.id);
            }
          }}
          onAssignMany={onAssignMany}
          onReadBlockers={onReadBlockers}
          onAssigned={() => {
            bulkAssigned.current = true;
          }}
          finalFocus={bulkFinalFocus}
        />
      )}
    </>
  );
}

function PanelEmpty({ takeFocus, onTookFocus }: { takeFocus: boolean; onTookFocus: () => void }) {
  const t = useTranslations("tickets.panel");
  const ref = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (!takeFocus) return;
    const active = document.activeElement;
    if (active === null || active === document.body) ref.current?.focus();
    onTookFocus();
  }, [takeFocus, onTookFocus]);
  return (
    <DetailPanel>
      <div data-panel-empty="">
        <Text ref={ref} tabIndex={-1} variant="body" tone="muted" as="p">
          {t("empty")}
        </Text>
      </div>
    </DetailPanel>
  );
}

function BulkAssignButton({
  group,
  inRow = false,
  onBulkAssign,
}: {
  group: TicketGroup;
  inRow?: boolean;
  onBulkAssign: (group: TicketGroup, opener: HTMLElement) => void;
}) {
  const t = useTranslations("tickets.bulkAssign");
  const count = assignableChildCount(group.children);
  if (count === 0) return null;
  return (
    <Button
      compact
      outlined={inRow}
      aria-label={t("triggerLabel", { count, key: group.root.key })}
      onClick={(event) => onBulkAssign(group, event.currentTarget)}
    >
      {t("trigger", { count })}
    </Button>
  );
}

function useMoreBelow(
  scrollRef: RefObject<HTMLElement | null>,
  contentRef: RefObject<HTMLElement | null>,
  rowCount: number,
): boolean {
  const [moreBelow, setMoreBelow] = useState(false);
  useLayoutEffect(() => {
    const scroller = scrollRef.current;
    if (scroller === null) return;
    const update = () => {
      setMoreBelow(scroller.scrollTop + scroller.clientHeight < scroller.scrollHeight - 1);
    };
    update();
    scroller.addEventListener("scroll", update, { passive: true });
    const observer = new ResizeObserver(update);
    observer.observe(scroller);
    if (contentRef.current !== null) observer.observe(contentRef.current);
    return () => {
      scroller.removeEventListener("scroll", update);
      observer.disconnect();
    };
  }, [scrollRef, contentRef, rowCount]);
  return moreBelow;
}

interface TicketListRowViewProps {
  row: TicketListRow;
  page: TicketsPage;
  selected: boolean;
  tabbable: boolean;
  groupPhase: IssueGroupPhase | undefined;
  onSelect: (id: string) => void;
  onToggle: (group: TicketGroup, expanded: boolean) => void;
  onOpenRun: OpenRun;
  onAssign: TicketsScreenProps["onAssign"];
  onAssigned: (id: string) => void;
  onShowInProgress?: (id: string) => void;
  onBulkAssign: (group: TicketGroup, opener: HTMLElement) => void;
  issueGroups: ReadonlyMap<string, TicketGroup>;
}

function TicketListRowView({ row, groupPhase, ...props }: TicketListRowViewProps) {
  const t = useTranslations("tickets.group");
  const expanded = row.kind === "parent" && row.expanded && groupPhase !== "closing";
  switch (row.kind) {
    case "loose-head":
      return <IssueGroupLabel rowKey={row.id} name={t("noParent")} count={row.count} />;
    case "parent":
      return (
        <ParentRow
          rowKey={row.id}
          group={row.group}
          toggle={{
            expanded,
            label: t(expanded ? "collapse" : "expand", { key: row.group.root.key }),
            onToggle: () => props.onToggle(row.group, expanded),
            moving: groupPhase !== undefined,
          }}
          surface={row.surface}
          indent="top"
          {...props}
        />
      );
    case "child":
      return <TicketRow ticket={row.ticket} indent="child" surface={row.surface} {...props} />;
    case "loose":
      return <TicketRow ticket={row.ticket} indent="top" {...props} />;
    case "flat":
      return row.group === null ? (
        <TicketRow ticket={row.ticket} indent="none" showParentLine {...props} />
      ) : (
        <ParentRow rowKey={row.id} group={row.group} indent="none" showParentLine {...props} />
      );
  }
}

type RowCommon = Omit<TicketListRowViewProps, "row" | "onToggle" | "groupPhase">;

function ParentRow({
  rowKey,
  group,
  toggle,
  surface,
  indent,
  showParentLine = false,
  page,
  selected,
  tabbable,
  onSelect,
  onOpenRun,
  onAssign,
  onAssigned,
  onShowInProgress,
  onBulkAssign,
}: RowCommon & {
  rowKey: string;
  group: TicketGroup;
  toggle?: { expanded: boolean; label: string; onToggle: () => void; moving: boolean };
  surface?: "none" | "first" | "middle" | "last" | "only";
  indent: "none" | "top";
  showParentLine?: boolean;
}) {
  const t = useTranslations("tickets.group");
  const progressSummary = useProgressSummary();
  const { progress, root, rootTicket } = group;
  const parentLine = showParentLine ? rootTicket?.ancestors[0] : undefined;
  const ownAction = rootTicket === null ? null : rowActionOf(rootTicket);
  const showBulk = toggle !== undefined && ownAction === null;
  return (
    <IssueRow
      rowKey={rowKey}
      label={`${root.key} ${root.title}`}
      selected={selected}
      tabbable={tabbable}
      onSelect={() => onSelect(group.id)}
      indent={indent}
      {...(surface === undefined ? {} : { surface })}
      {...(toggle === undefined ? {} : { toggle })}
      icon={
        <ProgressRing
          done={progress.done}
          total={progress.total}
          label={t("progress", { summary: progressSummary(progress) })}
        />
      }
      ticketKey={root.key}
      title={root.title}
      strong
      titleAfter={
        <>
          {t("count", { done: progress.done, total: progress.total })}
          {rootTicket === null || rootTicket.blockerWait === null ? null : (
            <WaitMark wait={rootTicket.blockerWait} />
          )}
        </>
      }
      {...(parentLine === undefined
        ? {}
        : { below: t("parentLine", { key: parentLine.key, title: parentLine.title }) })}
      run={<GroupRunSummary group={group} />}
      {...(showBulk
        ? { action: <BulkAssignButton group={group} inRow onBulkAssign={onBulkAssign} /> }
        : rootTicket === null
          ? {}
          : {
              action: (
                <TicketRowActionButton
                  ticket={rootTicket}
                  page={page}
                  onOpenRun={onOpenRun}
                  onAssign={onAssign}
                  onAssigned={onAssigned}
                  {...(onShowInProgress === undefined ? {} : { onShowInProgress })}
                />
              ),
            })}
    />
  );
}

function TicketRow({
  ticket,
  indent,
  surface,
  showParentLine = false,
  page,
  issueGroups,
  selected,
  tabbable,
  onSelect,
  onOpenRun,
  onAssign,
  onAssigned,
  onShowInProgress,
  onBulkAssign,
}: RowCommon & {
  ticket: TicketView;
  indent: "none" | "top" | "child";
  surface?: "none" | "first" | "middle" | "last" | "only";
  showParentLine?: boolean;
}) {
  const t = useTranslations("tickets.group");
  const parent = showParentLine ? ticket.ancestors[0] : undefined;
  const ownIssueGroup = issueGroups.get(ticket.id);
  const bulkGroup = indent === "child" && rowActionOf(ticket) === null ? ownIssueGroup : undefined;
  return (
    <IssueRow
      rowKey={ticket.id}
      label={`${ticket.key} ${ticket.title}`}
      selected={selected}
      tabbable={tabbable}
      onSelect={() => onSelect(ticket.id)}
      indent={indent}
      {...(surface === undefined ? {} : { surface })}
      icon={
        <IssueStateIcon
          kind={issueStateKind(ticket.trackerState.category)}
          label={ticket.trackerState.name}
        />
      }
      ticketKey={ticket.key}
      title={ticket.title}
      {...(ticket.blockerWait === null
        ? {}
        : { titleAfter: <WaitMark wait={ticket.blockerWait} /> })}
      {...(parent === undefined
        ? {}
        : { below: t("parentLine", { key: parent.key, title: parent.title }) })}
      run={
        ownIssueGroup === undefined ? (
          <TicketRunCell ticket={ticket} />
        ) : (
          <GroupRunSummary group={ownIssueGroup} />
        )
      }
      action={
        bulkGroup === undefined ? (
          <TicketRowActionButton
            ticket={ticket}
            page={page}
            onOpenRun={onOpenRun}
            onAssign={onAssign}
            onAssigned={onAssigned}
            {...(onShowInProgress === undefined ? {} : { onShowInProgress })}
          />
        ) : (
          <BulkAssignButton group={bulkGroup} inRow onBulkAssign={onBulkAssign} />
        )
      }
    />
  );
}

export function runDisplayStatus(run: TicketRun): PillStatus {
  return run.state === "ended"
    ? runStatus(run)
    : runStatusAwaiting(run, { kind: run.waitingOn, awaitsOperator: run.awaitsOperator });
}

function TicketRunCell({ ticket }: { ticket: TicketView }) {
  const t = useTranslations("tickets");
  const statusName = useStatusName();
  const run = lastRun(ticket);
  if (run === undefined)
    return isClosedInTracker(ticket) ? null : <Text variant="meta">{t("unassigned")}</Text>;
  const status = runDisplayStatus(run);
  const name = statusName(status);
  const pullRequest = endedPullRequest(run);
  return (
    <span {...stylex.props(styles.runLine)}>
      <StatusDot status={status} />
      <Text variant="meta">
        {run.state === "running" && run.runnerName !== null ? `${name} · ${run.runnerName}` : name}
        {pullRequest === null ? null : (
          <>
            {" · "}
            <RunPullRequestLink pullRequest={pullRequest} />
          </>
        )}
      </Text>
    </span>
  );
}

function endedPullRequest(run: TicketRun): TicketRunPullRequest | null {
  return run.state === "ended" ? run.pullRequest : null;
}

function RunPullRequestLink({ pullRequest }: { pullRequest: TicketRunPullRequest }) {
  const t = useTranslations("tickets.row");
  const label = t("pullRequest", { pr: pullRequest.displayId });
  return pullRequest.url === null ? label : <RowLink href={pullRequest.url}>{label}</RowLink>;
}

function GroupRunSummary({ group }: { group: TicketGroup }) {
  const t = useTranslations("tickets.group");
  const statusName = useStatusName();
  const counts = new Map<PillStatus, number>();
  for (const child of group.children) {
    const run = lastRun(child);
    if (run === undefined || ticketStage(child) === "finished") continue;
    if (run.state === "ended" && (run.summary !== "failed" || child.isParentIssue)) continue;
    const status = runDisplayStatus(run);
    counts.set(status, (counts.get(status) ?? 0) + 1);
  }
  const childSummary = [...counts]
    .map(([status, count]) => `${statusName(status)} ${count}`)
    .join(" · ");
  const ownRun = group.rootTicket === null ? undefined : lastRun(group.rootTicket);
  if (ownRun !== undefined && ownRun.state !== "ended") {
    const status = runDisplayStatus(ownRun);
    const own = t("ownRun", { status: statusName(status) });
    return (
      <span {...stylex.props(styles.runLine)}>
        <StatusDot status={status} />
        <Text variant="meta">{childSummary === "" ? own : `${own} · ${childSummary}`}</Text>
      </span>
    );
  }
  if (childSummary === "")
    return (
      <Text variant="meta" tone="muted">
        {t("noActiveRuns")}
      </Text>
    );
  return <Text variant="meta">{childSummary}</Text>;
}

function answerLabelKey(run: TicketRun): "check" | "answer" {
  return run.state !== "ended" && run.waitingOn === "human-check" ? "check" : "answer";
}

function TicketRowActionButton({
  ticket,
  page,
  onOpenRun,
  onAssign,
  onAssigned,
  onShowInProgress,
}: {
  ticket: TicketView;
  page: TicketsPage;
  onOpenRun: OpenRun;
  onAssign: TicketsScreenProps["onAssign"];
  onAssigned: (id: string) => void;
  onShowInProgress?: (id: string) => void;
}) {
  const t = useTranslations("tickets.row");
  const action = rowActionOf(ticket);
  const run = lastRun(ticket);
  if (action === null) return null;
  if (action === "answer" || action === "open-run") {
    if (run === undefined) return null;
    return (
      <Button compact onClick={() => onOpenRun(run.id, action === "answer" ? "answer" : undefined)}>
        {action === "answer" ? t(answerLabelKey(run)) : t("openRun")}
      </Button>
    );
  }
  if (ticket.assignability.kind !== "ready") return null;
  return (
    <AssignDialog
      ticket={ticket}
      defaults={ticket.assignability.defaults}
      runners={page.runners}
      agents={page.agents}
      triggerLabel={action === "assign" ? t("assign") : t("newRun")}
      triggerInRow
      onAssign={onAssign}
      onAssigned={() => onAssigned(ticket.id)}
      {...(onShowInProgress === undefined
        ? {}
        : { onShowInProgress: () => onShowInProgress(ticket.id) })}
    />
  );
}

function ParentIssuePanel({
  workspaceId,
  group,
  titleRef,
  onBulkAssign,
  onSelectTicket,
  onOpenRun,
  onOpenRuns,
  focusTitle,
  onFocusedTitle,
}: {
  workspaceId: string;
  group: TicketGroup;
  titleRef: RefObject<HTMLHeadingElement | null>;
  onBulkAssign: (group: TicketGroup, opener: HTMLElement) => void;
  onSelectTicket: (id: string) => void;
  onOpenRun: OpenRun;
  onOpenRuns: (ticket: TicketView) => void;
  focusTitle: boolean;
  onFocusedTitle: () => void;
}) {
  const t = useTranslations("tickets.panel");
  const tTickets = useTranslations("tickets");
  const statusName = useStatusName();
  const progressSummary = useProgressSummary();
  const { root, rootTicket, progress, children } = group;
  useEffect(() => {
    if (!focusTitle) return;
    titleRef.current?.focus();
    onFocusedTitle();
  }, [focusTitle, onFocusedTitle, titleRef]);
  const meta = [root.key, rootTicket?.trackerProject.name, t("parentIssue")]
    .filter((part) => part !== undefined)
    .join(" · ");
  return (
    <DetailPanel>
      <div data-group-id={group.id}>
        <TicketPanelHead
          titleRef={titleRef}
          meta={meta}
          url={root.url}
          title={root.title}
          chips={<Chip wrapText>{root.state.name}</Chip>}
          {...(rootTicket === null ? { subtitle: t("outOfScope") } : {})}
        />
      </div>
      {rootTicket === null ? (
        <Actions>
          <BulkAssignButton group={group} onBulkAssign={onBulkAssign} />
        </Actions>
      ) : (
        <>
          <PanelSection
            title={t("childrenTitle")}
            titleRole="subheading"
            count={children.length}
            meta={<BulkAssignButton group={group} onBulkAssign={onBulkAssign} />}
          >
            <span {...stylex.props(styles.runLine)}>
              <ProgressRing
                done={progress.done}
                total={progress.total}
                label={tTickets("group.progress", { summary: progressSummary(progress) })}
              />
              <Text variant="meta">{progressSummary(progress)}</Text>
            </span>
            <PanelList>
              {children.map((child) => {
                const run = lastRun(child);
                const pullRequest = run === undefined ? null : endedPullRequest(run);
                return (
                  <PanelListRow
                    key={child.id}
                    marker={
                      <IssueStateIcon
                        kind={issueStateKind(child.trackerState.category)}
                        label={child.trackerState.name}
                      />
                    }
                    ticketKey={child.key}
                    title={child.title}
                    done={child.trackerState.category === "completed"}
                    {...(run === undefined ? {} : { trailing: statusName(runDisplayStatus(run)) })}
                    {...(pullRequest === null
                      ? {}
                      : {
                          after: <RunPullRequestLink pullRequest={pullRequest} />,
                        })}
                    onClick={() => onSelectTicket(child.id)}
                  />
                );
              })}
            </PanelList>
          </PanelSection>
          <PanelSection title={t("ticketInfo")} titleRole="subheading">
            <DefinitionList>
              <DefinitionItem label={t("priority")} empty={rootTicket.priority === "none"}>
                {rootTicket.priority === "none"
                  ? t("none")
                  : tTickets(`priority.${rootTicket.priority}`)}
              </DefinitionItem>
              <DefinitionItem label={t("labels")} empty={rootTicket.labels.length === 0}>
                {rootTicket.labels.length === 0 ? (
                  t("none")
                ) : (
                  <span {...stylex.props(styles.chips)}>
                    {rootTicket.labels.map((label) => (
                      <Chip key={label.name} wrapText>
                        {label.name}
                      </Chip>
                    ))}
                  </span>
                )}
              </DefinitionItem>
            </DefinitionList>
          </PanelSection>
          <TicketRuns
            workspaceId={workspaceId}
            ticket={rootTicket}
            onOpenRun={onOpenRun}
            onOpenRuns={onOpenRuns}
          />
        </>
      )}
    </DetailPanel>
  );
}

function useProgressSummary(): (progress: TicketGroup["progress"]) => string {
  const t = useTranslations("tickets.panel.progress");
  return (progress) => {
    if (progress.total === 0) return t("none");
    if (progress.done >= progress.total) return t("allDone", { total: progress.total });
    const parts = [
      progress.done > 0 ? t("done", { count: progress.done }) : null,
      progress.inProgress > 0 ? t("inProgress", { count: progress.inProgress }) : null,
      progress.remaining > 0 ? t("remaining", { count: progress.remaining }) : null,
    ].filter((part) => part !== null);
    return t("of", { total: progress.total, parts: parts.join(" · ") });
  };
}

function TicketPanelHead({
  meta,
  url,
  title,
  chips,
  subtitle,
  titleRef,
}: {
  titleRef: RefObject<HTMLHeadingElement | null>;
  meta: string;
  url: string | null;
  title: string;
  chips: ReactNode;
  subtitle?: string;
}) {
  const t = useTranslations("tickets.panel");
  return (
    <PanelHeader
      eyebrow={meta}
      corner={
        url === null ? null : (
          <ExternalIconLink href={url} label={`${t("openInTracker")} (${t("newTab")})`} />
        )
      }
      title={title}
      titleRef={titleRef}
      status={chips}
      {...(subtitle === undefined ? {} : { subtitle })}
    />
  );
}

function WaitMark({ wait }: { wait: BlockerReason }) {
  const t = useTranslations("domain.blocker");
  const unfinished = wait.blockers.filter((blocker) => !isBlockerFinished(blocker.stateCategory));
  if (wait.kind === "blockers-stuck") {
    const shown = wait.blocker ?? unfinished[0];
    const cause = t(`stuckCause.${wait.cause}`);
    return (
      <span {...stylex.props(styles.waitMark)}>
        {shown === undefined ? (
          <Text variant="meta" tone="problem">
            {cause}
          </Text>
        ) : (
          <BlockerChip
            state={wait.cause === "canceled" ? "canceled" : "stuck"}
            ticketKey={shown.key}
            stateName={cause}
          />
        )}
      </span>
    );
  }
  const [first, ...rest] = unfinished;
  if (first === undefined) return null;
  return (
    <span {...stylex.props(styles.waitMark)}>
      <BlockerChip
        state={blockerChipState(first.stateCategory)}
        ticketKey={first.key}
        stateName={t("waiting")}
      />
      {rest.length === 0 ? null : <Text variant="meta">{t("more", { count: rest.length })}</Text>}
    </span>
  );
}

export type BlockerRead =
  | { status: "idle" }
  | { status: "reading" }
  | { status: "done"; result: TicketBlockersResult };

function storedBlockerRead(stored: BlockerReason): BlockerRead {
  const blockers = allBlockersOf(stored);
  const unread =
    stored.kind === "blockers-stuck" && stored.cause === "unreadable" && blockers.length === 0;
  return {
    status: "done",
    result: unread ? { ok: false, reason: "failed" } : { ok: true, blockers },
  };
}

function useTicketBlockers(
  ticket: TicketView,
  onReadBlockers: TicketsScreenProps["onReadBlockers"],
  rereads: number,
) {
  const [read, setRead] = useState<BlockerRead>({ status: "idle" });
  const latestRead = useRef(0);
  const seenRereads = useRef(rereads);
  const start = () => {
    latestRead.current += 1;
    const thisRead = latestRead.current;
    setRead({ status: "reading" });
    onReadBlockers(ticket).then(
      (result) => {
        if (latestRead.current === thisRead) setRead({ status: "done", result });
      },
      () => {
        if (latestRead.current === thisRead)
          setRead({ status: "done", result: { ok: false, reason: "failed" } });
      },
    );
  };
  useEffect(() => {
    if (seenRereads.current === rereads) return;
    seenRereads.current = rereads;
    if (ticket.blockerWait === null && read.status !== "idle") start();
  }, [rereads]);
  return ticket.blockerWait === null
    ? { read, start }
    : { read: storedBlockerRead(ticket.blockerWait), start: null };
}

function RelationGroup({
  title,
  count,
  children,
}: {
  title: string;
  count: number;
  children: ReactNode;
}) {
  const titleId = useId();
  return (
    <div role="group" aria-labelledby={titleId} {...stylex.props(styles.relationGroup)}>
      <span id={titleId}>
        <Text variant="label">{title}</Text>
        {count === 0 ? null : (
          <>
            {" "}
            <Text variant="label" tone="muted" numeric>
              {count}
            </Text>
          </>
        )}
      </span>
      {children}
    </div>
  );
}

function BlockerReadStatus({ read }: { read: BlockerRead }) {
  const t = useTranslations("tickets.panel");
  if (read.status === "idle") return <Text variant="meta">{t("blockersUnread")}</Text>;
  if (read.status === "reading") return <Text variant="meta">{t("blockersReadingNote")}</Text>;
  if (!read.result.ok)
    return (
      <Text variant="meta" tone="problem">
        {t(`blockersFailed.${read.result.reason}`)}
      </Text>
    );
  if (read.result.blockers.length === 0) return <Text variant="meta">{t("blockersNone")}</Text>;
  return (
    <VisuallyHidden>{t("blockersLoaded", { count: read.result.blockers.length })}</VisuallyHidden>
  );
}

export interface TicketRelationsProps {
  ticket: TicketView;
  tickets: ReadonlyArray<TicketView>;
  read: BlockerRead;
  onRead: (() => void) | null;
  onSelectTicket: (ticketId: string) => void;
}

export function TicketRelations({
  ticket,
  tickets,
  read,
  onRead,
  onSelectTicket,
}: TicketRelationsProps) {
  const t = useTranslations("tickets.panel");
  const statusName = useStatusName();
  const blockers = read.status === "done" && read.result.ok ? read.result.blockers : [];
  const known = new Map(tickets.map((candidate) => [candidate.id, candidate]));
  const pick = (key: string) => {
    const id = ticketId(ticket.connection, key);
    return known.has(id) ? { onClick: () => onSelectTicket(id) } : {};
  };
  return (
    <PanelSection
      title={t("relations")}
      titleRole="subheading"
      info={<InfoTip label={t("relationsInfo")} content={t("relationsNote")} />}
      {...(onRead === null
        ? {}
        : {
            meta: (
              <Button
                compact
                busy={{ active: read.status === "reading", label: t("blockersReading") }}
                onClick={onRead}
              >
                {read.status === "done" ? t("blockersReread") : t("blockersRead")}
              </Button>
            ),
          })}
    >
      <RelationGroup title={t("blockers")} count={blockers.length}>
        <div role="status">
          <BlockerReadStatus read={read} />
        </div>
        {blockers.length === 0 ? null : (
          <PanelList>
            {blockers.map((blocker) => {
              const state = blockerChipState(blocker.stateCategory);
              return (
                <PanelListRow
                  key={blocker.key}
                  marker={<span aria-hidden="true" {...stylex.props(blockerDotStyles(state))} />}
                  ticketKey={blocker.key}
                  title={blocker.title}
                  done={state === "done"}
                  trailing={blocker.stateName}
                  {...pick(blocker.key)}
                />
              );
            })}
          </PanelList>
        )}
      </RelationGroup>
      <RelationGroup title={t("waiting")} count={ticket.waitingTickets.length}>
        {ticket.waitingTickets.length === 0 ? (
          <Text variant="meta">{t("waitingNone")}</Text>
        ) : (
          <PanelList>
            {ticket.waitingTickets.map((waiter) => {
              const found = known.get(ticketId(ticket.connection, waiter.key));
              const run = found === undefined ? undefined : lastRun(found);
              const status = run === undefined ? null : runStatus(run);
              return (
                <PanelListRow
                  key={waiter.key}
                  ticketKey={waiter.key}
                  title={found?.title ?? waiter.title ?? ""}
                  {...(status === null
                    ? {}
                    : {
                        marker: <StatusDot status={status} />,
                        trailing: statusName(status),
                      })}
                  {...pick(waiter.key)}
                />
              );
            })}
          </PanelList>
        )}
      </RelationGroup>
    </PanelSection>
  );
}

export const VISIBLE_RUN_ROWS = 5;

function TicketRuns({
  workspaceId,
  ticket,
  onOpenRun,
  onOpenRuns,
}: {
  workspaceId: string;
  ticket: TicketView;
  onOpenRun: OpenRun;
  onOpenRuns: (ticket: TicketView) => void;
}) {
  const t = useTranslations("tickets.panel");
  const statusName = useStatusName();
  const {
    data: runs,
    errorUpdateCount,
    isFetching,
    refetch,
  } = useQuery({ ...ticketRunHistoryQuery(workspaceId, ticket), enabled: ticket.runCount > 0 });
  if (ticket.runCount === 0) return null;
  const readFailedBefore = errorUpdateCount > 0;
  const showsFailure = readFailedBefore && !isFetching;
  if (runs === undefined)
    return (
      <PanelSection
        title={t("runs")}
        titleRole="subheading"
        count={ticket.runCount}
        {...(readFailedBefore
          ? {
              meta: (
                <Button
                  compact
                  busy={{ active: isFetching, label: t("runsRereading") }}
                  onClick={() => void refetch()}
                >
                  {t("runsReread")}
                </Button>
              ),
            }
          : {})}
      >
        <div role="status">
          <Text variant="meta" {...(showsFailure ? { tone: "problem" as const } : {})}>
            {showsFailure ? t("runsFailed") : t("runsReading")}
          </Text>
        </div>
      </PanelSection>
    );
  return (
    <PanelSection title={t("runs")} titleRole="subheading" count={runs.length}>
      <PanelList>
        {runs.slice(0, VISIBLE_RUN_ROWS).map((run) => {
          const status = runDisplayStatus(run);
          return (
            <PanelListRow
              key={run.id}
              marker={<StatusDot status={status} />}
              title={`${statusName(status)} · ${run.runnerName ?? t("noRunnerName")}`}
              trailing={<RunTime run={run} />}
              onClick={() => onOpenRun(run.id)}
            />
          );
        })}
      </PanelList>
      {runs.length <= VISIBLE_RUN_ROWS ? null : (
        <div>
          <Button variant="ghost" compact onClick={() => onOpenRuns(ticket)}>
            {t("runsAll")}
          </Button>
        </div>
      )}
    </PanelSection>
  );
}

function readableRepo(repo: { id: string; name: string } | undefined, fallback: string): string {
  const name = repo?.name ?? fallback;
  return name === (repo?.id ?? fallback) ? name.replace(/^[a-z][a-z0-9-]*:/, "") : name;
}

function AssignmentSetup({ ticket }: { ticket: TicketView }) {
  const t = useTranslations("tickets.panel");
  const agentName = useAgentName();
  const { mapping } = ticket;
  const labels = ticket.labels.toSorted((a, b) => Number(b.autoAssign) - Number(a.autoAssign));
  return (
    <PanelSection title={t("setup")} titleRole="subheading">
      <DefinitionList>
        <DefinitionItem label={t("mapping")} empty={mapping === null}>
          {mapping === null
            ? t("noMapping")
            : t("mappingValue", {
                project: readableRepo(
                  mapping.repos.find((repo) => repo.id === mapping.runnerProject),
                  mapping.runnerProject,
                ),
                agent: agentName(mapping.agent),
              })}
        </DefinitionItem>
        <DefinitionItem label={t("labels")} empty={labels.length === 0}>
          {labels.length === 0 ? (
            t("none")
          ) : (
            <span {...stylex.props(styles.chips)}>
              {labels.map((label) =>
                label.autoAssign ? (
                  <Chip key={label.name} tone="accent" wrapText>
                    {`${label.name} · ${t("autoAssign")}`}
                  </Chip>
                ) : (
                  <Chip key={label.name} wrapText>
                    {label.name}
                  </Chip>
                ),
              )}
            </span>
          )}
        </DefinitionItem>
      </DefinitionList>
    </PanelSection>
  );
}

function LastRunStatus({ run }: { run: TicketRun | undefined }) {
  const t = useTranslations("tickets");
  const statusName = useStatusName();
  if (run === undefined) return <Text variant="meta">{t("unassigned")}</Text>;
  const status = runDisplayStatus(run);
  return <StatusPill status={status}>{statusName(status)}</StatusPill>;
}

type NextStep =
  | "parent-issue"
  | "closed"
  | "unassigned"
  | "no-mapping"
  | "queued"
  | "running"
  | "waiting-for-input"
  | "paused"
  | "disconnected"
  | "succeeded"
  | "needs-check"
  | "failed"
  | "canceled";

function nextStepOf(ticket: TicketView): NextStep {
  const run = lastRun(ticket);
  if (ticket.isParentIssue && ticket.assignability.kind !== "active-run") return "parent-issue";
  if (run === undefined && isClosedInTracker(ticket)) return "closed";
  if (ticket.assignability.kind === "no-mapping") return "no-mapping";
  if (run === undefined) return "unassigned";
  if (run.state !== "ended") return run.state;
  return run.summary;
}

function useNextSentence(ticket: TicketView, read: BlockerRead): string {
  const t = useTranslations("tickets.panel");
  const queuedReasonText = useQueuedReasonText();
  if (ticket.blockerWait !== null) return queuedReasonText(ticket.blockerWait);
  const step = nextStepOf(ticket);
  if (step !== "unassigned" || read.status !== "done" || !read.result.ok) return t(`next.${step}`);
  const unfinished = read.result.blockers.filter(
    (blocker) => !isBlockerFinished(blocker.stateCategory),
  );
  const [first] = unfinished;
  if (first === undefined || unfinished.some((blocker) => blocker.stateCategory === "canceled"))
    return t(`next.${step}`);
  return t("next.unassignedBlocked", { key: first.key, rest: unfinished.length - 1 });
}

function TicketPanel({
  workspaceId,
  ticket,
  page,
  onOpenRun,
  onOpenRuns,
  onSelectTicket,
  focusTitle,
  onFocusedTitle,
  onAssign,
  onReadBlockers,
  rereads,
  onAssigned,
  focusOpenRun,
  onFocusedOpenRun,
  onShowInProgress,
}: {
  workspaceId: string;
  ticket: TicketView;
  page: TicketsPage;
  onOpenRun: OpenRun;
  onOpenRuns: (ticket: TicketView) => void;
  onSelectTicket: (ticketId: string) => void;
  focusTitle: boolean;
  onFocusedTitle: () => void;
  onAssign: TicketsScreenProps["onAssign"];
  onReadBlockers: TicketsScreenProps["onReadBlockers"];
  rereads: number;
  onAssigned: () => void;
  focusOpenRun: boolean;
  onFocusedOpenRun: () => void;
  onShowInProgress?: () => void;
}) {
  const t = useTranslations("tickets.panel");
  const tTickets = useTranslations("tickets");
  const { read, start } = useTicketBlockers(ticket, onReadBlockers, rereads);
  const nextSentence = useNextSentence(ticket, read);
  const run = lastRun(ticket);
  const { assignability } = ticket;
  const openRunRef = useRef<HTMLSpanElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (!focusOpenRun) return;
    const button = openRunRef.current?.querySelector("button");
    if (button === null || button === undefined) return;
    button.focus();
    onFocusedOpenRun();
  }, [focusOpenRun, assignability.kind, onFocusedOpenRun]);
  useEffect(() => {
    if (!focusTitle) return;
    titleRef.current?.focus();
    onFocusedTitle();
  }, [focusTitle, onFocusedTitle]);

  const openRunId = assignability.kind === "active-run" ? assignability.runId : run?.id;
  const parentIssue = ticket.ancestors[0];
  const parentId = parentIssue === undefined ? "" : ticketId(ticket.connection, parentIssue.key);
  const topIssue = ticket.ancestors.at(-1);
  const parentIsKnown =
    page.tickets.some((candidate) => candidate.id === parentId) ||
    (topIssue !== undefined && parentIssue?.key === topIssue.key);
  return (
    <DetailPanel>
      <div {...stylex.props(styles.panelHead)}>
        <div>
          <TicketPanelHead
            titleRef={titleRef}
            meta={`${ticket.key} · ${ticket.trackerProject.name}`}
            url={ticket.url}
            title={ticket.title}
            chips={
              <>
                <Chip wrapText>{ticket.trackerState.name}</Chip>
                {ticket.priority === "none" ? null : (
                  <Chip>{tTickets(`priority.${ticket.priority}`)}</Chip>
                )}
              </>
            }
          />
        </div>
        {parentIssue === undefined ? null : (
          <div {...stylex.props(styles.parentLine)}>
            <Text variant="meta">{t("parentLink")}</Text>
            <PanelList>
              <PanelListRow
                ticketKey={parentIssue.key}
                title={parentIssue.title}
                {...(parentIsKnown ? { onClick: () => onSelectTicket(parentId) } : {})}
                {...(parentIsKnown || parentIssue.url === null
                  ? {}
                  : {
                      trailing: (
                        <ExternalIconLink
                          href={parentIssue.url}
                          label={`${t("openInLinear")} (${t("newTab")})`}
                        />
                      ),
                    })}
              />
            </PanelList>
          </div>
        )}
      </div>
      <Card label={t("lastRun")}>
        <div {...stylex.props(styles.lastRun)}>
          <div {...stylex.props(styles.lastRunState)}>
            {run === undefined ? (
              <Text variant="ui">{isClosedInTracker(ticket) ? t("noRunClosed") : t("noRun")}</Text>
            ) : (
              <>
                <LastRunStatus run={run} />
                <span {...stylex.props(styles.lastRunRunner)}>
                  <Text variant="meta" wrap="anywhere">
                    {run.runnerName ?? t("noRunnerName")}
                  </Text>
                  {run.state === "ended" ? <RunPullRequest run={run} /> : null}
                </span>
                <RunTime run={run} />
              </>
            )}
          </div>
          <Text variant="body">{nextSentence}</Text>
          <Actions>
            {assignability.kind === "ready" && !ticket.isParentIssue ? (
              <AssignDialog
                ticket={ticket}
                defaults={assignability.defaults}
                runners={page.runners}
                agents={page.agents}
                triggerLabel={run === undefined ? t("assign") : t("reassign")}
                {...(isWorkDone(ticket, run) ? { triggerVariant: "secondary" as const } : {})}
                onAssign={onAssign}
                onAssigned={onAssigned}
                {...(onShowInProgress === undefined ? {} : { onShowInProgress })}
              />
            ) : null}
            {openRunId === undefined ? null : (
              <span ref={openRunRef} {...stylex.props(styles.contents)}>
                {run !== undefined && run.id === openRunId && run.state === "waiting-for-input" ? (
                  <Button onClick={() => onOpenRun(openRunId, "answer")}>
                    {t(answerLabelKey(run))}
                  </Button>
                ) : (
                  <Button onClick={() => onOpenRun(openRunId)}>{t("openRun")}</Button>
                )}
              </span>
            )}
          </Actions>
        </div>
      </Card>
      <TicketRelations
        ticket={ticket}
        tickets={page.tickets}
        read={read}
        onRead={start}
        onSelectTicket={onSelectTicket}
      />
      <TicketRuns
        workspaceId={workspaceId}
        ticket={ticket}
        onOpenRun={onOpenRun}
        onOpenRuns={onOpenRuns}
      />
      <AssignmentSetup ticket={ticket} />
    </DetailPanel>
  );
}

function isWorkDone(ticket: TicketView, run: TicketRun | undefined): boolean {
  return isClosedInTracker(ticket) || (run?.state === "ended" && run.summary === "succeeded");
}

function RunPullRequest({ run }: { run: TicketRun & { state: "ended" } }) {
  const t = useTranslations("tickets.panel");
  const domain = useTranslations("domain");
  const row = useTranslations("tickets.row");
  const state = currentPrState(run);
  const stateName = state === "none" ? null : domain(`prState.${state}`);
  const pullRequest = run.pullRequest;
  if (pullRequest === null)
    return stateName === null ? null : (
      <Text variant="meta">{t("prState", { state: stateName })}</Text>
    );
  const pr = pullRequest.displayId;
  const link = (chunks: ReactNode) =>
    pullRequest.url === null ? (
      chunks
    ) : (
      <TextLink href={pullRequest.url} external>
        {chunks}
      </TextLink>
    );
  return (
    <Text variant="meta">
      {stateName === null
        ? link(row("pullRequest", { pr }))
        : t.rich("pullRequest", { pr, state: stateName, link })}
    </Text>
  );
}

function RunTime({ run }: { run: TicketRun }) {
  const { ago, elapsed } = useTime();
  return run.state === "ended" ? (
    <TimeSlot dateTime={run.endedAt}>{ago(run.endedAt, run.endedAgoMs)}</TimeSlot>
  ) : (
    <TimeSlot>{elapsed(run.elapsedMs)}</TimeSlot>
  );
}

const styles = stylex.create({
  listFrame: {
    display: "grid",
    gridTemplateRows: "auto minmax(0, 1fr)",
    height: "100%",
    minHeight: 0,
  },
  listTop: { display: "flex", flexDirection: "column", gap: space.s4, paddingBottom: space.s4 },
  lines: { display: "flex", flexDirection: "column", gap: space.s1 },
  toolbar: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    gap: space.s3,
  },
  toolbarEnd: {
    display: "flex",
    flexGrow: 1,
    flexBasis: 0,
    alignItems: "center",
    justifyContent: "flex-end",
    minWidth: `calc(${size.searchFloorWidth} + ${space.s2} + 2 * ${size.control})`,
    maxWidth: `calc(${size.searchMinWidth} + ${space.s2} + 3 * ${size.control})`,
    marginInlineStart: "auto",
  },
  toolbarTools: { display: "flex", alignItems: "center", gap: space.s2, minWidth: 0 },
  search: { flexShrink: 1, width: size.searchMinWidth, minWidth: size.searchFloorWidth },
  olderStatus: {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: space.s1,
  },
  older: {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: space.s2,
    paddingBlock: space.s4,
  },
  emptySearch: {
    display: "inline-flex",
    flexDirection: "column",
    alignItems: "flex-start",
    gap: space.s3,
  },
  tableFrame: { display: "grid", gridTemplateRows: "minmax(0, 1fr)", minHeight: 0 },
  scroll: {
    flexGrow: 1,
    minHeight: 0,
    overflowY: "auto",
    overflowAnchor: "none",
    overscrollBehavior: "contain",
  },
  fadeBottom: {
    maskImage: `linear-gradient(to bottom, currentColor calc(100% - ${space.s10}), transparent)`,
  },
  contents: { display: "contents" },
  panelHead: { display: "flex", flexDirection: "column", gap: space.s2 },
  lastRun: { display: "flex", flexDirection: "column", gap: space.s3 },
  lastRunState: { display: "flex", alignItems: "center", gap: space.s2, minWidth: 0 },
  lastRunRunner: {
    display: "flex",
    flexGrow: 1,
    flexShrink: 1,
    flexWrap: "wrap",
    columnGap: space.s2,
    minWidth: 0,
  },
  chips: { display: "flex", flexWrap: "wrap", gap: space.px6, minWidth: 0 },
  relationGroup: { display: "flex", flexDirection: "column", gap: space.px6, minWidth: 0 },
  waitMark: { display: "inline-flex", flexShrink: 0, alignItems: "center", gap: space.s1 },
  parentLine: { display: "flex", flexDirection: "column", gap: space.px6, minWidth: 0 },
  runLine: { display: "flex", alignItems: "center", gap: space.s2, minWidth: 0 },
});
