import { outcomeNeedsOperator } from "@ganger/core";
import { z } from "zod";
import type { WorkspaceChoice } from "../shell/model.js";
import { DEFAULT_STATS_PERIOD_DAYS, STATS_PERIOD_DAYS } from "../stats/model.js";
import { pickConditions } from "./conditions.js";
import type { RunConditions } from "./conditions.js";
import { currentPrState } from "./model.js";
import type { RunCondition, RunView } from "./model.js";
import { DAY_MS, calendarDay } from "../time-zone.js";
import type { AgentResult, SummaryOutcome } from "@ganger/core";

export const RUN_BOARD_DAYS = [1, ...STATS_PERIOD_DAYS] as const;
export type RunBoardDays = (typeof RUN_BOARD_DAYS)[number];
export const runBoardDaysSchema = z.literal(RUN_BOARD_DAYS);
export const DEFAULT_ENDED_DAYS: RunBoardDays = DEFAULT_STATS_PERIOD_DAYS;

export type RunBoardConditions = Omit<RunConditions, "days"> & { days?: RunBoardDays };

export function pickBoardConditions(search: {
  runner?: string | undefined;
  project?: string | undefined;
  agent?: string | undefined;
  days?: RunBoardDays | undefined;
}): RunBoardConditions {
  const { days, ...rest } = search;
  return { ...pickConditions(rest), ...(days === undefined ? {} : { days }) };
}

export const RUN_LIST_VIEWS = ["all", "now", "ended", "problem"] as const;
export type RunListView = (typeof RUN_LIST_VIEWS)[number];
export const DEFAULT_RUN_LIST_VIEW: RunListView = "all";
export const runListViewSearchSchema = z.enum([...RUN_LIST_VIEWS, "review"]);
export type RunListViewSearch = z.infer<typeof runListViewSearchSchema>;

export function runListViewOf(value: RunListViewSearch | undefined): RunListView {
  if (value === undefined) return DEFAULT_RUN_LIST_VIEW;
  return value === "review" ? "problem" : value;
}

export type WaitingFor = "question" | "permission" | "human-check";

export type HandledInput = "answered" | "denied";

export type BoardRun = RunView & {
  runnerId: string | null;
  waitingFor: WaitingFor | null;
  waitingMs: number | null;
  handledInput: HandledInput | null;
};

export interface RunnerChoice {
  id: string;
  name: string;
}

export type RunListCounts = Record<RunListView, number>;

export interface ProblemKinds {
  failed: number;
  needsCheck: number;
  canceled: number;
  ciFailed: number;
}

export interface RunsSummary {
  ended: number;
  merged: number;
  problem: number;
  problemKinds: ProblemKinds;
  medianWorkedMs: number | null;
}

export type RunGroup =
  | { kind: "live" | "queued"; count: number; runs: BoardRun[] }
  | {
      kind: "day";
      day: number;
      relative: "today" | "yesterday" | null;
      count: number;
      runs: BoardRun[];
    };

export interface RunsBoardPage {
  workspace: WorkspaceChoice;
  view: RunListView;
  groups: RunGroup[];
  counts: RunListCounts;
  summary: RunsSummary;
  days: RunBoardDays;
  shownEnded: number;
  moreEnded: boolean;
  runners: RunnerChoice[];
  conditions: RunCondition[];
}

export type RunWord =
  | "running"
  | "question"
  | "permission"
  | "human-check"
  | "answer-sent"
  | "permission-denied"
  | "cancelling"
  | "paused"
  | "disconnected"
  | "queued";

export function isCancelling(run: BoardRun): boolean {
  return run.state !== "ended" && run.cancelling;
}

export function runWord(run: Exclude<BoardRun, { state: "ended" }>): RunWord {
  if (run.cancelling) return "cancelling";
  switch (run.state) {
    case "running":
    case "paused":
    case "disconnected":
    case "queued":
      return run.state;
    case "waiting-for-input":
      if (run.handledInput === "answered") return "answer-sent";
      if (run.handledInput === "denied") return "permission-denied";
      return run.waitingFor ?? "question";
  }
}

