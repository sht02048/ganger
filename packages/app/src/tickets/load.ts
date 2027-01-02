import {
  AdapterError,
  blockedProjectsOf,
  checkAssignment,
  isBlockerFinished,
  remainingCapacity,
  summarizeRunOutcome,
  toTicketKey,
  toTrackerConnectionId,
  usageLimitsAt,
} from "@ganger/core";
import type {
  AdapterRegistry,
  RunId,
  RunnerId,
  SummaryOutcome,
  Tracker,
  TrackerConnectionId,
  TrackerListedTicket,
} from "@ganger/core";
import {
  getAutoAssignLabel,
  getMapping,
  getTrackerConnection,
  listRunPlacements,
  listRunners,
  listRunsWithRecords,
  listWorkspaceTrackerProjects,
  listWorkspaces,
  toWorkspaceId,
} from "@ganger/db";
import type {
  Database,
  SecretBox,
  StoredTrackerConnection,
  StoredWorkspaceTrackerProject,
} from "@ganger/db";
import { z } from "zod";
import { todoClearedOf } from "../todo-cleared.js";
import { isWebUrl } from "../format/url.js";
import { pendingInput } from "../home/load.js";
import { awaitsOperator } from "../home/model.js";
import type { BlockerReason } from "../runs/model.js";
import { loadQueueReasons } from "../runs/queue-reasons.js";
import type { QueuedReasonCode } from "../runs/queue-reasons.js";
import { remoteErrorOf } from "../settings/load.js";
import type { Remote } from "../settings/model.js";
import { resolveWorkspace } from "../shell/model.js";
import type { WorkspaceChoice } from "../shell/model.js";
import type {
  ProjectTickets,
  TrackerRead,
  TrackerReadOptions,
  TrackerReads,
} from "../tracker-reads.js";
import { progressOf } from "./groups.js";
import { NO_TRACKER_TICKETS, mergeTicketsPage, ticketId } from "./merge.js";
import type {
  FinishedTicketsCursor,
  FinishedTicketsData,
  TicketBlockersResult,
  TicketMappingFacts,
  TicketProgress,
  TicketProjectFacts,
  TicketRun,
  TicketRunFacts,
  TicketRunPullRequest,
  TicketRunsData,
  TicketsPage,
  TrackerLabel,
  TrackerLoadError,
  TrackerProjectLabels,
  TrackerTicketByKey,
  TrackerTicketView,
  TrackerTicketsData,
  TrackerTruncation,
  WaitingTicket,
} from "./model.js";

export interface TicketsContext {
  db: Database;
  secretBox: SecretBox;
  registry: AdapterRegistry;
  trackerReads?: TrackerReads;
}

export const PAGE_SIZE = 250;
export const MAX_PAGES = 4;

export async function loadTicketsPage(
  context: TicketsContext,
  ws: string | undefined,
  now: Date,
): Promise<TicketsPage> {
  const runs = loadTicketRuns(context.db, ws, now);
  const tracker = await loadTrackerTickets(context, ws);
  return mergeTicketsPage(runs, tracker);
}

export async function loadTicketsWithRuns(
  context: TicketsContext,
  ws: string | undefined,
  now: Date,
): Promise<{ page: TicketsPage; runsByTicket: ReadonlyMap<string, TicketRun[]> }> {
  const runsByTicket = loadAllTicketRunHistories(context.db, ws, now);
  const page = await loadTicketsPage(context, ws, now);
  return { page, runsByTicket };
}

export async function loadTicketByKey(
  context: TicketsContext,
  ws: string | undefined,
  key: string,
  now: Date,
): Promise<TicketsPage> {
  const runs = loadTicketRuns(context.db, ws, now);
  const { tickets, errors } = await loadTrackerTicketByKey(context, ws, key);
  return mergeTicketsPage(runs, { ...NO_TRACKER_TICKETS, tickets, errors });
}

