import {
  currentWindows,
  highestUsage,
  reachedUsageLimits,
  repoNameOfRunnerProject,
  runDurations,
  summarizeRunOutcome,
  toRunId,
} from "@ganger/core";
import type { RunId } from "@ganger/core";
import {
  lastAnswersOf,
  listPendingCancelRequests,
  listRunPermissionWaits,
  listRunQuestions,
  runIdsWithPermissionWaits,
  runIdsWithQuestions,
  getRunWithRecords,
  getWorkspaceTrackerProject,
  listRunPlacements,
  listRunners,
  listRuns,
  listRunsWithRecords,
  listTakenOverRunIds,
  listWorkspaces,
  toWorkspaceId,
  listRunPullRequests,
  pullRequestsOfRuns,
} from "@ganger/db";
import type {
  Database,
  LastAnswer,
  RunPullRequestRead,
  RunRecords,
  StoredRun,
  StoredRunner,
} from "@ganger/db";
import { z } from "zod";
import {
  isStillReread,
  mergeViewOf,
  prChecksViewOf,
  prDetailsOf,
  prSignalsViewOf,
  toCiView,
} from "../pr-signals-view.js";
import { diagnosePrRead } from "../pr-read-diagnosis.js";
import type { ServerGitHub } from "../pr-read-diagnosis.js";
import type { PrCommitView } from "../pr-signals-view.js";
import { runControlOf, withoutPauses } from "../run-control.js";
import { describeQueuedReason, loadQueueReasons } from "../runs/queue-reasons.js";
import { isWebUrl } from "../format/url.js";
import { latestPrStateOf, todoClearedOf } from "../todo-cleared.js";
import type { LatestPrState } from "../todo-cleared.js";
import { runnerLoadView } from "../runners/load-view.js";
import { runnerLoadHigh } from "../runners/model.js";
import { resolveWorkspace, runnerIssueCause } from "../shell/model.js";
import { calendarDay, DAY_MS } from "../time-zone.js";
import { ticketId } from "../tickets/load.js";
import type { QueuedReason } from "../runs/model.js";
import type { QueuedReasonCode } from "../runs/queue-reasons.js";
import type {
  HomeTeamPullRequest,
  DashboardRunner,
  DoneRun,
  HomeLastAnswer,
  HomePage,
  HomePullRequest,
  HomeRun,
  InputWait,
} from "./model.js";
import {
  DONE_COLUMN_DAYS,
  commitSummaryOf,
  needsAttention,
  operatorHandled,
  partitionHome,
  todoTicketOf,
} from "./model.js";

function homePrStateOf(
  { state, at }: LatestPrState,
  now: Date,
): Pick<HomePullRequest, "state" | "settledAt" | "settledAgoMs"> {
  if (state === "open") return { state, settledAt: null, settledAgoMs: null };
  return {
    state,
    settledAt: at?.toISOString() ?? null,
    settledAgoMs: at === null ? null : Math.max(0, now.getTime() - at.getTime()),
  };
}

function prSummaryOf(
  records: RunRecords,
  now: Date,
): Pick<HomePullRequest, "title" | "baseBranch" | "commitSummary"> {
  const { title, baseBranch, commits } = prDetailsOf(records, now);
  return { title, baseBranch, commitSummary: commitSummaryOf(commits) };
}

export const runPrCommitsInput = z.object({
  runId: z.string().min(1).max(200).transform(toRunId),
  pullRequestUrl: z.string().min(1).max(2000).nullable().default(null),
});

function teamPullRequestScope(
  run: StoredRun,
  records: RunRecords,
  read: RunPullRequestRead,
): { run: StoredRun; records: RunRecords } {
  return {
    run: run.state === "ended" && run.startedAt !== null ? { ...run, prState: read.state } : run,
    records: { ...records, pullRequest: read.record, laterPrState: null },
  };
}

