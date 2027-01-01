import { withLogContext } from "@ganger/log";
import {
  TEAM_READ_INTERVAL_MS,
  decideConnection,
  decideTeamProgress,
  decideTimeout,
  isTeamTicketDone,
  teamStatusSummary,
} from "@ganger/core";
import type { AgentResult, SwarmRun, TeamRunner, TeamStatus } from "@ganger/core";
import {
  DEFAULT_MAX_RUN_MS,
  changeRunState,
  getRunWithRecords,
  hasPendingCancelRequest,
  inTransaction,
  listRunners,
  listRuns,
  listWorkspaces,
  markCancelRequestProcessed,
  recordTeamStatus,
  recordTeamStopSent,
  updateRunRecords,
} from "@ganger/db";
import type { RunRecords, StoredRunner } from "@ganger/db";
import {
  isUnreachable,
  reportFailure,
  runLogContext,
  runnerErrorDetail,
  tryWrite,
} from "./context.js";
import type { ActiveRun, TeamStopJob, TickContext } from "./context.js";
import { addTeamPullRequests, readTeamPullRequests } from "./team-pull-requests.js";

type TeamRun = ActiveRun & { swarm: SwarmRun };
type StopProgress = "not-requested" | "sending" | "settled";

export async function watchTeamRuns(context: TickContext): Promise<void> {
  const { db, logger } = context;
  const runners = new Map(listRunners(db).map((runner) => [runner.id, runner]));
  const maxRunMs = new Map(listWorkspaces(db).map((ws) => [ws.id, ws.maxRunMs]));
  const runs = listRuns(db, { states: ["running", "disconnected"] }).filter(
    (run): run is TeamRun => run.state !== "queued" && run.state !== "ended" && run.swarm !== null,
  );
  for (const run of runs) {
    try {
      await withLogContext(runLogContext(run), () =>
        watchTeamRun(
          context,
          run,
          runners.get(run.runnerId),
          maxRunMs.get(run.workspaceId) ?? DEFAULT_MAX_RUN_MS,
        ),
      );
    } catch (error) {
      logger.warn("run.watch_failed", { ...runLogContext(run), error });
    }
  }
}

async function watchTeamRun(
  context: TickContext,
  run: TeamRun,
  storedRunner: StoredRunner | undefined,
  maxUnreachableMs: number,
): Promise<void> {
  const { db } = context;
  const records = getRunWithRecords(db, run.id)?.records;
  if (records === undefined) return;
  const cancelRequested = hasPendingCancelRequest(db, run.id);
  if (storedRunner === undefined) {
    context.logger.warn("run.runner_missing", { runId: run.id, runnerId: run.runnerId });
    await whileTeamUnreachable(context, run, records, { cancelRequested, maxUnreachableMs });
    return;
  }
  const teamRunner = context.adapters.teamRunnerOf(storedRunner, run.agent);
  if (cancelRequested) sendTeamStop(context, run, records, teamRunner);
  if (!teamReadDue(context, run)) return;
  const stop = cancelRequested ? settleTeamStop(context, run, records) : "not-requested";

  let status: TeamStatus;
  try {
    status = await teamRunner.readStatus(run.swarm.teamName);
  } catch (error) {
    if (isUnreachable(error)) {
      await whileTeamUnreachable(context, run, records, { cancelRequested, maxUnreachableMs });
      return;
    }
    forgetUnreachable(context, run, records);
    const kind = runnerErrorDetail(error)?.kind;
    if (stop === "settled" && (kind === "runner-error" || kind === "not-installed")) {
      await endTeamRun(context, run, { agentResult: "team-stopped", reportBody: null });
    }
    throw error;
  }

  forgetUnreachable(context, run, records);
  tryWrite(context, run.id, () =>
    inTransaction(db, () => {
      recordTeamStatus(db, run.id, {
        status: teamStatusSummary(status),
        report: status.report,
        readAt: context.now(),
      });
      addTeamPullRequests(context, run, status);
    }),
  );
  const progress = decideTeamProgress(status);
  if (progress.kind === "ended") {
    await endTeamRun(context, run, {
      agentResult: progress.agentResult,
      reportBody:
        progress.agentResult === "team-failed" ? status.failure : (status.report?.summary ?? null),
    });
    return;
  }
  if (progress.state === "disconnected" && stop === "settled") {
    await endTeamRun(context, run, { agentResult: "team-stopped", reportBody: null });
    return;
  }
  if (progress.state !== run.state) {
    reportFailure(
      context.logger,
      run.id,
      changeRunState(db, run.id, { to: progress.state }, context.now()),
    );
  }
}

