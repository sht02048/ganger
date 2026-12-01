import type { HomePullRequest, HomeRun } from "@ganger/app/home/model";
import type { PrDotState } from "@ganger/ui";
import type { SheetMode } from "./run-card";

export type SheetTab = "run" | "question" | "pr";

export type QuestionTabDot = "answer" | "check";

export type PrDotReason = "problem" | "ok" | "pending" | "behind" | "merged" | "closed";

export interface PrTabDot {
  state: PrDotState;
  reason: PrDotReason;
}

export function showsPrTab(run: HomeRun): boolean {
  return run.state !== "queued";
}

export function showsQuestionTab(run: HomeRun): boolean {
  return showsPrTab(run);
}

export function sheetTabs(run: HomeRun): SheetTab[] {
  return run.state === "queued" ? ["run"] : ["run", "question", "pr"];
}

export function hadInput(run: HomeRun): boolean {
  if (run.hadInput === true) return true;
  if (run.state === "waiting-for-input" && run.input !== null) return true;
  return (run.lastAnswer ?? null) !== null;
}

export function questionTabDot(run: HomeRun): QuestionTabDot | null {
  if (run.state !== "waiting-for-input" || run.input === null) return null;
  const input = run.input;
  switch (input.kind) {
    case "question":
      return input.answered ? null : "answer";
    case "permission":
      return input.denied ? null : "answer";
    case "human-check":
      return input.answered ? null : "check";
  }
}

export function prCiFailed(pr: HomePullRequest): boolean {
  return pr.signals?.ciFailed ?? false;
}

export function prHasProblem(pr: HomePullRequest | null): boolean {
  if (pr === null || pr.state !== "open") return false;
  return prCiFailed(pr) || pr.signals?.conflict === true;
}

function hasTodo(run: HomeRun): boolean {
  return run.state === "waiting-for-input" || run.state === "paused";
}

export function initialSheetTab(run: HomeRun, mode: SheetMode): SheetTab {
  if (mode === "answer" && showsQuestionTab(run)) return "question";
  if (mode === "answer" || hasTodo(run)) return "run";
  if (run.state === "ended" && prHasProblem(run.pullRequest)) return "pr";
  return "run";
}

export function prTabDot(pr: HomePullRequest): PrTabDot | null {
  switch (pr.state) {
    case "merged":
      return { state: "merged", reason: "merged" };
    case "closed":
      return { state: "closed", reason: "closed" };
    case "open":
      break;
  }
  if (prHasProblem(pr)) return { state: "problem", reason: "problem" };
  if (pr.ci === "pending") return { state: "waiting", reason: "pending" };
  const behindBy = pr.signals?.behindBy ?? null;
  if (behindBy !== null && behindBy > 0) return { state: "waiting", reason: "behind" };
  const ciClear = pr.ci === "success" || pr.ci === "none";
  if (ciClear && pr.signals?.conflict === false && behindBy === 0)
    return { state: "clear", reason: "ok" };
  return null;
}