function teamPrStateOf(read: RunPullRequestRead): LatestPrState {
  if (read.state !== "merged") return { state: read.state, at: null };
  return { state: "merged", at: read.record.mergedAt ?? null };
}

export function displayIdOfUrl(url: string): string {
  const number = /\/(\d+)\/?$/u.exec(url)?.[1];
  return number === undefined ? url : `#${number}`;
}

export function loadRunPrCommits(
  db: Database,
  runId: RunId,
  now: Date,
  pullRequestUrl: string | null = null,
): PrCommitView[] | null {
  const found = getRunWithRecords(db, runId);
  if (found !== null && pullRequestUrl !== null) {
    const pr = listRunPullRequests(db, runId).find(({ url }) => url === pullRequestUrl);
    return pr?.read == null
      ? null
      : prDetailsOf(teamPullRequestScope(found.run, found.records, pr.read).records, now).commits;
  }
  if (found === null || found.records.pullRequest === null) return null;
  return prDetailsOf(found.records, now).commits;
}

export function loadHomePage(
  db: Database,
  ws: string | undefined,
  now: Date,
  timeZone: string,
  {
    includeLoad = false,
    includeChecks = false,
    serverGitHub = null,
  }: {
    includeLoad?: boolean;
    includeChecks?: boolean;
    serverGitHub?: ServerGitHub | null;
  } = {},
): HomePage {
  const workspaces = listWorkspaces(db).map((w) => ({ id: w.id, name: w.name }));
  const workspace = resolveWorkspace(workspaces, ws);
  if (workspace.kind === "none")
    return partitionHome({
      workspace,
      runs: [],
      runners: { list: [] },
      doneToday: [],
      endedRecently: [],
    });

  const workspaceNames = new Map(workspaces.map((w) => [w.id, w]));
  const runners = new Map(listRunners(db).map((r) => [r.id, r]));
  const runsWithRecords = listRunsWithRecords(
    db,
    workspace.kind === "one" ? { workspaceId: toWorkspaceId(workspace.workspace.id) } : {},
  );
  const runs = runsWithRecords.map(({ run }) => run);
  const toView = homeRunViewer(
    db,
    now,
    { runners, workspaceNames, serverGitHub, includeChecks },
    runs,
  );
  const placements = listRunPlacements(db);

  const today = calendarDay(now, timeZone);
  const used = new Map<string, number>();
  for (const placement of placements) {
    if (placement.runnerId === null || placement.state === "queued") continue;
    used.set(placement.runnerId, (used.get(placement.runnerId) ?? 0) + (placement.slots ?? 1));
  }
  const dashboardRunners = [...runners.values()]
    .map((runner): DashboardRunner => ({
      id: runner.id,
      name: runner.name,
      cause: runnerIssueCause(runner),
      offlineMs:
        runner.online || runner.offlineSince === null
          ? null
          : Math.max(0, now.getTime() - runner.offlineSince.getTime()),
      used: used.get(runner.id) ?? 0,
      capacity: runner.capacity,
      ...dashboardUsage(runner, now),
      ...(includeLoad
        ? { loadHigh: runnerLoadHigh(runnerLoadView(runner.load, runner.online, now)) }
        : {}),
    }))
    .toSorted((a, b) => Number(a.cause === null) - Number(b.cause === null));
  const endedToday = (run: StoredRun): boolean =>
    run.state === "ended" && calendarDay(run.endedAt, timeZone) === today;
  const firstDoneDay = today - (DONE_COLUMN_DAYS - 1) * DAY_MS;
  const endedRecently = (run: StoredRun): boolean => {
    if (run.state !== "ended") return false;
    const day = calendarDay(run.endedAt, timeZone);
    return day >= firstDoneDay && day <= today;
  };
  const views = runsWithRecords.map(({ run, records }) => ({
    ticket: todoTicketOf(run.ticket),
    run: toView(run, records),
    endedRecently: endedRecently(run),
  }));
  return partitionHome({
    workspace,
    runs: views,
    endedRecently: views.flatMap((view) => (view.endedRecently ? [view.run] : [])),
    runners: { list: dashboardRunners },
    doneToday: runs.flatMap((run): DoneRun[] =>
      run.state === "ended" && endedToday(run)
        ? [
            {
              id: run.id,
              ticketKey: run.ticket.key,
              ticketTitle: run.ticketTitle,
              workspace: workspaceNames.get(run.workspaceId) ?? {
                id: run.workspaceId,
                name: run.workspaceId,
              },
              summary: summarizeRunOutcome(run).outcome,
              endedAt: run.endedAt.toISOString(),
              endedAgoMs: Math.max(0, now.getTime() - run.endedAt.getTime()),
            },
          ]
        : [],
    ),
  });
}