export async function loadTrackerTicketByKey(
  context: TicketsContext,
  ws: string | undefined,
  key: string,
): Promise<TrackerTicketByKey> {
  const { db } = context;
  const workspace = workspaceOf(db, ws);
  const projects =
    workspace.kind === "one"
      ? listWorkspaceTrackerProjects(db, toWorkspaceId(workspace.workspace.id))
      : [];
  const errors: TrackerLoadError[] = [];
  const found = await Promise.all(
    [...Map.groupBy(projects, (project) => project.connection)].map(
      async ([connection, connected]) => {
        const fail = (reason: TrackerLoadError["reason"]) => {
          errors.push(...connected.map(({ name }) => ({ trackerProject: name, reason })));
          return [];
        };
        const stored = getTrackerConnection(db, context.secretBox, connection);
        if (stored === null) return fail("unknown-connection");
        try {
          const ticket = await createTracker(context, stored).getTicket(toTicketKey(key));
          const project = connected.find(({ projectId }) => projectId === ticket?.project?.id);
          return ticket === null || project === undefined
            ? []
            : [trackerTicketView(project, ticket)];
        } catch (error) {
          return fail(loadErrorReason(error));
        }
      },
    ),
  );
  return { tickets: found.flat(), errors };
}

export async function loadFinishedTickets(
  context: TicketsContext,
  input: { ws: string | undefined; cursors: ReadonlyArray<FinishedTicketsCursor> | null },
): Promise<FinishedTicketsData> {
  const { db } = context;
  const workspace = workspaceOf(db, input.ws);
  const projects =
    workspace.kind === "one"
      ? listWorkspaceTrackerProjects(db, toWorkspaceId(workspace.workspace.id))
      : [];
  const errors: TrackerLoadError[] = [];
  const next: FinishedTicketsCursor[] = [];
  const read = await Promise.all(
    projects.map(async (project) => {
      const { connection, projectId } = project;
      const cursor =
        input.cursors === null
          ? { connection, projectId, after: null }
          : input.cursors.find((c) => c.connection === connection && c.projectId === projectId);
      if (cursor === undefined) return [];
      const fail = (reason: TrackerLoadError["reason"]) => {
        errors.push({ trackerProject: project.name, reason });
        next.push(cursor);
        return [];
      };
      const stored = getTrackerConnection(db, context.secretBox, connection);
      if (stored === null) return fail("unknown-connection");
      try {
        const page = await createTracker(context, stored).listProjectTickets(
          projectId,
          "finished-before",
          { first: PAGE_SIZE, ...(cursor.after === null ? {} : { after: cursor.after }) },
        );
        if (page.nextCursor !== null) next.push({ connection, projectId, after: page.nextCursor });
        return page.items.map((ticket) => ({ project, ticket }));
      } catch (error) {
        return fail(loadErrorReason(error));
      }
    }),
  );
  return { ...ticketViews(read.flat()), errors, next };
}

function workspaceOf(db: Database, ws: string | undefined): WorkspaceChoice {
  return resolveWorkspace(
    listWorkspaces(db).map((w) => ({ id: w.id, name: w.name })),
    ws,
  );
}

