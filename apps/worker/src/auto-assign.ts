import { withLogContext } from "@ganger/log";
import type { LogContext } from "@ganger/log";
import {
  checkAutoAssignment,
  labelJustAttached,
  routeToRepo,
  startLabelOf,
  swarmLabelIn,
  toAgentId,
} from "@ganger/core";
import type {
  AutoAssignmentRun,
  LabelId,
  RunKind,
  TicketRef,
  TrackerConnectionId,
  TrackerProjectId,
  TrackerTicket,
} from "@ganger/core";
import {
  assignRun,
  getAutoAssignLabel,
  getMapping,
  getSwarmLabel,
  getWorkspaceSwarmLimits,
  getWorkspaceTrackerProject,
  inTransaction,
  listRuns,
  listUnprocessedTrackerEvents,
  listWorkspaceTrackerProjects,
  listWorkspaces,
  markTrackerChanged,
  markTrackerEventProcessed,
} from "@ganger/db";
import type {
  AssignRunInput,
  StoredMapping,
  StoredRun,
  StoredTrackerEvent,
  WorkspaceId,
} from "@ganger/db";
import { noteTicketChanged } from "./blockers.js";
import type { TickContext } from "./context.js";

export const POLL_CORRECTION_INTERVAL_MS = 60_000;

export const POLL_CORRECTION_FIRST_LOOKBACK_MS = 24 * 60 * 60_000;

const POLL_CORRECTION_OVERLAP_MS = 60_000;

export const SWARM_LABEL_READ_INTERVAL_MS = 5 * 60_000;
export const SWARM_LABEL_RETRY_INTERVAL_MS = 30_000;

export interface AutoAssignState {
  nextPollAt: number;
  polledAt: Map<string, number>;
  changedUpTo: Map<string, number>;
  swarmLabels: Map<string, { nextReadAt: number; labelId: LabelId | null }>;
}

export function createAutoAssignState(): AutoAssignState {
  return { nextPollAt: 0, polledAt: new Map(), changedUpTo: new Map(), swarmLabels: new Map() };
}

export async function assignAutomatically(context: TickContext): Promise<void> {
  try {
    await readSwarmLabels(context);
    processTrackerEvents(context);
    await correctByPolling(context);
  } catch (error) {
    context.logger.warn("auto_assign.failed", { error });
  }
}

async function readSwarmLabels(context: TickContext): Promise<void> {
  const { db, autoAssign, logger } = context;
  if (context.adapters.teamRunnerKind() === null) return;
  const now = context.now().getTime();
  for (const project of listWorkspaceTrackerProjects(db)) {
    const { connection, projectId, workspaceId } = project;
    if (getSwarmLabel(db, workspaceId, connection) !== null) continue;
    if (getMapping(db, connection, projectId) === null) continue;
    const key = swarmLabelKey(connection, projectId);
    const known = autoAssign.swarmLabels.get(key);
    if (known !== undefined && now < known.nextReadAt) continue;
    let labelId = known?.labelId ?? null;
    let nextReadAt = now + SWARM_LABEL_READ_INTERVAL_MS;
    try {
      const tracker = trackerFor(context, connection);
      if (tracker !== null) labelId = swarmLabelIn(await tracker.listLabels(projectId));
    } catch (error) {
      nextReadAt = now + SWARM_LABEL_RETRY_INTERVAL_MS;
      logger.warn("auto_assign.swarm_label_read_failed", {
        trackerConnectionId: connection,
        error,
      });
    }
    autoAssign.swarmLabels.set(key, { nextReadAt, labelId });
  }
}

function swarmLabelKey(connection: TrackerConnectionId, project: TrackerProjectId): string {
  return `${connection}\n${project}`;
}

function processTrackerEvents(context: TickContext): void {
  const { db, now, logger } = context;
  const events = listUnprocessedTrackerEvents(db);
  const latestLabels = new Map<string, ReadonlyArray<LabelId>>();
  for (const event of events) {
    if (event.ticketKey === null) continue;
    noteTicketChanged(context.blockerRefresh, event.connection, event.ticketKey);
    const key = `${event.connection}\n${event.ticketKey}`;
    if (event.kind === "ticket.removed") latestLabels.set(key, []);
    else if (event.labelIds !== null) latestLabels.set(key, event.labelIds);
  }
  for (const event of events) {
    try {
      withLogContext(trackerEventLogContext(event), () =>
        inTransaction(db, () => {
          const latest =
            event.ticketKey === null
              ? undefined
              : latestLabels.get(`${event.connection}\n${event.ticketKey}`);
          assignForEvent(context, event, latest ?? null);
          markTrackerEventProcessed(db, event.connection, event.deliveryId, now());
        }),
      );
    } catch (error) {
      logger.warn("tracker_event.process_failed", { ...trackerEventLogContext(event), error });
    }
  }
}