export interface PanelRun {
  run: HomeRun;
  tagged: boolean;
}

export function loadPanelRun(
  db: Database,
  ws: string | undefined,
  runId: RunId,
  now: Date,
  serverGitHub: ServerGitHub | null = null,
): PanelRun | null {
  const workspaces = listWorkspaces(db).map((w) => ({ id: w.id, name: w.name }));
  const workspace = resolveWorkspace(workspaces, ws);
  if (workspace.kind !== "one") return null;
  const entry = getRunWithRecords(db, runId);
  if (entry === null || entry.run.workspaceId !== workspace.workspace.id) return null;
  const toView = homeRunViewer(
    db,
    now,
    {
      runners: new Map(listRunners(db).map((r) => [r.id, r])),
      workspaceNames: new Map(workspaces.map((w) => [w.id, w])),
      serverGitHub,
      includeChecks: true,
    },
    [entry.run],
  );
  const run = toView(entry.run, entry.records);
  const ticketRuns = listRuns(db, { ticket: entry.run.ticket, workspaceId: entry.run.workspaceId });
  const latest = ticketRuns.at(-1)?.id === run.id;
  return { run, tagged: needsAttention(run) && (run.state !== "ended" || latest) };
}

interface HomeRunContext {
  runners: ReadonlyMap<string, StoredRunner>;
  workspaceNames: ReadonlyMap<string, { id: string; name: string }>;
  serverGitHub: ServerGitHub | null;
  includeChecks: boolean;
}