export function loadTicketRuns(db: Database, ws: string | undefined, now: Date): TicketRunsData {
  const workspace = workspaceOf(db, ws);
  const storedRunners = listRunners(db);
  const placements = listRunPlacements(db);
  const runners = storedRunners.map((runner) => ({
    id: runner.id,
    name: runner.name,
    online: runner.online,
    assignmentBlocked: runner.assignmentBlocked,
    projects: runner.projects.map((p) => p.id),
    blockedProjects: runner.online ? blockedProjectsOf(runner.prerequisites ?? []) : [],
    usageLimits: usageLimitsAt(runner.providerUsage, now).map((limit) => ({
      provider: limit.provider,
      resetsInMs: limit.until.getTime() - now.getTime(),
    })),
    free: remainingCapacity(runner, placements),
  }));
  const agents = mappingAgents(db);
  const base = { workspace, runners, agents };
  if (workspace.kind !== "one")
    return { ...base, projects: [], repoNames: {}, runsByTicket: {}, waitingByBlocker: {} };

  const workspaceId = toWorkspaceId(workspace.workspace.id);
  const runnerNames = runnerNamesOf(storedRunners);
  const repoNames = Object.fromEntries(
    storedRunners.flatMap((runner) => runner.projects.map((p) => [p.id, p.displayName] as const)),
  );
  const projects = listWorkspaceTrackerProjects(db, workspaceId).map(
    (project): TicketProjectFacts => ({
      connection: project.connection,
      projectId: project.projectId,
      name: project.name,
      mapping: mappingFacts(db, project),
      autoAssignLabel: getAutoAssignLabel(db, workspaceId, project.connection),
    }),
  );
  const queueReasons = loadQueueReasons(db, now);
  const runsByTicket: Record<string, TicketRunFacts> = {};
  const waitingByBlocker: Record<string, WaitingTicket[]> = {};
  for (const [id, runs] of groupRuns(listRunsWithRecords(db, { workspaceId }))) {
    const facts = runFacts(db, runs, runnerNames, queueReasons, now);
    runsByTicket[id] = facts;
    const ticket = runs[0]?.run;
    if (ticket === undefined || facts.blockerWait === null) continue;
    for (const blocker of facts.blockerWait.blockers) {
      if (isBlockerFinished(blocker.stateCategory)) continue;
      const blockerId = ticketId(ticket.ticket.connection, blocker.key);
      (waitingByBlocker[blockerId] ??= []).push({
        key: ticket.ticket.key,
        title: runs.at(-1)?.run.ticketTitle ?? null,
      });
    }
  }
  return { ...base, projects, repoNames, runsByTicket, waitingByBlocker };
}

export function loadTicketRunHistory(
  db: Database,
  input: { ws: string | undefined; connection: string; key: string },
  now: Date,
): TicketRun[] {
  const workspace = workspaceOf(db, input.ws);
  if (workspace.kind !== "one") return [];
  const runnerNames = runnerNamesOf(listRunners(db));
  return listRunsWithRecords(db, {
    workspaceId: toWorkspaceId(workspace.workspace.id),
    ticket: { connection: toTrackerConnectionId(input.connection), key: toTicketKey(input.key) },
    order: "newest",
  }).map((run) => toTicketRun(db, run, runnerNames, now));
}

function loadAllTicketRunHistories(
  db: Database,
  ws: string | undefined,
  now: Date,
): Map<string, TicketRun[]> {
  const workspace = workspaceOf(db, ws);
  if (workspace.kind !== "one") return new Map();
  const runnerNames = runnerNamesOf(listRunners(db));
  const runs = listRunsWithRecords(db, {
    workspaceId: toWorkspaceId(workspace.workspace.id),
    order: "newest",
  });
  return new Map(
    [...groupRuns(runs)].map(([id, entries]) => [
      id,
      entries.map((run) => toTicketRun(db, run, runnerNames, now)),
    ]),
  );
}

function runnerNamesOf(
  runners: ReadonlyArray<{ id: RunnerId; name: string }>,
): Map<RunnerId, string> {
  return new Map(runners.map((runner) => [runner.id, runner.name]));
}

function blockerWaitOf(code: QueuedReasonCode | undefined): BlockerReason | null {
  return code?.kind === "blockers-waiting" || code?.kind === "blockers-stuck" ? code : null;
}

export async function loadTicketBlockers(
  context: TicketsContext,
  input: { ws: string | undefined; connection: string; key: string },
): Promise<TicketBlockersResult> {
  const { db } = context;
  const workspace = workspaceOf(db, input.ws);
  if (workspace.kind !== "one") return { ok: false, reason: "failed" };
  const project = listWorkspaceTrackerProjects(db, toWorkspaceId(workspace.workspace.id)).find(
    (candidate) => candidate.connection === input.connection,
  );
  if (project === undefined) return { ok: false, reason: "unknown-connection" };
  const stored = getTrackerConnection(db, context.secretBox, project.connection);
  if (stored === null) return { ok: false, reason: "unknown-connection" };
  const tracker = createTracker(context, stored);
  try {
    if (tracker.getTicketRelations === undefined) return { ok: true, blockers: [] };
    const relations = await tracker.getTicketRelations(toTicketKey(input.key));
    if (relations === null) return { ok: false, reason: "not-found" };
    return {
      ok: true,
      blockers: relations.blockers.map((blocker) => ({
        key: blocker.key,
        title: blocker.title,
        stateName: blocker.state.name,
        stateCategory: blocker.state.category,
      })),
    };
  } catch (error) {
    return { ok: false, reason: loadErrorReason(error) };
  }
}