function assignForEvent(
  context: TickContext,
  event: StoredTrackerEvent,
  latestLabelIds: ReadonlyArray<LabelId> | null,
): void {
  if (event.kind !== "ticket.created" && event.kind !== "ticket.updated") return;
  if (event.ticketKey === null || event.projectId === null || event.labelIds === null) return;
  const target = autoAssignTarget(context, event.connection, event.projectId);
  if (target === null) return;
  const labelIds = latestLabelIds ?? event.labelIds;
  const start = startLabelOf({ labelIds, ...target.labels });
  const attached = labelIds.find(
    (labelId) =>
      (labelId === target.labels.swarmLabelId || labelId === target.labels.autoAssignLabelId) &&
      labelJustAttached(event, labelId),
  );
  if (start === null || attached === undefined) return;

  const ticket: TicketRef = { connection: event.connection, key: event.ticketKey };
  const check = checkAutoAssignment({
    labelIds: event.labelIds,
    autoAssignLabelId: attached,
    labelAttachedAt: event.receivedAt,
    ticket,
    runs: listRuns(context.db, { ticket }).map(toAutoAssignmentRun),
  });
  if (!check.ok) return;
  assign(context, {
    ticket,
    trackerProject: event.projectId,
    target,
    kind: start.kind,
    labelIds,
    ticketTitle: null,
  });
}

async function correctByPolling(context: TickContext): Promise<void> {
  const { autoAssign, logger } = context;
  const startedAt = context.now().getTime();
  if (startedAt < autoAssign.nextPollAt) return;
  autoAssign.nextPollAt = startedAt + POLL_CORRECTION_INTERVAL_MS;

  for (const { connection, labelId } of labelsToPoll(context)) {
    const tracker = trackerFor(context, connection);
    if (tracker === null) continue;
    const key = `${connection}\n${labelId}`;
    const since =
      (autoAssign.polledAt.get(key) ?? startedAt - POLL_CORRECTION_FIRST_LOOKBACK_MS) -
      POLL_CORRECTION_OVERLAP_MS;
    let tickets: ReadonlyArray<TrackerTicket>;
    try {
      tickets = await tracker.listLabeledTickets({ labelId, updatedSince: new Date(since) });
    } catch (error) {
      logger.warn("auto_assign.list_labeled_failed", {
        trackerConnectionId: connection,
        labelId,
        error,
      });
      continue;
    }
    const changedUpTo = autoAssign.changedUpTo.get(key) ?? Number.NEGATIVE_INFINITY;
    const latest = Math.max(changedUpTo, ...tickets.map((ticket) => ticket.updatedAt.getTime()));
    if (latest > changedUpTo) {
      try {
        markTrackerChanged(context.db, connection);
        autoAssign.changedUpTo.set(key, latest);
      } catch (error) {
        logger.warn("auto_assign.tracker_reads_mark_failed", {
          trackerConnectionId: connection,
          error,
        });
      }
    }
    let complete = true;
    for (const ticket of tickets) {
      try {
        inTransaction(context.db, () =>
          assignForPolledTicket(context, connection, labelId, ticket),
        );
      } catch (error) {
        complete = false;
        logger.warn("auto_assign.labeled_ticket_failed", {
          trackerConnectionId: connection,
          ticketKey: ticket.key,
          error,
        });
      }
    }
    if (complete) autoAssign.polledAt.set(key, startedAt);
  }
}

function labelsToPoll(
  context: TickContext,
): Array<{ connection: TrackerConnectionId; labelId: LabelId }> {
  const { db, logger } = context;
  let connections: TrackerConnectionId[];
  try {
    connections = context.adapters.trackerConnectionIds(db);
  } catch (error) {
    logger.warn("auto_assign.connections_read_failed", { error });
    return [];
  }
  const workspaces = listWorkspaces(db);
  const projects = listWorkspaceTrackerProjects(db);
  const seen = new Set<string>();
  const result: Array<{ connection: TrackerConnectionId; labelId: LabelId }> = [];
  const add = (connection: TrackerConnectionId, labelId: LabelId | null): void => {
    if (labelId === null) return;
    const key = `${connection}\n${labelId}`;
    if (seen.has(key)) return;
    seen.add(key);
    result.push({ connection, labelId });
  };
  for (const connection of connections) {
    for (const workspace of workspaces) {
      add(connection, getAutoAssignLabel(db, workspace.id, connection));
    }
    for (const project of projects) {
      if (project.connection !== connection) continue;
      add(connection, swarmLabelOf(context, project.workspaceId, connection, project.projectId));
    }
  }
  return result;
}

function trackerFor(context: TickContext, connection: TrackerConnectionId) {
  try {
    return context.adapters.tracker(context.db, connection);
  } catch (error) {
    context.logger.warn("auto_assign.tracker_adapter_failed", {
      trackerConnectionId: connection,
      error,
    });
    return null;
  }
}

