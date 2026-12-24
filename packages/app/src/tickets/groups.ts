import type { TrackerStateCategory } from "@ganger/core";
import { ticketId } from "./merge.js";
import { isTodo, lastRun, matchesFilter, matchesSearch } from "./model.js";
import type { TicketFilter, TicketIssueRef, TicketProgress, TicketView } from "./model.js";

export const TICKET_VIEWS = ["grouped", "flat"] as const;
export type TicketListView = (typeof TICKET_VIEWS)[number];

export type TicketStage = "attention" | "assignable" | "in-progress" | "finished";

const STAGE_ORDER: ReadonlyArray<TicketStage> = [
  "attention",
  "assignable",
  "in-progress",
  "finished",
];

export interface TicketGroup {
  id: string;
  connection: string;
  root: TicketIssueRef;
  rootTicket: TicketView | null;
  children: ReadonlyArray<TicketView>;
  progress: TicketProgress;
  stage: TicketStage;
  expandedByDefault: boolean;
}

export interface TicketGrouping {
  groups: ReadonlyArray<TicketGroup>;
  loose: ReadonlyArray<TicketView>;
  childProgress: ChildProgress;
}

export type ChildProgress = Readonly<Record<string, TicketProgress>>;

export interface VisibleTicketGroup {
  group: TicketGroup;
  children: ReadonlyArray<TicketView>;
}

export interface VisibleTicketGrouping {
  groups: ReadonlyArray<VisibleTicketGroup>;
  loose: ReadonlyArray<TicketView>;
}

function isFinishedInTracker(ticket: TicketView): boolean {
  const { category } = ticket.trackerState;
  return category === "completed" || category === "canceled";
}

export function ticketStage(ticket: TicketView): TicketStage {
  const run = lastRun(ticket);
  if (run !== undefined && run.state !== "ended") return isTodo(run) ? "attention" : "in-progress";
  if (isFinishedInTracker(ticket)) return "finished";
  if (ticket.isParentIssue) return "in-progress";
  if (run !== undefined && isTodo(run)) return "attention";
  if (ticket.assignability.kind === "ready" && matchesFilter(ticket, "assignable"))
    return "assignable";
  return "in-progress";
}

function stageRank(stage: TicketStage): number {
  return STAGE_ORDER.indexOf(stage);
}

function byStage<T>(items: ReadonlyArray<T>, stageOf: (item: T) => TicketStage): T[] {
  return items.toSorted((a, b) => stageRank(stageOf(a)) - stageRank(stageOf(b)));
}

export function progressOf(categories: ReadonlyArray<TrackerStateCategory>): TicketProgress {
  const progress: TicketProgress = { done: 0, inProgress: 0, remaining: 0, total: 0 };
  for (const category of categories) {
    if (category === "canceled") continue;
    progress.total += 1;
    if (category === "completed") progress.done += 1;
    else if (category === "started") progress.inProgress += 1;
    else progress.remaining += 1;
  }
  return progress;
}

function groupProgress(draft: GroupDraft, childProgress: ChildProgress): TicketProgress {
  const byParent = new Map<string, TicketView[]>();
  for (const child of draft.children) {
    const [parent] = child.ancestors;
    const parentId = parent === undefined ? draft.id : ticketId(child.connection, parent.key);
    const siblings = byParent.get(parentId);
    if (siblings === undefined) byParent.set(parentId, [child]);
    else siblings.push(child);
  }
  const sum: TicketProgress = { done: 0, inProgress: 0, remaining: 0, total: 0 };
  for (const [parentId, children] of byParent) {
    const loaded = progressOf(children.map((child) => child.trackerState.category));
    const read = childProgress[parentId];
    const progress = read !== undefined && read.total >= loaded.total ? read : loaded;
    sum.done += progress.done;
    sum.inProgress += progress.inProgress;
    sum.remaining += progress.remaining;
    sum.total += progress.total;
  }
  return sum;
}

interface IssueLink {
  id: string;
  ref: TicketIssueRef;
}

function parentLinks(tickets: ReadonlyArray<TicketView>): Map<string, IssueLink> {
  const links = new Map<string, IssueLink>();
  for (const ticket of tickets) {
    let childId = ticket.id;
    for (const ancestor of ticket.ancestors) {
      const id = ticketId(ticket.connection, ancestor.key);
      links.set(childId, { id, ref: ancestor });
      childId = id;
    }
  }
  return links;
}

function topIssueOf(ticket: TicketView, links: ReadonlyMap<string, IssueLink>): IssueLink | null {
  const seen = new Set([ticket.id]);
  let top = links.get(ticket.id) ?? null;
  while (top !== null) {
    if (seen.has(top.id)) return null;
    seen.add(top.id);
    const above = links.get(top.id);
    if (above === undefined) return top;
    top = above;
  }
  return null;
}

function refOf(ticket: TicketView): TicketIssueRef {
  return { key: ticket.key, title: ticket.title, url: ticket.url, state: ticket.trackerState };
}

