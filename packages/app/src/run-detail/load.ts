import { prSignalsViewOf, toCiView } from "../pr-signals-view.js";

export { toCiView };
import {
  acceptsAgentMessage,
  githubRepoOfRunnerProject,
  repoNameOfRunnerProject,
  runDurations,
  summarizeRunOutcome,
  toRunId,
} from "@ganger/core";
import type { PrReadError, RunId, WorktreeDisposition } from "@ganger/core";
import {
  getLogTailRequest,
  getRun,
  getRunWithRecords,
  getWorkspaceBrief,
  getWorkspaceTrackerProject,
  getRunCancelRequest,
  continueRunBlock,
  listRunAgentMessages,
  listLateSignalsTo,
  listRunMcpActions,
  listRunPermissionWaits,
  listRunQuestions,
  listRunStateChanges,
  listRunners,
  listRuns,
  listWorkspaces,
  pullRequestsOfRuns,
  requestLogTail,
  worktreeTakenOverBy,
} from "@ganger/db";
import type { Database, RunRecords, StoredRun, StoredRunQuestion, StoredRunner } from "@ganger/db";
import { displayIdOfUrl, pendingInput } from "../home/load.js";
import { ticketId } from "../tickets/merge.js";
import type { HomeLastAnswer } from "../home/model.js";
import { todoClearedOf } from "../todo-cleared.js";
import { runControlOf, withoutPauses } from "../run-control.js";
import { deliveryOf, timelineOf } from "./timeline.js";
import { exchangeCountOf } from "./model.js";
import type { QueuedReason } from "../runs/model.js";
import { diagnosePrRead } from "../pr-read-diagnosis.js";
import type { PrReadDiagnosis, ServerGitHub } from "../pr-read-diagnosis.js";
import { describeQueuedReason, loadQueueReasons } from "../runs/queue-reasons.js";
import type {
  ChainPullRequest,
  ChainRun,
  ContinueAnswer,
  ContinueOffer,
  KeptWorktree,
  KeptWorktreeReason,
  LogTailView,
  OtherRun,
  PendingInput,
  RunDetail,
  RunDetailPage,
  RunDetailStatus,
  RunDetailTeam,
  RunChain,
  RunLink,
} from "./model.js";

