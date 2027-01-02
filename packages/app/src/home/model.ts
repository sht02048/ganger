import { outcomeNeedsOperator } from "@ganger/core";
import type { QuestionId, UsageWindowKind } from "@ganger/core";
import type {
  AgentResult,
  PauseSource,
  PrReadError,
  PrState,
  RunId,
  RunKind,
  SummaryOutcome,
  TeamAgentState,
  TeamState,
  TicketKey,
} from "@ganger/core";
import type { PrReadDiagnosis } from "../pr-read-diagnosis.js";
import type { MergeView, PrChecksView, PrCommitView, PrSignalsView } from "../pr-signals-view.js";
import type { RunControlView } from "../run-control-view.js";
import type { CiView } from "../run-detail/model.js";
import type { RunnerLoadHigh } from "../runners/model.js";
import type { QueuedReason } from "../runs/model.js";
import type { RunnerIssueCause, WorkspaceChoice, WorkspaceSummary } from "../shell/model.js";

export type InputWait =
  | {
      kind: "question";
      questionId: string;
      body: string;
      choices: string[];
      answered: boolean;
    }
  | {
      kind: "permission";
      promptId: string;
      detail: string;
      denied: boolean;
    }
  | {
      kind: "human-check";
      questionId: string;
      body: string;
      answered: boolean;
    };

export function operatorHandled(input: InputWait): boolean {
  switch (input.kind) {
    case "question":
    case "human-check":
      return input.answered;
    case "permission":
      return input.denied;
  }
}

export function awaitsOperator(input: InputWait | null): boolean {
  return input === null || !operatorHandled(input);
}

export type HomePrState = "open" | "merged" | "closed";

export interface HomeCommitSummary {
  count: number;
  latestAt: string;
  latestAgoMs: number;
}

export function commitSummaryOf(commits: ReadonlyArray<PrCommitView>): HomeCommitSummary | null {
  const latest = commits[0];
  if (latest === undefined) return null;
  return { count: commits.length, latestAt: latest.committedAt, latestAgoMs: latest.agoMs };
}

export interface HomePullRequest {
  displayId: string;
  url: string;
  signals: PrSignalsView | null;
  ci: CiView;
  state: HomePrState;
  settledAt: string | null;
  settledAgoMs: number | null;
  branch: string | null;
  title: string | null;
  baseBranch: string | null;
  commitSummary: HomeCommitSummary | null;
  checks?: PrChecksView | null;
  merge: MergeView | null;
}

export interface HomeTeamPullRequest {
  url: string;
  displayId: string;
  readError: PrReadError | null;
  pullRequest: HomePullRequest | null;
}

export interface HomeTeam {
  state: TeamState;
  agents: ReadonlyArray<{ name: string; state: TeamAgentState }>;
}

interface HomeRunBase {
  id: RunId;
  kind?: RunKind;
  ticketId: string;
  ticketKey: TicketKey;
  ticketTitle: string | null;
  trackerProject: string;
  workspace: WorkspaceSummary;
  runner: { name: string; online: boolean } | null;
  agent: string;
  repo: string;
  waitMs: number;
  executionMs: number | null;
  pullRequest: HomePullRequest | null;
  teamPullRequests?: HomeTeamPullRequest[];
  team?: HomeTeam;
  cancelling: boolean;
  control: RunControlView | null;
  lastAnswer?: HomeLastAnswer | null;
  hadInput?: boolean;
}

export interface HomeLastAnswer {
  questionId: QuestionId;
  text: string;
  sentAt: string | null;
}

export type HomeRun =
  | (HomeRunBase & { state: "queued"; queuedReason: QueuedReason })
  | (HomeRunBase & { state: "running" })
  | (HomeRunBase & { state: "paused"; pausedMs: number | null; pauseSource: PauseSource })
  | (HomeRunBase & {
      state: "waiting-for-input";
      input: InputWait | null;
      waitingMs: number | null;
    })
  | (HomeRunBase & {
      state: "disconnected";
      unreachableMs: number | null;
    })
  | (HomeRunBase & {
      state: "ended";
      agentResult: AgentResult;
      prState: PrState;
      prReadError: PrReadError | null;
      prReadDiagnosis?: PrReadDiagnosis | null;
      summary: SummaryOutcome;
      todoCleared?: TodoClearedBy | null;
      endedAt: string;
      endedAgoMs: number;
    });

export const PR_CHIPS_VISIBLE = 2;

export type PrProblem =
  | { kind: "ci-failed" }
  | { kind: "conflict" }
  | { kind: "behind"; commits: number };