function homeRunViewer(
  db: Database,
  now: Date,
  { runners, workspaceNames, serverGitHub, includeChecks }: HomeRunContext,
  runs: ReadonlyArray<StoredRun>,
): (run: StoredRun, records: RunRecords) => HomeRun {
  const lastAnswers = lastAnswersOf(
    db,
    runs.flatMap((run) => (run.state === "queued" || run.state === "ended" ? [] : [run.id])),
  );
  const startedRunIds = runs.flatMap((run) => (run.state === "queued" ? [] : [run.id]));
  const askedRunIds = runIdsWithQuestions(db, startedRunIds);
  const permissionRunIds = runIdsWithPermissionWaits(db, startedRunIds);

  let queueReasons: Map<RunId, QueuedReasonCode> | undefined;
  const cancelling = new Set<string>(listPendingCancelRequests(db).map((r) => r.runId));
  const takenOver = listTakenOverRunIds(db);

  const queuedReason = (id: RunId): QueuedReason =>
    describeQueuedReason(
      (queueReasons ??= loadQueueReasons(db, now)).get(id) ?? { kind: "behind" },
      (runnerId) => runners.get(runnerId)?.name ?? runnerId,
      now,
    );

  const projectNames = new Map<string, string>();
  const projectName = (run: StoredRun): string => {
    const key = `${run.ticket.connection}\u0000${run.trackerProject}`;
    let name = projectNames.get(key);
    if (name === undefined) {
      name =
        getWorkspaceTrackerProject(db, run.ticket.connection, run.trackerProject)?.name ??
        run.trackerProject;
      projectNames.set(key, name);
    }
    return name;
  };

  const repoName = (run: StoredRun, runner: StoredRunner | undefined): string => {
    const owners = runner === undefined ? [...runners.values()] : [runner];
    const project = owners
      .flatMap((r) => r.projects)
      .find((candidate) => candidate.id === run.runnerProject);
    return repoNameOfRunnerProject(run.runnerProject, project?.displayName ?? null);
  };

  const teamPullRequests = pullRequestsOfRuns(
    db,
    runs.flatMap((run) => (run.swarm === null ? [] : [run.id])),
  );

  const pullRequestView = (
    run: StoredRun,
    records: RunRecords,
    latest: LatestPrState,
    branch: string | null,
  ): HomePullRequest | null => {
    const pr = records.pullRequest;
    if (pr === null || !isWebUrl(pr.url)) return null;
    const handedOver = takenOver.has(run.id);
    return {
      displayId: pr.displayId,
      url: pr.url,
      signals: handedOver ? null : prSignalsViewOf(run, records),
      ci: handedOver || !isStillReread(run, records) ? "unknown" : toCiView(pr.ci),
      ...homePrStateOf(latest, now),
      branch,
      ...prSummaryOf(records, now),
      ...(includeChecks
        ? {
            checks: prChecksViewOf(run, records, {
              takenOver: handedOver,
              settled: latest.state !== "open",
            }),
          }
        : {}),
      merge: handedOver ? null : mergeViewOf(run, records),
    };
  };

  return (run: StoredRun, records: RunRecords): HomeRun => {
    const runner = run.runnerId === null ? undefined : runners.get(run.runnerId);
    const durations = runDurations({
      assignedAt: run.assignedAt,
      startedAt: run.state === "queued" ? null : run.startedAt,
      endedAt: run.state === "ended" ? run.endedAt : null,
      now,
    });
    const teamStatus = records.team?.status ?? null;
    const base = {
      id: run.id,
      kind: run.swarm === null ? ("agent" as const) : ("swarm" as const),
      ticketId: ticketId(run.ticket.connection, run.ticket.key),
      ticketKey: run.ticket.key,
      ticketTitle: run.ticketTitle,
      trackerProject: projectName(run),
      workspace: workspaceNames.get(run.workspaceId) ?? {
        id: run.workspaceId,
        name: run.workspaceId,
      },
      runner: runner === undefined ? null : { name: runner.name, online: runner.online },
      agent: run.agent,
      repo: repoName(run, runner),
      waitMs: durations.waitMs ?? 0,
      executionMs: withoutPauses(durations.executionMs, records, now),
      pullRequest: pullRequestView(
        run,
        records,
        latestPrStateOf(run, records),
        run.state === "queued" ? null : run.branch,
      ),
      teamPullRequests: (teamPullRequests.get(run.id) ?? []).map((pr): HomeTeamPullRequest => {
        if (pr.read === null) {
          return {
            url: pr.url,
            displayId: displayIdOfUrl(pr.url),
            readError: pr.readError,
            pullRequest: null,
          };
        }
        const scope = teamPullRequestScope(run, records, pr.read);
        return {
          url: pr.url,
          displayId: pr.read.record.displayId,
          readError: pr.readError,
          pullRequest: pullRequestView(
            scope.run,
            scope.records,
            teamPrStateOf(pr.read),
            pr.read.headBranch,
          ),
        };
      }),
      ...(teamStatus === null
        ? {}
        : {
            team: {
              state: teamStatus.state,
              agents: teamStatus.agents.map(({ name, state }) => ({ name, state })),
            },
          }),
      cancelling: cancelling.has(run.id),
      lastAnswer: lastAnswerView(lastAnswers.get(run.id)),
      hadInput: askedRunIds.has(run.id) || permissionRunIds.has(run.id),
      control:
        run.state === "running" || run.state === "paused" ? runControlOf(db, run, now) : null,
    };
    switch (run.state) {
      case "queued":
        return { ...base, state: run.state, queuedReason: queuedReason(run.id) };
      case "running":
        return { ...base, state: run.state };
      case "paused": {
        const since = records.pausedSince;
        return {
          ...base,
          state: run.state,
          pauseSource: records.pauseSource ?? "operator",
          pausedMs: since === null ? null : Math.max(0, now.getTime() - since.getTime()),
        };
      }
      case "waiting-for-input": {
        const pending = oldestPendingInput(db, run.id);
        return {
          ...base,
          state: run.state,
          input: pending?.input ?? null,
          waitingMs: pending === null ? null : Math.max(0, now.getTime() - pending.at.getTime()),
        };
      }
      case "disconnected": {
        const since = records.unreachableSince;
        return {
          ...base,
          state: run.state,
          unreachableMs: since === null ? null : Math.max(0, now.getTime() - since.getTime()),
        };
      }
      case "ended":
        return {
          ...base,
          state: run.state,
          agentResult: run.agentResult,
          prState: run.prState,
          prReadError: records.prReadError,
          prReadDiagnosis: diagnosePrRead(
            records.prReadError,
            runner === undefined
              ? null
              : { name: runner.name, ghAccounts: runner.ghAccounts?.reading ?? null },
            serverGitHub,
          ),
          summary: summarizeRunOutcome(run).outcome,
          todoCleared: todoClearedOf(run, records),
          endedAt: run.endedAt.toISOString(),
          endedAgoMs: Math.max(0, now.getTime() - run.endedAt.getTime()),
        };
    }
  };
}