function mappingFacts(
  db: Database,
  project: StoredWorkspaceTrackerProject,
): TicketMappingFacts | null {
  const mapping = getMapping(db, project.connection, project.projectId);
  if (mapping === null) return null;
  return {
    agent: mapping.agent,
    defaultRepo: mapping.defaultRepo,
    repos: mapping.repos.map((repo) => ({
      project: repo.project,
      isDefault: repo.isDefault,
      labelId: repo.labelId,
    })),
  };
}

function runFacts(
  db: Database,
  runs: ReadonlyArray<RunWithRecords>,
  runnerNames: ReadonlyMap<RunnerId, string>,
  queueReasons: ReadonlyMap<RunId, QueuedReasonCode>,
  now: Date,
): TicketRunFacts {
  const stored = runs.map(({ run }) => run);
  const first = stored[0];
  const check =
    first === undefined ? { ok: true } : checkAssignment({ ticket: first.ticket, runs: stored });
  const active = stored.findLast((run) => run.state !== "ended");
  const lastEntry = runs.at(-1);
  const last = lastEntry?.run;
  return {
    blockerWait: active?.state === "queued" ? blockerWaitOf(queueReasons.get(active.id)) : null,
    lastRun: lastEntry === undefined ? null : toTicketRun(db, lastEntry, runnerNames, now),
    runCount: runs.length,
    activeRunId: check.ok ? null : (active?.id ?? ""),
    retryRepo:
      last !== undefined &&
      last.state === "ended" &&
      retriesLastRepo(summarizeRunOutcome(last).outcome)
        ? last.runnerProject
        : null,
  };
}

export async function loadTrackerTickets(
  context: TicketsContext,
  ws: string | undefined,
  options: TrackerReadOptions = {},
): Promise<TrackerTicketsData> {
  const { db } = context;
  const workspace = workspaceOf(db, ws);
  if (workspace.kind !== "one")
    return {
      workspace,
      tickets: [],
      childProgress: {},
      labels: [],
      errors: [],
      truncated: [],
      readAt: null,
      refreshing: false,
    };

  const projects = listWorkspaceTrackerProjects(db, toWorkspaceId(workspace.workspace.id));
  const trackers = new Map<TrackerConnectionId, Tracker | null>();
  const trackerOf = (connection: TrackerConnectionId): Tracker | null => {
    let tracker = trackers.get(connection);
    if (tracker === undefined) {
      const stored = getTrackerConnection(db, context.secretBox, connection);
      tracker = stored === null ? null : createTracker(context, stored);
      trackers.set(connection, tracker);
    }
    return tracker;
  };

  const errors: TrackerLoadError[] = [];
  const truncated: TrackerTruncation[] = [];
  const labels: TrackerProjectLabels[] = [];
  const readTimes: Date[] = [];
  let refreshing = false;
  const results = await Promise.all(
    projects.map(async (project) => {
      try {
        const tracker = trackerOf(project.connection);
        if (tracker === null) {
          errors.push({ trackerProject: project.name, reason: "unknown-connection" });
          return [];
        }
        const [ticketsRead, labelsRead] = await Promise.all([
          readTickets(context, tracker, project, options),
          readLabels(context, tracker, project, options),
        ]);
        const { tickets, more } = ticketsRead.value;
        readTimes.push(ticketsRead.readAt);
        refreshing ||= ticketsRead.refreshing || labelsRead.refreshing;
        if (ticketsRead.failure !== null)
          errors.push({
            trackerProject: project.name,
            reason: loadErrorReason(ticketsRead.failure.error),
          });
        if (more) truncated.push({ trackerProject: project.name, limit: tickets.length });
        labels.push({
          connection: project.connection,
          projectId: project.projectId,
          labels: labelsRead.labels,
          past: labelsRead.past,
        });
        return tickets.map((ticket) => ({ project, ticket }));
      } catch (error) {
        errors.push({ trackerProject: project.name, reason: loadErrorReason(error) });
        return [];
      }
    }),
  );

  errors.sort((a, b) => a.trackerProject.localeCompare(b.trackerProject));
  truncated.sort((a, b) => a.trackerProject.localeCompare(b.trackerProject));
  labels.sort(
    (a, b) => a.connection.localeCompare(b.connection) || a.projectId.localeCompare(b.projectId),
  );
  return {
    workspace,
    ...ticketViews(results.flat()),
    labels,
    errors,
    truncated,
    readAt: oldestOf(readTimes)?.toISOString() ?? null,
    refreshing,
  };
}

