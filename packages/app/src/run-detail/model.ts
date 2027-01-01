import type {
  AgentMessageFailure,
  AgentResult,
  ContinuationPlace,
  PauseSource,
  PrReadError,
  PrState,
  QuestionKind,
  RevivalSignal,
  RunId,
  RunKind,
  RunnerId,
  RunState,
  SummaryOutcome,
  SwarmLimits,
  TeamName,
} from "@ganger/core";
import type { McpActionOutcome } from "@ganger/db";
import type { HomeLastAnswer, InputWait, TodoClearedBy } from "../home/model.js";
import type { PrSignalsView } from "../pr-signals-view.js";
import type { RunControlView } from "../run-control-view.js";
import type { QueuedReason } from "../runs/model.js";
import type { PrReadDiagnosis } from "../pr-read-diagnosis.js";

export type CiView = "success" | "failure" | "pending" | "none" | "unavailable" | "unknown";

export const TIMELINE_SIDES = ["agent", "operator", "axis"] as const;
export type TimelineSide = (typeof TIMELINE_SIDES)[number];

export type TimelineFact = { at: string } & (
  | { kind: "assigned" | "started" | "waiting-for-input" | "resumed" }
  | { kind: "paused"; lastLine?: string }
  | { kind: "unpaused" }
  | { kind: "unreachable" | "disconnected" | "reconnected" | "checking-agent" }
  | { kind: "question"; body: string; fullBody: string; choices: string[]; chosen: string | null }
  | { kind: "human-check" | "permission"; body: string }
  | { kind: "answer"; body: string; askedAt: string }
  | { kind: "denied"; body: string }
  | { kind: "report"; body: string }
  | { kind: "cancel-requested" }
  | { kind: "operator-message"; body: string; delivery: AgentMessageDelivery }
  | { kind: "ended"; agentResult: AgentResult; lastLine?: string }
  | { kind: "closed"; agentResult: AgentResult }
  | { kind: "revived"; signal: RevivalSignal }
  | { kind: "late-signal"; signal: RevivalSignal; fromNumber: number }
  | { kind: "later-pr"; state: "merged" | "closed" }
  | { kind: "pr-opened" | "merged"; displayId: string }
  | { kind: "continued"; body: string; answers: ContinueAnswer | null }
  | {
      kind: "mcp";
      client: string;
      tool: string;
      outcome: McpActionOutcome;
      reason: string | null;
    }
);

export interface ContinueAnswer {
  kind: QuestionKind;
  askedAt: string;
}

export type TimelineEvent = TimelineFact & { side: TimelineSide };

export function timelineSideOf(kind: TimelineFact["kind"]): TimelineSide {
  switch (kind) {
    case "question":
    case "human-check":
    case "permission":
    case "report":
      return "agent";
    case "answer":
    case "denied":
    case "operator-message":
    case "mcp":
    case "continued":
      return "operator";
    case "assigned":
    case "started":
    case "waiting-for-input":
    case "resumed":
    case "paused":
    case "unpaused":
    case "unreachable":
    case "disconnected":
    case "reconnected":
    case "checking-agent":
    case "cancel-requested":
    case "ended":
    case "closed":
    case "revived":
    case "late-signal":
    case "later-pr":
    case "pr-opened":
    case "merged":
      return "axis";
  }
}

export function exchangeCountOf(timeline: ReadonlyArray<TimelineEvent>): number {
  return timeline.filter((event) => event.side !== "axis").length;
}

export type AgentMessageDelivery =
  | { status: "sending" | "after-resume" | "after-reconnect" | "stopping-follow-up" | "sent" }
  | { status: "failed"; reason: AgentMessageFailure | "unknown" };

export interface AgentMessageView {
  accepting: boolean;
  latest: AgentMessageDelivery | null;
}

export type PendingInput = InputWait | { kind: "unknown" };

export type LogTailView =
  | { kind: "none" }
  | { kind: "stored"; lines: string[] }
  | { kind: "pending" }
  | { kind: "done"; lines: string[]; at: string }
  | { kind: "failed"; error: string; at: string };