export function prProblemsOf(signals: PrSignalsView | null): PrProblem[] {
  if (signals === null) return [];
  const behindBy = signals.behindBy ?? 0;
  return [
    ...(signals.ciFailed ? [{ kind: "ci-failed" as const }] : []),
    ...(signals.conflict === true ? [{ kind: "conflict" as const }] : []),
    ...(behindBy > 0 ? [{ kind: "behind" as const, commits: behindBy }] : []),
  ];
}

export interface DashboardUsageLine {
  provider: string;
  window: UsageWindowKind;
  usedPercent: number;
}

export interface DashboardUsageLimit {
  provider: string;
  window: UsageWindowKind;
  resetsInMs: number | null;
}

export interface DashboardRunner {
  id: string;
  name: string;
  cause: RunnerIssueCause | null;
  offlineMs: number | null;
  used: number;
  capacity: number;
  usage: DashboardUsageLine | null;
  limits: DashboardUsageLimit[];
  loadHigh?: RunnerLoadHigh | null;
}

export function limitedRunners(runners: RunnersSummary): DashboardRunner[] {
  return runners.list.filter((runner) => runner.limits.length > 0);
}

export function loadHighRunners(runners: RunnersSummary): DashboardRunner[] {
  return runners.list.filter((runner) => (runner.loadHigh ?? null) !== null);
}

export function readyAgainInMs(runner: DashboardRunner): number | null {
  let latest = 0;
  for (const limit of runner.limits) {
    if (limit.resetsInMs === null) return null;
    latest = Math.max(latest, limit.resetsInMs);
  }
  return latest;
}

export interface RunnerIssue extends DashboardRunner {
  cause: RunnerIssueCause;
}

export interface AttentionItem {
  kind: "run";
  run: HomeRun;
}

export interface RunnersSummary {
  list: DashboardRunner[];
}

export function runnerIssues(runners: RunnersSummary): RunnerIssue[] {
  return runners.list.flatMap((runner) =>
    runner.cause === null ? [] : [{ ...runner, cause: runner.cause }],
  );
}

export function freeCapacity(runners: RunnersSummary): number {
  return runners.list.reduce(
    (sum, runner) =>
      runner.cause === null ? sum + Math.max(0, runner.capacity - runner.used) : sum,
    0,
  );
}

export interface DoneRun {
  id: RunId;
  ticketKey: TicketKey;
  ticketTitle: string | null;
  workspace: WorkspaceSummary;
  summary: SummaryOutcome;
  endedAt: string;
  endedAgoMs: number;
}

export interface DoneToday {
  recent: DoneRun[];
  total: number;
}

export interface HomePage {
  workspace: WorkspaceChoice;
  attention: AttentionItem[];
  running: HomeRun[];
  queued: HomeRun[];
  runners: RunnersSummary;
  doneToday: DoneToday;
  endedRecently: HomeRun[];
}

export const DONE_TODAY_LIMIT = 5;
export const DONE_COLUMN_DAYS = 7;

export const TODO_GROUPS = ["check", "answer", "stopped"] as const;

export type TodoGroupKind = (typeof TODO_GROUPS)[number];

export interface TodoGroup {
  kind: TodoGroupKind;
  runs: HomeRun[];
}

export const TODO_CLEARED_BY = ["pr-merged", "operator"] as const;

export type TodoClearedBy = (typeof TODO_CLEARED_BY)[number];

export function isOpenFailed(run: {
  summary: SummaryOutcome;
  todoCleared?: TodoClearedBy | null;
}): boolean {
  return outcomeNeedsOperator(run.summary) && (run.todoCleared ?? null) === null;
}

export function todoGroupOf(run: HomeRun): TodoGroupKind | null {
  switch (run.state) {
    case "waiting-for-input":
      if (!awaitsOperator(run.input)) return null;
      return run.input?.kind === "human-check" ? "check" : "answer";
    case "disconnected":
      return "stopped";
    case "ended":
      return isOpenFailed(run) ? "stopped" : null;
    case "queued":
    case "running":
    case "paused":
      return null;
  }
}

export function todoGroups(attention: ReadonlyArray<AttentionItem>): TodoGroup[] {
  return TODO_GROUPS.map((kind) => ({
    kind,
    runs: attention.flatMap(({ run }) => (todoGroupOf(run) === kind ? [run] : [])),
  })).filter((group) => group.runs.length > 0);
}

export type TodoCandidate =
  | { id: RunId; state: Exclude<HomeRun["state"], "ended" | "waiting-for-input"> }
  | { id: RunId; state: "waiting-for-input"; input: InputWait | null }
  | { id: RunId; state: "ended"; summary: SummaryOutcome; todoCleared?: TodoClearedBy | null };