interface ReadTicket {
  project: StoredWorkspaceTrackerProject;
  ticket: TrackerListedTicket;
}

function ticketViews(
  read: ReadonlyArray<ReadTicket>,
): Pick<TrackerTicketsData, "tickets" | "childProgress"> {
  const childProgress: Record<string, TicketProgress> = {};
  for (const { project, ticket } of read) {
    const parent = ticket.ancestors?.[0];
    if (parent?.childCategories === undefined) continue;
    childProgress[ticketId(project.connection, parent.key)] ??= progressOf(parent.childCategories);
  }
  const tickets = read
    .toSorted((a, b) => b.ticket.updatedAt.getTime() - a.ticket.updatedAt.getTime())
    .map(({ project, ticket }) => trackerTicketView(project, ticket));
  return { tickets, childProgress };
}

function trackerTicketView(
  project: StoredWorkspaceTrackerProject,
  ticket: TrackerListedTicket,
): TrackerTicketView {
  return {
    connection: project.connection,
    projectId: project.projectId,
    projectName: project.name,
    key: ticket.key,
    title: ticket.title,
    url: isWebUrl(ticket.url) ? ticket.url : null,
    state: { name: ticket.state.name, category: ticket.state.category },
    priority: ticket.priority ?? "none",
    labels: ticket.labels.map((label) => ({ id: label.id, name: label.name })),
    ancestors: (ticket.ancestors ?? []).map((ancestor) => ({
      key: ancestor.key,
      title: ancestor.title,
      url: isWebUrl(ancestor.url) ? ancestor.url : null,
      state: ancestor.state,
    })),
    hasChildren: ticket.hasChildren ?? false,
  };
}

function oldestOf(times: ReadonlyArray<Date>): Date | undefined {
  return times.toSorted((a, b) => a.getTime() - b.getTime())[0];
}

function readTickets(
  context: TicketsContext,
  tracker: Tracker,
  project: StoredWorkspaceTrackerProject,
  options: TrackerReadOptions,
): Promise<TrackerRead<ProjectTickets>> {
  const fetch = () => fetchProjectTickets(tracker, project);
  return context.trackerReads === undefined
    ? readUncached(fetch)
    : context.trackerReads.projectTickets(context.db, project, fetch, options);
}

async function readLabels(
  context: TicketsContext,
  tracker: Tracker,
  project: StoredWorkspaceTrackerProject,
  options: TrackerReadOptions,
): Promise<{ labels: Remote<TrackerLabel>; refreshing: boolean; past: boolean }> {
  const fetch = () => tracker.listLabels(project.projectId);
  try {
    const { value, refreshing, failure } =
      context.trackerReads === undefined
        ? await readUncached(fetch)
        : await context.trackerReads.projectLabels(context.db, project, fetch, options);
    return {
      labels: {
        ok: true,
        items: value
          .map((label) => ({ id: label.id, name: label.name }))
          .toSorted((a, b) => a.name.localeCompare(b.name)),
      },
      refreshing,
      past: refreshing || failure !== null,
    };
  } catch (error) {
    return { labels: { ok: false, error: remoteErrorOf(error) }, refreshing: false, past: false };
  }
}