export function loadRunDetail(
  db: Database,
  runId: string,
  now: Date,
  serverGitHub: ServerGitHub | null = null,
): RunDetailPage {
  const found = getRunWithRecords(db, toRunId(runId));
  if (found === null) return { kind: "not-found" };
  const { run, records } = found;

  const runners = new Map(listRunners(db).map((r) => [r.id, r]));
  const runner = run.runnerId === null ? undefined : runners.get(run.runnerId);
  const workspace = listWorkspaces(db).find((w) => w.id === run.workspaceId);
  const startedAt = run.state === "queued" ? null : run.startedAt;
  const endedAt = run.state === "ended" ? run.endedAt : null;
  const durations = runDurations({ assignedAt: run.assignedAt, startedAt, endedAt, now });
  const questions = listRunQuestions(db, run.id);
  const permissionWaits = listRunPermissionWaits(db, run.id);
  const cancelRequest = getRunCancelRequest(db, run.id);
  const ticketRuns = listRuns(db, { ticket: run.ticket });
  const linkTo = (id: RunId | null): RunLink | null => {
    if (id === null) return null;
    const index = ticketRuns.findIndex((other) => other.id === id);
    return index === -1 ? null : { id, number: index + 1 };
  };
  const continuedFrom = linkTo(run.continuedFromRunId);
  const continuedBy = linkTo(worktreeTakenOverBy(db, run.id));
  const nextRun = ticketRuns.find((other) => other.id === continuedBy?.id);
  const prHandedOver =
    run.state === "ended" &&
    run.prState === "open" &&
    records.laterPrState === null &&
    nextRun !== undefined &&
    nextRun.state !== "queued" &&
    nextRun.startedAt !== null;
  const cancelPending =
    run.state !== "ended" && cancelRequest !== null && cancelRequest.processedAt === null;
  const agentMessages = listRunAgentMessages(db, run.id).map((message) => ({
    message,
    delivery: deliveryOf(message, run, records),
  }));

  const timeline = timelineOf({
    run,
    records,
    changes: listRunStateChanges(db, run.id),
    questions,
    permissionWaits,
    cancelRequestedAt: cancelRequest?.requestedAt ?? null,
    mcpActions: listRunMcpActions(db, run.id),
    agentMessages,
    lateSignals: listLateSignalsTo(db, run.id),
  });

  const detail: RunDetail = {
    id: run.id,
    kind: run.swarm === null ? "agent" : "swarm",
    ...(run.swarm === null ? {} : { team: teamOf(db, run, run.swarm, runner) }),
    now: now.toISOString(),
    ticketId: ticketId(run.ticket.connection, run.ticket.key),
    ticketKey: run.ticket.key,
    ticketTitle: run.ticketTitle,
    trackerProject:
      getWorkspaceTrackerProject(db, run.ticket.connection, run.trackerProject)?.name ??
      run.trackerProject,
    workspace: { id: run.workspaceId, name: workspace?.name ?? run.workspaceId },
    branch: run.state === "queued" ? null : run.branch,
    worktree: run.state === "queued" ? null : run.worktree,
    runner:
      runner === undefined ? null : { id: runner.id, name: runner.name, online: runner.online },
    agent: run.agent,
    model: run.model,
    assignedAt: run.assignedAt.toISOString(),
    startedAt: startedAt?.toISOString() ?? null,
    endedAt: endedAt?.toISOString() ?? null,
    waitMs: durations.waitMs ?? 0,
    executionMs: withoutPauses(durations.executionMs, records, now),
    status: statusOf(db, run, records, now, continuedBy !== null, (error) =>
      diagnosePrRead(
        error,
        runner === undefined
          ? null
          : { name: runner.name, ghAccounts: runner.ghAccounts?.reading ?? null },
        serverGitHub,
      ),
    ),
    pullRequest: pullRequestViewOf(run, records, prHandedOver),
    report: records.reportBody,
    brief:
      run.state === "queued" || (run.state === "ended" && run.startedAt === null)
        ? null
        : records.agentBrief,
    startError:
      run.state === "ended" && run.agentResult === "could-not-start" ? records.startError : null,
    cancelPending,
    control: run.state === "running" || run.state === "paused" ? runControlOf(db, run, now) : null,
    agentMessage: {
      accepting: run.swarm === null && acceptsAgentMessage(run.state) && !cancelPending,
      latest: agentMessages.at(-1)?.delivery ?? null,
    },
    timeline,
    exchangeCount: exchangeCountOf(timeline),
    log: logOf(db, run, records),
    otherRuns: otherRunsOf(db, run),
    continuedFrom,
    continuedBy,
    prHandedOver,
    continuePlace: records.continuePlace,
    continueOffer: continueOfferOf(db, run, records, ticketRuns, runner?.name ?? null),
    lastAnswer: lastAnswerOf(questions),
    chain: chainOf(db, found, ticketRuns, now),
  };
  return { kind: "found", run: detail };
}

function teamOf(
  db: Database,
  run: StoredRun,
  swarm: NonNullable<StoredRun["swarm"]>,
  runner: StoredRunner | undefined,
): RunDetailTeam {
  const pullRequests = pullRequestsOfRuns(db, [run.id]).get(run.id) ?? [];
  const project = runner?.projects.find(({ id }) => id === run.runnerProject);
  const repo = githubRepoOfRunnerProject(run.runnerProject);
  return {
    name: swarm.teamName,
    repo:
      repo === null
        ? repoNameOfRunnerProject(run.runnerProject, project?.displayName ?? null)
        : `${repo.owner}/${repo.name}`,
    baseBranch:
      pullRequests
        .map(({ read }) => read?.record.signals?.baseBranch)
        .find((branch) => branch !== undefined) ?? null,
    limits: swarm.limits,
    pullRequests: pullRequests
      .filter(({ url }) => isWebUrl(url))
      .map(({ url, read }) => ({
        url,
        displayId: read?.record.displayId ?? displayIdOfUrl(url),
      })),
  };
}

