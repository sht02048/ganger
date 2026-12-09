import type { CompletionReport, RunnerErrorDetail, RunProgress } from "./adapters.js";
import type { PermissionRequestId, QuestionId } from "./ids.js";
import type { AgentResult, RunState } from "./run.js";

export const DISCONNECT_AFTER_MS = 5 * 60 * 1000;
export const ENDING_SIGNAL_GRACE_MS = 5 * 60 * 1000;

export interface TimeoutDecision {
  agentResult: Extract<
    AgentResult,
    "timed-out" | "stopped-waiting-for-input" | "runner-disconnected" | "canceled"
  >;
  stopAgent: boolean;
  runnerUnreached: boolean;
}

export function countedRunMs(input: {
  startedAt: Date;
  now: Date;
  pausedMs: number;
  pausedSince: Date | null;
}): number {
  const currentPauseMs =
    input.pausedSince === null ? 0 : Math.max(0, input.now.getTime() - input.pausedSince.getTime());
  return input.now.getTime() - input.startedAt.getTime() - input.pausedMs - currentPauseMs;
}

export function decideTimeout(input: {
  state: RunState;
  startedAt: Date;
  now: Date;
  maxRunMs: number;
  pausedMs: number;
  pausedSince: Date | null;
  cancelRequested: boolean;
}): TimeoutDecision | null {
  const counted = countedRunMs(input);
  if (counted < input.maxRunMs) return null;
  switch (input.state) {
    case "running":
    case "waiting-for-input":
      return {
        agentResult: input.cancelRequested
          ? "canceled"
          : input.state === "running"
            ? "timed-out"
            : "stopped-waiting-for-input",
        stopAgent: true,
        runnerUnreached: false,
      };
    case "disconnected":
      return input.cancelRequested
        ? { agentResult: "canceled", stopAgent: false, runnerUnreached: true }
        : { agentResult: "runner-disconnected", stopAgent: false, runnerUnreached: false };
    case "queued":
    case "paused":
    case "ended":
      return null;
  }
}

export function decideConnection(input: {
  state: RunState;
  unreachableSince: Date | null;
  now: Date;
}): "disconnect" | "keep-watching" {
  if (
    input.state !== "running" &&
    input.state !== "waiting-for-input" &&
    input.state !== "paused"
  ) {
    return "keep-watching";
  }
  if (input.unreachableSince === null) return "keep-watching";
  const failingMs = input.now.getTime() - input.unreachableSince.getTime();
  return failingMs >= DISCONNECT_AFTER_MS ? "disconnect" : "keep-watching";
}

export function decideEndingSignal(input: { signalSince: Date; now: Date }): "end" | "wait" {
  const seenMs = input.now.getTime() - input.signalSince.getTime();
  return seenMs >= ENDING_SIGNAL_GRACE_MS ? "end" : "wait";
}

export const REVIVE_WINDOW_MS = 30 * 60 * 1000;

export const REVIVAL_SIGNALS = ["report", "question", "permission", "human-check", "live"] as const;
export type RevivalSignal = (typeof REVIVAL_SIGNALS)[number];

export function withinReviveWindow(input: {
  agentResult: AgentResult;
  endedAt: Date;
  now: Date;
}): boolean {
  return (
    input.agentResult === "ended-without-report" &&
    input.now.getTime() - input.endedAt.getTime() < REVIVE_WINDOW_MS
  );
}

export type RevivalDecision =
  | { kind: "revive"; signal: RevivalSignal }
  | { kind: "late-signal"; signal: RevivalSignal }
  | null;

export function decideRevival(input: {
  progress: RunProgress;
  endedAt: Date;
  now: Date;
  newerRun: boolean;
  handled: { answered: ReadonlySet<QuestionId>; denied: ReadonlySet<PermissionRequestId> };
}): RevivalDecision {
  if (
    !withinReviveWindow({
      agentResult: "ended-without-report",
      endedAt: input.endedAt,
      now: input.now,
    })
  ) {
    return null;
  }
  const signal = revivalSignalOf(input.progress, input.handled);
  if (signal === null) return null;
  return { kind: input.newerRun ? "late-signal" : "revive", signal };
}