function lastAnswerView(last: LastAnswer | undefined): HomeLastAnswer | null {
  if (last === undefined) return null;
  return {
    questionId: last.questionId,
    text: last.text,
    sentAt: last.sentAt?.toISOString() ?? null,
  };
}

export function pendingInput(db: Database, runId: RunId): InputWait | null {
  return oldestPendingInput(db, runId)?.input ?? null;
}

export function oldestPendingInput(
  db: Database,
  runId: RunId,
): { at: Date; input: InputWait } | null {
  const inputs: Array<{ at: Date; input: InputWait }> = [];
  for (const q of listRunQuestions(db, runId)) {
    if (q.answer !== null && q.answer.sentAt !== null) continue;
    inputs.push({
      at: q.askedAt,
      input:
        q.kind === "human-check"
          ? {
              kind: "human-check",
              questionId: q.id,
              body: q.body,
              answered: q.answer !== null,
            }
          : {
              kind: "question",
              questionId: q.id,
              body: q.body,
              choices: q.options,
              answered: q.answer !== null,
            },
    });
  }
  for (const wait of listRunPermissionWaits(db, runId)) {
    if (wait.resolvedAt !== null || (wait.denial !== null && wait.denial.sentAt !== null)) continue;
    inputs.push({
      at: wait.requestedAt,
      input: {
        kind: "permission",
        promptId: wait.id,
        detail: wait.detail,
        denied: wait.denial !== null,
      },
    });
  }
  return (
    inputs.toSorted(
      (a, b) =>
        Number(operatorHandled(a.input)) - Number(operatorHandled(b.input)) ||
        a.at.getTime() - b.at.getTime(),
    )[0] ?? null
  );
}

export function dashboardUsage(
  runner: StoredRunner,
  now: Date,
): Pick<DashboardRunner, "usage" | "limits"> {
  const reading = runner.providerUsage?.reading;
  if (reading?.kind !== "read") return { usage: null, limits: [] };
  const providers = currentWindows(reading.providers, now);
  const highest = highestUsage(providers);
  return {
    usage:
      highest === null
        ? null
        : {
            provider: highest.provider,
            window: highest.window.kind,
            usedPercent: highest.window.usedPercent,
          },
    limits: runner.online
      ? reachedUsageLimits(providers).map(({ provider, window }) => ({
          provider,
          window: window.kind,
          resetsInMs:
            window.resetsAt === null
              ? null
              : Math.max(0, window.resetsAt.getTime() - now.getTime()),
        }))
      : [],
  };
}