export function requestRunLogTail(db: Database, runId: string, now: Date): boolean {
  const run = getRun(db, toRunId(runId));
  if (run === null || run.state === "queued" || run.state === "ended") return false;
  requestLogTail(db, run.id, now);
  return true;
}

export function worktreeRemains(
  run: StoredRun,
  records: Pick<RunRecords, "worktreeRemovedAt">,
): boolean {
  return (
    records.worktreeRemovedAt === null &&
    !(run.state === "ended" && run.agentResult === "worktree-missing")
  );
}

function continueOfferOf(
  db: Database,
  run: StoredRun,
  records: RunRecords,
  ticketRuns: ReadonlyArray<StoredRun>,
  runnerName: string | null,
): ContinueOffer | null {
  if (continueRunBlock(db, run.id) !== null) return null;
  const brief = getWorkspaceBrief(db, run.workspaceId);
  return {
    sourceNumber: ticketRuns.findIndex((other) => other.id === run.id) + 1,
    nextNumber: ticketRuns.length + 1,
    runnerName,
    place: worktreeRemains(run, records) ? "same-worktree" : "recreated",
    hasReport: (records.reportBody?.trim() ?? "") !== "",
    hasWorkspaceBrief: brief !== null && (brief.before.trim() !== "" || brief.after.trim() !== ""),
    agent: records.agentCheck ?? "checking",
    agentStopRequested: records.agentStopRequestedAt !== null,
  };
}

function statusOf(
  db: Database,
  run: StoredRun,
  records: RunRecords,
  now: Date,
  takenOver: boolean,
  diagnose: (error: PrReadError | null) => PrReadDiagnosis | null,
): RunDetailStatus {
  switch (run.state) {
    case "queued":
      return { state: "queued", queuedReason: queuedReasonOf(db, run.id, now) };
    case "running":
      return { state: "running" };
    case "paused": {
      const pauseSource = records.pauseSource ?? "operator";
      return {
        state: "paused",
        pausedSince: records.pausedSince?.toISOString() ?? null,
        pauseSource,
        lastOutput: pauseSource === "unreported" ? (records.lastLog ?? []) : null,
      };
    }
    case "waiting-for-input": {
      const input = pendingInput(db, run.id) ?? { kind: "unknown" };
      return { state: "waiting-for-input", input, inputSince: inputSinceOf(db, run.id, input) };
    }
    case "disconnected":
      return {
        state: "disconnected",
        unreachableSince: records.unreachableSince?.toISOString() ?? null,
        paused: records.pausedSince !== null,
      };
    case "ended": {
      const outcome = summarizeRunOutcome(run);
      return {
        state: "ended",
        agentResult: run.agentResult,
        prState: run.prState,
        prReadError: records.prReadError,
        prReadDiagnosis: diagnose(records.prReadError),
        summary: outcome.outcome,
        todoCleared: todoClearedOf(run, records),
        keptWorktree: takenOver ? null : keptWorktreeOf(run, records, outcome.worktree),
        laterPrState:
          records.laterPrState === null
            ? null
            : { state: records.laterPrState.state, at: records.laterPrState.at.toISOString() },
      };
    }
  }
}

export function keptWorktreeOf(
  run: Extract<StoredRun, { state: "ended" }>,
  records: RunRecords,
  disposition: WorktreeDisposition,
): KeptWorktree | null {
  if (run.startedAt === null || run.swarm !== null || records.worktreeRemovedAt !== null) {
    return null;
  }
  const reason = keptWorktreeReason(run, records, disposition);
  return reason === null ? null : { reason, removing: records.worktreeRemoveRequestedAt !== null };
}