async function readUncached<T>(fetch: () => Promise<T>): Promise<TrackerRead<T>> {
  const readAt = new Date();
  return { value: await fetch(), readAt, refreshing: false, failure: null };
}

function createTracker(context: TicketsContext, stored: StoredTrackerConnection): Tracker {
  return context.registry.createTracker(stored.kind, {
    config: stored.config,
    secrets: stored.secrets,
  });
}

export { ticketId };

async function fetchProjectTickets(
  tracker: Tracker,
  project: StoredWorkspaceTrackerProject,
): Promise<ProjectTickets> {
  const tickets: TrackerListedTicket[] = [];
  let after: string | null = null;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const result = await tracker.listProjectTickets(project.projectId, "open-or-recent", {
      first: PAGE_SIZE,
      ...(after === null ? {} : { after }),
    });
    tickets.push(...result.items);
    after = result.nextCursor;
    if (after === null) break;
  }
  return { tickets, more: after !== null };
}

const adapterErrorSchema = z.object({ kind: z.string() });

function loadErrorReason(error: unknown): TrackerLoadError["reason"] {
  if (!(error instanceof AdapterError)) return "failed";
  const detail: unknown = error.detail;
  const parsed = adapterErrorSchema.safeParse(detail);
  if (!parsed.success) return "failed";
  const { kind } = parsed.data;
  switch (kind) {
    case "unauthorized":
    case "rate-limited":
    case "not-found":
    case "network":
      return kind;
    default:
      return "failed";
  }
}

type RunWithRecords = ReturnType<typeof listRunsWithRecords>[number];

function groupRuns(runs: ReadonlyArray<RunWithRecords>): Map<string, RunWithRecords[]> {
  const byTicket = new Map<string, RunWithRecords[]>();
  for (const entry of runs) {
    const id = ticketId(entry.run.ticket.connection, entry.run.ticket.key);
    const list = byTicket.get(id);
    if (list === undefined) byTicket.set(id, [entry]);
    else list.push(entry);
  }
  return byTicket;
}

function toTicketRun(
  db: Database,
  { run, records }: RunWithRecords,
  runnerNames: ReadonlyMap<RunnerId, string>,
  now: Date,
): TicketRun {
  const runnerName = run.runnerId === null ? null : (runnerNames.get(run.runnerId) ?? null);
  if (run.state !== "ended") {
    const input = run.state === "waiting-for-input" ? pendingInput(db, run.id) : null;
    return {
      id: run.id,
      runnerName,
      state: run.state,
      elapsedMs: msSince(run.state === "queued" ? run.assignedAt : run.startedAt, now),
      waitingOn: input?.kind ?? null,
      awaitsOperator: run.state === "waiting-for-input" && awaitsOperator(input),
    };
  }
  return {
    id: run.id,
    runnerName,
    state: run.state,
    endedAt: run.endedAt.toISOString(),
    endedAgoMs: msSince(run.endedAt, now),
    agentResult: run.agentResult,
    prState: run.prState,
    laterPrState: records.laterPrState?.state ?? null,
    pullRequest: ticketRunPullRequest(records.pullRequest),
    summary: summarizeRunOutcome(run).outcome,
    todoCleared: todoClearedOf(run, records),
  };
}

function ticketRunPullRequest(
  pr: { displayId: string; url: string } | null | undefined,
): TicketRunPullRequest | null {
  if (pr === null || pr === undefined || pr.displayId === "") return null;
  return { displayId: pr.displayId, url: isWebUrl(pr.url) ? pr.url : null };
}

function msSince(at: Date, now: Date): number {
  return Math.max(0, now.getTime() - at.getTime());
}

function retriesLastRepo(outcome: SummaryOutcome): boolean {
  switch (outcome) {
    case "failed":
    case "canceled":
      return true;
    case "succeeded":
    case "needs-check":
      return false;
  }
}

function mappingAgents(db: Database): string[] {
  const agents = new Set<string>();
  for (const project of listWorkspaceTrackerProjects(db)) {
    const mapping = getMapping(db, project.connection, project.projectId);
    if (mapping !== null) agents.add(mapping.agent);
  }
  return [...agents].toSorted();
}