function assignForPolledTicket(
  context: TickContext,
  connection: TrackerConnectionId,
  labelId: LabelId,
  ticket: TrackerTicket,
): void {
  if (ticket.project === null) return;
  const target = autoAssignTarget(context, connection, ticket.project.id);
  if (target === null) return;
  const labelIds = ticket.labels.map((label) => label.id);
  const start = startLabelOf({ labelIds, ...target.labels });
  const { autoAssignLabelId, swarmLabelId } = target.labels;
  if (start === null || (labelId !== autoAssignLabelId && labelId !== swarmLabelId)) return;

  const ref: TicketRef = { connection, key: ticket.key };
  const runs = listRuns(context.db, { ticket: ref });
  if (runs.length > 0) return;
  const check = checkAutoAssignment({
    labelIds,
    autoAssignLabelId: start.labelId,
    labelAttachedAt: null,
    ticket: ref,
    runs: runs.map(toAutoAssignmentRun),
  });
  if (!check.ok) return;
  assign(context, {
    ticket: ref,
    trackerProject: ticket.project.id,
    target,
    kind: start.kind,
    labelIds,
    ticketTitle: ticket.title,
  });
}

interface AutoAssignTarget {
  workspaceId: WorkspaceId;
  labels: { autoAssignLabelId: LabelId | null; swarmLabelId: LabelId | null };
  mapping: StoredMapping;
}

function autoAssignTarget(
  context: TickContext,
  connection: TrackerConnectionId,
  trackerProject: TrackerProjectId,
): AutoAssignTarget | null {
  const { db } = context;
  const project = getWorkspaceTrackerProject(db, connection, trackerProject);
  if (project === null) return null;
  const { workspaceId } = project;
  const mapping = getMapping(db, connection, trackerProject);
  if (mapping === null) return null;
  return {
    workspaceId,
    labels: {
      autoAssignLabelId: getAutoAssignLabel(db, workspaceId, connection),
      swarmLabelId: swarmLabelOf(context, workspaceId, connection, trackerProject),
    },
    mapping,
  };
}

function swarmLabelOf(
  context: TickContext,
  workspaceId: WorkspaceId,
  connection: TrackerConnectionId,
  trackerProject: TrackerProjectId,
): LabelId | null {
  if (context.adapters.teamRunnerKind() === null) return null;
  const chosen = getSwarmLabel(context.db, workspaceId, connection);
  if (chosen !== null) return chosen;
  const named =
    context.autoAssign.swarmLabels.get(swarmLabelKey(connection, trackerProject))?.labelId ?? null;
  return named === null || hasOtherUse(context, workspaceId, connection, named) ? null : named;
}

function hasOtherUse(
  context: TickContext,
  workspaceId: WorkspaceId,
  connection: TrackerConnectionId,
  labelId: LabelId,
): boolean {
  const { db } = context;
  return (
    getAutoAssignLabel(db, workspaceId, connection) === labelId ||
    listWorkspaceTrackerProjects(db, workspaceId).some(
      (project) =>
        project.connection === connection &&
        getMapping(db, connection, project.projectId)?.repos.some(
          (repo) => repo.labelId === labelId,
        ) === true,
    )
  );
}

function assign(
  context: TickContext,
  input: {
    ticket: TicketRef;
    trackerProject: TrackerProjectId;
    target: AutoAssignTarget;
    kind: RunKind;
    labelIds: ReadonlyArray<LabelId>;
    ticketTitle: string | null;
  },
): void {
  const { ticket, trackerProject, ticketTitle, labelIds } = input;
  const { mapping, workspaceId } = input.target;
  const how = startedBy(context, input.kind, mapping, workspaceId);
  if (how === null) return;
  const result = assignRun(context.db, {
    ticket,
    ticketTitle,
    trackerProject,
    runnerProject: routeToRepo(mapping.repos, labelIds) ?? mapping.defaultRepo,
    ...how,
    now: context.now(),
  });
  if (!result.ok && result.reason !== "active-run") {
    context.logger.warn("auto_assign.ticket_failed", {
      ticketKey: ticket.key,
      reason: result.reason,
    });
  }
}

function startedBy(
  context: TickContext,
  kind: RunKind,
  mapping: StoredMapping,
  workspaceId: WorkspaceId,
): Pick<AssignRunInput, "agent" | "model" | "swarmLimits"> | null {
  switch (kind) {
    case "agent":
      return { agent: mapping.agent, model: mapping.model };
    case "swarm": {
      const teamRunner = context.adapters.teamRunnerKind();
      const swarmLimits = getWorkspaceSwarmLimits(context.db, workspaceId);
      if (teamRunner === null || swarmLimits === null) return null;
      return { agent: toAgentId(teamRunner), swarmLimits };
    }
  }
}

function toAutoAssignmentRun(run: StoredRun): AutoAssignmentRun {
  return {
    ticket: run.ticket,
    state: run.state,
    assignedAt: run.assignedAt,
    agentResult: run.state === "ended" ? run.agentResult : null,
    endedAt: run.state === "ended" ? run.endedAt : null,
  };
}

function trackerEventLogContext(event: StoredTrackerEvent): LogContext {
  return {
    trackerConnectionId: event.connection,
    deliveryId: event.deliveryId,
    ticketKey: event.ticketKey,
  };
}