interface GroupDraft {
  id: string;
  connection: string;
  root: TicketIssueRef;
  rootTicket: TicketView | null;
  children: TicketView[];
}

function rootNeedsPerson(root: TicketView | null): boolean {
  const run = root === null ? undefined : lastRun(root);
  return run !== undefined && run.state !== "ended" && isTodo(run);
}

function finishGroup(draft: GroupDraft, childProgress: ChildProgress): TicketGroup {
  const children = byStage(draft.children, ticketStage);
  const stage = children.reduce<TicketStage>((best, child) => {
    const next = ticketStage(child);
    return stageRank(next) < stageRank(best) ? next : best;
  }, "finished");
  return {
    ...draft,
    children,
    progress: groupProgress(draft, childProgress),
    stage: rootNeedsPerson(draft.rootTicket) ? "attention" : stage,
    expandedByDefault: stage !== "finished",
  };
}

export function issueGroupsById(
  tickets: ReadonlyArray<TicketView>,
  grouping: TicketGrouping,
): ReadonlyMap<string, TicketGroup> {
  const loaded = new Map(tickets.map((ticket) => [ticket.id, ticket]));
  const drafts = new Map<string, GroupDraft>();
  const links = parentLinks(tickets);
  for (const ticket of tickets) {
    const seen = new Set([ticket.id]);
    for (let link = links.get(ticket.id); link !== undefined; link = links.get(link.id)) {
      if (seen.has(link.id)) break;
      seen.add(link.id);
      const rootTicket = loaded.get(link.id);
      if (rootTicket === undefined) continue;
      const draft = drafts.get(link.id) ?? {
        id: link.id,
        connection: ticket.connection,
        root: refOf(rootTicket),
        rootTicket,
        children: [],
      };
      draft.children.push(ticket);
      drafts.set(link.id, draft);
    }
  }
  const byId = new Map(
    [...drafts.values()].map((draft) => [draft.id, finishGroup(draft, grouping.childProgress)]),
  );
  for (const group of grouping.groups) byId.set(group.id, group);
  return byId;
}

export function groupTickets(
  tickets: ReadonlyArray<TicketView>,
  childProgress: ChildProgress = {},
): TicketGrouping {
  const loaded = new Map(tickets.map((ticket) => [ticket.id, ticket]));
  const links = parentLinks(tickets);
  const tops = new Map(tickets.map((ticket) => [ticket.id, topIssueOf(ticket, links)]));
  const parentIds = new Set(
    tickets.flatMap((ticket) => {
      const top = tops.get(ticket.id);
      return top === null || top === undefined || top.id === ticket.id ? [] : [top.id];
    }),
  );
  const drafts = new Map<string, GroupDraft>();
  const loose: TicketView[] = [];
  for (const ticket of tickets) {
    const topId = tops.get(ticket.id)?.id ?? ticket.id;
    if (!parentIds.has(topId)) {
      loose.push(ticket);
      continue;
    }
    let draft = drafts.get(topId);
    if (draft === undefined) {
      const rootTicket = loaded.get(topId) ?? null;
      const fallback = tops.get(ticket.id)?.ref;
      draft = {
        id: topId,
        connection: ticket.connection,
        root: rootTicket === null ? (fallback ?? refOf(ticket)) : refOf(rootTicket),
        rootTicket,
        children: [],
      };
      drafts.set(topId, draft);
    }
    if (topId !== ticket.id) draft.children.push(ticket);
  }
  const groups = [...drafts.values()].map((draft) => finishGroup(draft, childProgress));
  return {
    groups: byStage(groups, (group) => group.stage),
    loose: byStage(loose, ticketStage),
    childProgress,
  };
}

function matchesFilterInGroup(child: TicketView, filter: TicketFilter): boolean {
  if (filter !== "all" && child.isParentIssue) return false;
  return matchesFilter(child, filter);
}

export function groupedFilterCount(
  grouping: TicketGrouping,
  filter: TicketFilter,
  query = "",
): number {
  const visible = visibleGrouping(grouping, filter, query);
  return visible.groups.reduce(
    (count, { group, children }) =>
      count +
      children.length +
      (group.rootTicket !== null && matchesFilterInGroup(group.rootTicket, filter) ? 1 : 0),
    visible.loose.length,
  );
}

export function visibleGrouping(
  grouping: TicketGrouping,
  filter: TicketFilter,
  query: string,
): VisibleTicketGrouping {
  const groups: VisibleTicketGroup[] = [];
  for (const group of grouping.groups) {
    const rootMatches = matchesSearch(group.root, query);
    const children = group.children.filter(
      (child) =>
        matchesFilterInGroup(child, filter) && (rootMatches || matchesSearch(child, query)),
    );
    if (children.length > 0) groups.push({ group, children });
  }
  return {
    groups,
    loose: grouping.loose.filter(
      (ticket) => matchesFilter(ticket, filter) && matchesSearch(ticket, query),
    ),
  };
}