export function isPrCiFailed(run: BoardRun): boolean {
  if (run.state !== "ended" || run.pullRequest === null) return false;
  if (currentPrState(run) === "merged") return false;
  return run.pullRequest.ci === "failure" || run.pullRequest.signals?.ciFailed === true;
}

export function isProblemRun(run: BoardRun): boolean {
  if (run.state !== "ended") return false;
  return outcomeNeedsOperator(run.summary) || run.summary === "canceled" || isPrCiFailed(run);
}

export type EndedPrResult = "merged" | "open" | "closed" | "ci-failed" | "unknown";

export type EndedResult =
  | { kind: "agent"; agentResult: AgentResult }
  | { kind: "no-pr" }
  | { kind: "pr"; pr: string; result: EndedPrResult };

export function endedResultOf(run: Extract<BoardRun, { state: "ended" }>): EndedResult {
  if (run.summary !== "succeeded") return { kind: "agent", agentResult: run.agentResult };
  const pr = run.pullRequest;
  if (pr === null || pr.displayId === "") return { kind: "no-pr" };
  if (isPrCiFailed(run)) return { kind: "pr", pr: pr.displayId, result: "ci-failed" };
  const state = currentPrState(run);
  return { kind: "pr", pr: pr.displayId, result: state === "none" ? "unknown" : state };
}

export function medianOf(values: ReadonlyArray<number>): number | null {
  const sorted = values.toSorted((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  const upper = sorted[middle];
  if (upper === undefined) return null;
  if (sorted.length % 2 === 1) return upper;
  const lower = sorted[middle - 1] ?? upper;
  return Math.round((lower + upper) / 2);
}

function summaryOf(run: BoardRun): SummaryOutcome | null {
  return run.state === "ended" ? run.summary : null;
}

export function problemKindsOf(ended: ReadonlyArray<BoardRun>): ProblemKinds {
  const problems = ended.filter(isProblemRun);
  return {
    failed: problems.filter((run) => summaryOf(run) === "failed").length,
    needsCheck: problems.filter((run) => summaryOf(run) === "needs-check").length,
    canceled: problems.filter((run) => summaryOf(run) === "canceled").length,
    ciFailed: problems.filter((run) => summaryOf(run) === "succeeded").length,
  };
}

export function summarizeEnded(ended: ReadonlyArray<BoardRun>): RunsSummary {
  const finished = ended.filter((run) => run.state === "ended");
  return {
    ended: finished.length,
    merged: finished.filter((run) => run.pullRequest !== null && currentPrState(run) === "merged")
      .length,
    problem: finished.filter(isProblemRun).length,
    problemKinds: problemKindsOf(finished),
    medianWorkedMs: medianOf(
      finished.flatMap((run) => (run.executionMs === null ? [] : [run.executionMs])),
    ),
  };
}

export function isLive(run: BoardRun): boolean {
  return run.state !== "ended" && run.state !== "queued";
}

export function queuedOrder(runs: ReadonlyArray<BoardRun>): BoardRun[] {
  return runs
    .filter((run) => run.state === "queued")
    .toSorted((a, b) => Number(isCancelling(a)) - Number(isCancelling(b)) || b.waitMs - a.waitMs);
}

export function endedDayOf(run: BoardRun, timeZone: string): number | null {
  return run.state === "ended" ? calendarDay(new Date(run.endedAt), timeZone) : null;
}

export function dayGroups(
  shown: ReadonlyArray<BoardRun>,
  all: ReadonlyArray<BoardRun>,
  now: Date,
  timeZone: string,
): RunGroup[] {
  const today = calendarDay(now, timeZone);
  const totals = new Map<number, number>();
  for (const run of all) {
    const day = endedDayOf(run, timeZone);
    if (day !== null) totals.set(day, (totals.get(day) ?? 0) + 1);
  }
  const groups = new Map<number, BoardRun[]>();
  for (const run of shown) {
    const day = endedDayOf(run, timeZone);
    if (day !== null) groups.set(day, [...(groups.get(day) ?? []), run]);
  }
  return [...groups.entries()]
    .toSorted(([a], [b]) => b - a)
    .map(([day, runs]) => ({
      kind: "day",
      day,
      relative: day === today ? "today" : day === today - DAY_MS ? "yesterday" : null,
      count: totals.get(day) ?? runs.length,
      runs,
    }));
}