function teamReadDue(context: TickContext, run: TeamRun): boolean {
  const now = context.now().getTime();
  const dueAt = context.teamReadDueAt.get(run.id) ?? now;
  if (now < dueAt) return false;
  const next = dueAt + TEAM_READ_INTERVAL_MS;
  context.teamReadDueAt.set(run.id, next > now ? next : now + TEAM_READ_INTERVAL_MS);
  return true;
}

function sendTeamStop(
  context: TickContext,
  run: TeamRun,
  records: RunRecords,
  teamRunner: TeamRunner,
): void {
  if ((records.team?.stopSentAt ?? null) !== null || context.teamStops.has(run.id)) return;
  const job: TeamStopJob = { outcome: null };
  context.teamStops.set(run.id, job);
  void teamRunner.stopTeam(run.swarm.teamName).then(
    () => {
      job.outcome = { kind: "sent" };
    },
    (error: unknown) => {
      job.outcome = { kind: "failed", error };
    },
  );
}

function settleTeamStop(
  context: TickContext,
  run: TeamRun,
  records: RunRecords,
): Exclude<StopProgress, "not-requested"> {
  if ((records.team?.stopSentAt ?? null) !== null) return "settled";
  const outcome = context.teamStops.get(run.id)?.outcome ?? null;
  if (outcome === null) return "sending";
  if (outcome.kind === "sent") {
    const recorded = tryWrite(context, run.id, () => {
      recordTeamStopSent(context.db, run.id, context.now());
      return true;
    });
    if (recorded === true) context.teamStops.delete(run.id);
    return "settled";
  }
  context.logger.warn("run.team_stop_failed", { runId: run.id, error: outcome.error });
  context.teamStops.delete(run.id);
  return runnerErrorDetail(outcome.error)?.kind === "runner-error" ? "settled" : "sending";
}

function forgetUnreachable(context: TickContext, run: TeamRun, records: RunRecords): void {
  if (records.unreachableSince === null) return;
  tryWrite(context, run.id, () => updateRunRecords(context.db, run.id, { unreachableSince: null }));
}

async function whileTeamUnreachable(
  context: TickContext,
  run: TeamRun,
  records: RunRecords,
  input: { cancelRequested: boolean; maxUnreachableMs: number },
): Promise<void> {
  const now = context.now();
  const unreachableSince = records.unreachableSince ?? now;
  if (records.unreachableSince === null) {
    tryWrite(context, run.id, () => updateRunRecords(context.db, run.id, { unreachableSince }));
  }
  if (run.state !== "disconnected") {
    if (decideConnection({ state: run.state, unreachableSince, now }) === "disconnect") {
      reportFailure(
        context.logger,
        run.id,
        changeRunState(context.db, run.id, { to: "disconnected" }, now),
      );
    }
    return;
  }
  const timeout = decideTimeout({
    state: run.state,
    startedAt: unreachableSince,
    now,
    maxRunMs: input.maxUnreachableMs,
    pausedMs: 0,
    pausedSince: null,
    cancelRequested: input.cancelRequested,
  });
  if (timeout === null) return;
  await endTeamRun(context, run, {
    agentResult: timeout.agentResult,
    runnerUnreached: timeout.runnerUnreached,
    reportBody: null,
  });
}

async function endTeamRun(
  context: TickContext,
  run: TeamRun,
  ending: { agentResult: AgentResult; reportBody: string | null; runnerUnreached?: boolean },
): Promise<void> {
  const { db } = context;
  const { agentResult } = ending;
  const read = await readTeamPullRequests(context, run);
  const endedAt = context.now();
  const ended = tryWrite(context, run.id, () =>
    inTransaction(db, () => {
      const result = changeRunState(
        db,
        run.id,
        {
          to: "ended",
          agentResult,
          prState: read.prState,
          ...(read.prState === "unknown" ? { prReadError: read.error } : {}),
          runnerUnreached: ending.runnerUnreached ?? false,
          ...(ending.reportBody === null ? {} : { reportBody: ending.reportBody }),
        },
        endedAt,
      );
      reportFailure(context.logger, run.id, result);
      if (result.ok && hasPendingCancelRequest(db, run.id)) {
        markCancelRequestProcessed(db, run.id, endedAt);
      }
      return result.ok;
    }),
  );
  if (ended !== true) return;
  context.teamReadDueAt.delete(run.id);
  context.teamStops.delete(run.id);
  context.prPolledAt.delete(run.id);
  if (isTeamTicketDone({ agentResult, prState: read.prState })) context.unmarkedMerges.add(run.id);
}