export type RunDetailStatus =
  | { state: "queued"; queuedReason: QueuedReason }
  | { state: "running" }
  | {
      state: "paused";
      pausedSince: string | null;
      pauseSource: PauseSource;
      lastOutput: string[] | null;
    }
  | {
      state: "waiting-for-input";
      input: PendingInput;
      inputSince: string | null;
    }
  | {
      state: "disconnected";
      unreachableSince: string | null;
      paused: boolean;
    }
  | {
      state: "ended";
      agentResult: AgentResult;
      prState: PrState;
      prReadError: PrReadError | null;
      prReadDiagnosis?: PrReadDiagnosis | null;
      summary: SummaryOutcome;
      todoCleared?: TodoClearedBy | null;
      keptWorktree: KeptWorktree | null;
      laterPrState: { state: "merged" | "closed"; at: string } | null;
    };

export const KEPT_WORKTREE_REASONS = [
  "no-pr",
  "uncommitted-changes",
  "unpushed-commits",
  "check-failed",
  "runner-disconnected",
  "runner-unreached",
] as const;
export type KeptWorktreeReason = (typeof KEPT_WORKTREE_REASONS)[number];

export interface KeptWorktree {
  reason: KeptWorktreeReason;
  removing: boolean;
}

export type OtherRun = { id: string; assignedAt: string } & (
  | { state: Exclude<RunState, "ended"> }
  | {
      state: "ended";
      summary: SummaryOutcome;
    }
);

export interface RunLink {
  id: RunId;
  number: number;
}

export interface ChainRun {
  id: RunId;
  number: number;
  continued: boolean;
  assignedAt: string;
  startedAt: string | null;
  endedAt: string | null;
  waitMs: number;
  executionMs: number | null;
  state: RunState;
  agentResult: AgentResult | null;
  summary: SummaryOutcome | null;
  timeline: TimelineEvent[];
}

export interface ChainPullRequest {
  runId: RunId;
  displayId: string;
  url: string;
  ci: CiView;
  signals: PrSignalsView | null;
  state: PrState | null;
}

export interface RunChain {
  runs: ChainRun[];
  executionMs: number;
  exchangeCount: number;
  pullRequest: ChainPullRequest | null;
}

export interface ContinueOffer {
  sourceNumber: number;
  nextNumber: number;
  runnerName: string | null;
  place: "same-worktree" | "recreated";
  hasReport: boolean;
  hasWorkspaceBrief: boolean;
  agent: "gone" | "alive" | "unknown" | "checking";
  agentStopRequested: boolean;
}

export interface RunDetailTeam {
  name: TeamName;
  repo: string;
  baseBranch: string | null;
  limits: SwarmLimits;
  pullRequests: Array<{ url: string; displayId: string }>;
}

export interface RunDetail {
  id: string;
  kind?: RunKind;
  team?: RunDetailTeam | null;
  now: string;
  ticketId: string;
  ticketKey: string;
  ticketTitle: string | null;
  trackerProject: string;
  workspace: { id: string; name: string };
  branch: string | null;
  worktree: string | null;
  runner: { id: RunnerId; name: string; online: boolean } | null;
  agent: string;
  model: string | null;
  assignedAt: string;
  startedAt: string | null;
  endedAt: string | null;
  waitMs: number;
  executionMs: number | null;
  status: RunDetailStatus;
  pullRequest: {
    displayId: string;
    url: string;
    ci: CiView;
    signals: PrSignalsView | null;
  } | null;
  report: string | null;
  brief: string | null;
  startError: string | null;
  cancelPending: boolean;
  control: RunControlView | null;
  agentMessage: AgentMessageView;
  timeline: TimelineEvent[];
  exchangeCount: number;
  log: LogTailView;
  otherRuns: OtherRun[];
  continuedFrom: RunLink | null;
  continuedBy: RunLink | null;
  prHandedOver: boolean;
  continuePlace: ContinuationPlace | null;
  continueOffer: ContinueOffer | null;
  lastAnswer: HomeLastAnswer | null;
  chain: RunChain;
}

export type RunDetailPage = { kind: "found"; run: RunDetail } | { kind: "not-found" };

export function canCancel(run: RunDetail): boolean {
  return run.status.state !== "ended";
}