function keptWorktreeReason(
  run: Extract<StoredRun, { state: "ended" }>,
  records: RunRecords,
  disposition: WorktreeDisposition,
): KeptWorktreeReason | null {
  if (records.worktreeKept !== null) return records.worktreeKept;
  if (disposition !== "operator-decides") return null;
  if (run.agentResult === "runner-disconnected") return "runner-disconnected";
  if (run.agentResult === "canceled") return "runner-unreached";
  return "no-pr";
}

function inputSinceOf(db: Database, runId: RunId, input: PendingInput): string | null {
  switch (input.kind) {
    case "question":
    case "human-check":
      return (
        listRunQuestions(db, runId)
          .find((q) => q.id === input.questionId)
          ?.askedAt.toISOString() ?? null
      );
    case "permission":
      return (
        listRunPermissionWaits(db, runId)
          .find((w) => w.id === input.promptId)
          ?.requestedAt.toISOString() ?? null
      );
    case "unknown":
      return null;
  }
}

function queuedReasonOf(db: Database, runId: RunId, now: Date): QueuedReason {
  const reasons = loadQueueReasons(db, now);
  return describeQueuedReason(
    reasons.get(runId) ?? { kind: "behind" },
    (runnerId) => listRunners(db).find((r) => r.id === runnerId)?.name ?? runnerId,
    now,
  );
}

function lastAnswerOf(questions: ReadonlyArray<StoredRunQuestion>): HomeLastAnswer | null {
  let last: HomeLastAnswer | null = null;
  let lastAt = -Infinity;
  for (const question of questions) {
    if (question.kind !== "question" || question.answer === null) continue;
    const at = question.answer.answeredAt.getTime();
    if (at < lastAt) continue;
    lastAt = at;
    last = {
      questionId: question.id,
      text: question.answer.text,
      sentAt: question.answer.sentAt?.toISOString() ?? null,
    };
  }
  return last;
}

function logOf(db: Database, run: StoredRun, records: RunRecords): LogTailView {
  if (run.state === "queued") return { kind: "none" };
  if (run.state === "ended") return { kind: "stored", lines: records.lastLog ?? [] };
  const request = getLogTailRequest(db, run.id);
  if (request === null) return { kind: "pending" };
  switch (request.status) {
    case "pending":
      return { kind: "pending" };
    case "done":
      return { kind: "done", lines: request.result, at: request.completedAt.toISOString() };
    case "failed":
      return { kind: "failed", error: request.error, at: request.completedAt.toISOString() };
  }
}

function otherRunsOf(db: Database, run: StoredRun): OtherRun[] {
  return listRuns(db, { ticket: run.ticket })
    .filter((other) => other.id !== run.id)
    .toReversed()
    .map((other): OtherRun => {
      const assignedAt = other.assignedAt.toISOString();
      return other.state === "ended"
        ? {
            id: other.id,
            assignedAt,
            state: "ended",
            summary: summarizeRunOutcome(other).outcome,
          }
        : { id: other.id, assignedAt, state: other.state };
    });
}

function isWebUrl(value: string): boolean {
  if (!URL.canParse(value)) return false;
  const { protocol } = new URL(value);
  return protocol === "https:" || protocol === "http:";
}

function pullRequestViewOf(
  run: StoredRun,
  records: RunRecords,
  handedOver: boolean,
): RunDetail["pullRequest"] {
  const pr = records.pullRequest;
  if (pr === null || !isWebUrl(pr.url)) return null;
  return {
    displayId: pr.displayId,
    url: pr.url,
    ci: toCiView(pr.ci),
    signals: handedOver ? null : prSignalsViewOf(run, records),
  };
}

interface ChainLink {
  run: StoredRun;
  records: RunRecords;
}