function revivalSignalOf(
  progress: RunProgress,
  handled: { answered: ReadonlySet<QuestionId>; denied: ReadonlySet<PermissionRequestId> },
): RevivalSignal | null {
  switch (progress.kind) {
    case "reported":
      return "report";
    case "active": {
      if (progress.permissionWaits.some((wait) => !handled.denied.has(wait.id))) {
        return "permission";
      }
      const open = progress.questions.filter((question) => !handled.answered.has(question.id));
      if (open.some((question) => question.kind === "human-check")) return "human-check";
      if (open.length > 0) return "question";
      return progress.liveness === "live" ? "live" : null;
    }
    case "ended-without-report":
    case "worktree-gone":
      return null;
  }
}

export type ProgressResolution =
  | { kind: "continue"; state: "running" }
  | {
      kind: "continue";
      state: "waiting-for-input";
      questions: ReadonlyArray<QuestionId>;
      permissionWaits: ReadonlyArray<PermissionRequestId>;
    }
  | {
      kind: "end";
      agentResult: Extract<
        AgentResult,
        "reported-success" | "reported-failure" | "ended-without-report" | "worktree-missing"
      >;
      report: CompletionReport | null;
    };

export function resolveRunProgress(
  progress: RunProgress,
  handled: {
    answered: ReadonlySet<QuestionId>;
    denied: ReadonlySet<PermissionRequestId>;
  },
): ProgressResolution {
  switch (progress.kind) {
    case "active": {
      const questions = progress.questions
        .map((q) => q.id)
        .filter((id) => !handled.answered.has(id));
      const permissionWaits = progress.permissionWaits
        .map((p) => p.id)
        .filter((id) => !handled.denied.has(id));
      if (questions.length === 0 && permissionWaits.length === 0) {
        return { kind: "continue", state: "running" };
      }
      return { kind: "continue", state: "waiting-for-input", questions, permissionWaits };
    }
    case "reported":
      return {
        kind: "end",
        agentResult:
          progress.report.outcome === "succeeded" ? "reported-success" : "reported-failure",
        report: progress.report,
      };
    case "ended-without-report":
      return { kind: "end", agentResult: "ended-without-report", report: null };
    case "worktree-gone":
      return { kind: "end", agentResult: "worktree-missing", report: null };
  }
}

export const MAX_START_RETRIES = 3;

export type StartFailureDecision =
  | { action: "wait-like-offline" | "find-then-retry" | "recreate-mailbox" }
  | { action: "retry" | "could-not-start"; failures: number };

export function decideStartFailure(
  error: RunnerErrorDetail,
  previousFailures: number,
): StartFailureDecision {
  switch (error.kind) {
    case "unreachable":
    case "not-ready":
    case "not-installed":
      return { action: "wait-like-offline" };
    case "start-outcome-unknown":
      return { action: "find-then-retry" };
    case "mailbox-missing":
      return { action: "recreate-mailbox" };
    case "malformed-output":
    case "runner-error": {
      const failures = previousFailures + 1;
      return { action: failures > MAX_START_RETRIES ? "could-not-start" : "retry", failures };
    }
  }
}

export interface RunDurations {
  leadTimeMs: number | null;
  waitMs: number | null;
  executionMs: number | null;
}

export function runDurations(input: {
  assignedAt: Date;
  startedAt: Date | null;
  endedAt: Date | null;
  now?: Date;
}): RunDurations {
  const { assignedAt, startedAt, endedAt, now } = input;
  const between = (from: Date, to: Date | null | undefined): number | null =>
    to === null || to === undefined ? null : to.getTime() - from.getTime();

  if (startedAt === null && endedAt !== null) {
    const waited = between(assignedAt, endedAt);
    return { leadTimeMs: waited, waitMs: waited, executionMs: 0 };
  }
  return {
    leadTimeMs: between(assignedAt, endedAt),
    waitMs: between(assignedAt, startedAt ?? now),
    executionMs: startedAt === null ? null : between(startedAt, endedAt ?? now),
  };
}