export function needsAttention(run: TodoCandidate): boolean {
  switch (run.state) {
    case "waiting-for-input":
      return awaitsOperator(run.input);
    case "disconnected":
      return true;
    case "ended":
      return isOpenFailed(run);
    case "queued":
    case "running":
    case "paused":
      return false;
  }
}

export function todoTicketOf(ticket: { connection: string; key: string }): string {
  return `${ticket.connection}\u0000${ticket.key}`;
}

export function ticketTodos<T extends TodoCandidate>(
  runs: ReadonlyArray<{ ticket: string; run: T }>,
): Array<{ run: T; index: number }> {
  const latestByTicket = new Map<string, RunId>();
  for (const { ticket, run } of runs) latestByTicket.set(ticket, run.id);
  return runs.flatMap(({ ticket, run }, index) =>
    needsAttention(run) && (run.state !== "ended" || latestByTicket.get(ticket) === run.id)
      ? [{ run, index }]
      : [],
  );
}

const noRunners: RunnersSummary = { list: [] };
const nothingDone: DoneToday = { recent: [], total: 0 };

export function partitionHome(input: {
  workspace: WorkspaceChoice;
  runs: ReadonlyArray<{ ticket: string; run: HomeRun }>;
  runners: RunnersSummary;
  doneToday: ReadonlyArray<DoneRun>;
  endedRecently: ReadonlyArray<HomeRun>;
}): HomePage {
  const { workspace } = input;
  if (workspace.kind === "none")
    return {
      workspace,
      attention: [],
      running: [],
      queued: [],
      runners: noRunners,
      doneToday: nothingDone,
      endedRecently: [],
    };

  const attention = ticketTodos(input.runs)
    .toSorted((a, b) => urgency(a.run) - urgency(b.run) || b.index - a.index)
    .map(({ run }): AttentionItem => ({ kind: "run", run }));

  const runs = input.runs.map(({ run }) => run);
  const done = input.doneToday.toSorted((a, b) => Date.parse(b.endedAt) - Date.parse(a.endedAt));
  return {
    workspace,
    attention,
    running: runs.filter(
      (run) =>
        run.state === "running" ||
        run.state === "paused" ||
        (run.state === "waiting-for-input" && !needsAttention(run)),
    ),
    queued: runs.filter((run) => run.state === "queued"),
    runners: input.runners,
    doneToday: {
      recent: done.slice(0, DONE_TODAY_LIMIT),
      total: done.length,
    },
    endedRecently: input.endedRecently.toSorted((a, b) => endedTime(b) - endedTime(a)),
  };
}

function groupRank(run: HomeRun): number {
  const kind = todoGroupOf(run);
  return kind === null ? TODO_GROUPS.length : TODO_GROUPS.indexOf(kind);
}

function endedTime(run: HomeRun): number {
  return run.state === "ended" ? Date.parse(run.endedAt) : 0;
}

export type TodoTag =
  | "question"
  | "permission"
  | "human-check"
  | "waiting-for-input"
  | "disconnected"
  | "failed"
  | "needs-check";

export function todoTagOf(run: HomeRun): TodoTag | null {
  switch (run.state) {
    case "waiting-for-input":
      if (run.input === null) return "waiting-for-input";
      return operatorHandled(run.input) ? null : run.input.kind;
    case "disconnected":
      return "disconnected";
    case "ended":
      if (!isOpenFailed(run)) return null;
      return run.summary === "needs-check" ? "needs-check" : "failed";
    case "queued":
    case "running":
    case "paused":
      return null;
  }
}

export interface DashboardBoard {
  queued: HomeRun[];
  running: { todo: HomeRun[]; rest: HomeRun[] };
  done: { todo: HomeRun[]; rest: HomeRun[] };
}

export function dashboardBoard(page: HomePage): DashboardBoard {
  const todo = page.attention.map(({ run }) => run);
  const tagged = new Set(todo.map((run) => run.id));
  return {
    queued: page.queued,
    running: {
      todo: todo.filter((run) => run.state !== "ended"),
      rest: page.running,
    },
    done: {
      todo: todo
        .filter((run) => run.state === "ended")
        .toSorted((a, b) => groupRank(a) - groupRank(b)),
      rest: page.endedRecently.filter((run) => !tagged.has(run.id)),
    },
  };
}

function urgency(run: HomeRun): number {
  switch (run.state) {
    case "waiting-for-input":
      return 0;
    case "disconnected":
      return 1;
    case "ended":
    case "queued":
    case "running":
    case "paused":
      return 2;
  }
}

export function hasPendingControl(page: Pick<HomePage, "running">): boolean {
  return page.running.some((run) => run.control?.status === "pending");
}