function chainLinksOf(db: Database, current: ChainLink): ChainLink[] {
  const seen = new Set<RunId>([current.run.id]);
  const earlier: ChainLink[] = [];
  let from = current.run.continuedFromRunId;
  while (from !== null && !seen.has(from)) {
    const found = getRunWithRecords(db, from);
    if (found === null) break;
    seen.add(from);
    earlier.unshift(found);
    from = found.run.continuedFromRunId;
  }
  const later: ChainLink[] = [];
  let by = worktreeTakenOverBy(db, current.run.id);
  while (by !== null && !seen.has(by)) {
    const found = getRunWithRecords(db, by);
    if (found === null) break;
    seen.add(by);
    later.push(found);
    by = worktreeTakenOverBy(db, by);
  }
  return [...earlier, current, ...later];
}

function chainOf(
  db: Database,
  current: ChainLink,
  ticketRuns: ReadonlyArray<StoredRun>,
  now: Date,
): RunChain {
  const links = chainLinksOf(db, current);
  const runs = links.map((link, index): ChainRun => {
    const { run, records } = link;
    const previous = index === 0 ? null : (links[index - 1] ?? null);
    const startedAt = run.state === "queued" ? null : run.startedAt;
    const endedAt = run.state === "ended" ? run.endedAt : null;
    const durations = runDurations({ assignedAt: run.assignedAt, startedAt, endedAt, now });
    const questions = listRunQuestions(db, run.id);
    const timeline = timelineOf({
      run,
      records,
      changes: listRunStateChanges(db, run.id),
      questions,
      permissionWaits: listRunPermissionWaits(db, run.id),
      cancelRequestedAt: getRunCancelRequest(db, run.id)?.requestedAt ?? null,
      mcpActions: listRunMcpActions(db, run.id),
      agentMessages: listRunAgentMessages(db, run.id).map((message) => ({
        message,
        delivery: deliveryOf(message, run, records),
      })),
      lateSignals: listLateSignalsTo(db, run.id),
      continuation:
        previous === null || records.continueMessage === null
          ? []
          : [
              {
                kind: "continued",
                body: records.continueMessage,
                answers: continueAnswerOf(db, previous.run),
                at: run.assignedAt.toISOString(),
              },
            ],
    });
    return {
      id: run.id,
      number: ticketRuns.findIndex((other) => other.id === run.id) + 1,
      continued: previous !== null,
      assignedAt: run.assignedAt.toISOString(),
      startedAt: startedAt?.toISOString() ?? null,
      endedAt: endedAt?.toISOString() ?? null,
      waitMs: durations.waitMs ?? 0,
      executionMs: withoutPauses(durations.executionMs, records, now),
      state: run.state,
      agentResult: run.state === "ended" ? run.agentResult : null,
      summary: run.state === "ended" ? summarizeRunOutcome(run).outcome : null,
      timeline,
    };
  });
  return {
    runs,
    executionMs: runs.reduce((sum, run) => sum + (run.executionMs ?? 0), 0),
    exchangeCount: runs.reduce((sum, run) => sum + exchangeCountOf(run.timeline), 0),
    pullRequest: latestPullRequestOf(links),
  };
}

function latestPullRequestOf(links: ReadonlyArray<ChainLink>): ChainPullRequest | null {
  for (const { run, records } of links.toReversed()) {
    const view = pullRequestViewOf(run, records, false);
    if (view === null) continue;
    const state =
      records.laterPrState?.state ??
      (run.state === "ended" && run.prState !== "none" ? run.prState : null);
    return { runId: run.id, ...view, state };
  }
  return null;
}

function continueAnswerOf(db: Database, previous: StoredRun): ContinueAnswer | null {
  if (previous.state !== "ended") return null;
  const last = listRunStateChanges(db, previous.id).at(-1);
  if (last?.to !== "ended" || last.from !== "waiting-for-input") return null;
  const unanswered = listRunQuestions(db, previous.id)
    .filter((question) => question.answer === null)
    .at(-1);
  if (unanswered === undefined) return null;
  const laterPermission = listRunPermissionWaits(db, previous.id).some(
    (wait) => wait.requestedAt.getTime() > unanswered.askedAt.getTime(),
  );
  return laterPermission
    ? null
    : { kind: unanswered.kind, askedAt: unanswered.askedAt.toISOString() };
}
