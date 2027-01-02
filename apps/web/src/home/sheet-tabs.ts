import type { HomePullRequest, HomeRun } from "@ganger/app/home/model";
import {
  initialSheetTab as sharedInitialTab,
  opensAnswer as sharedOpensAnswer,
  questionTabDot as sharedQuestionDot,
  sheetTabs as sharedSheetTabs,
} from "@ganger/app/sheet-tabs";
import type { QuestionTabDot, SheetTab as SharedSheetTab } from "@ganger/app/sheet-tabs";
import type { PrDotState } from "@ganger/ui";
import type { SheetMode } from "./run-card";

export type { QuestionTabDot };

export type SheetTab = SharedSheetTab | "team" | "board";

export const TEAM_SHEET_TABS = ["team", "board", "pr"] as const satisfies ReadonlyArray<SheetTab>;

export type PrDotReason = "problem" | "ok" | "pending" | "behind" | "merged" | "closed";

export interface PrTabDot {
  state: PrDotState;
  reason: PrDotReason;
}

export function showsPrTab(run: HomeRun): boolean {
  return run.state !== "queued";
}

export function sheetTabs(run: HomeRun): SheetTab[] {
  return sharedSheetTabs(run.state);
}

export function showsTeam(run: HomeRun): boolean {
  return run.kind === "swarm" && run.state !== "queued";
}

export function hadInput(run: HomeRun): boolean {
  if (run.hadInput === true) return true;
  if (run.state === "waiting-for-input" && run.input !== null) return true;
  return (run.lastAnswer ?? null) !== null;
}

export function questionTabDot(run: HomeRun): QuestionTabDot | null {
  return run.state === "waiting-for-input" ? sharedQuestionDot(run.input) : null;
}

export function opensAnswer(run: HomeRun): boolean {
  return run.state === "waiting-for-input" && sharedOpensAnswer(run.input);
}

export function prCiFailed(pr: HomePullRequest): boolean {
  return pr.signals?.ciFailed ?? false;
}

export function prHasProblem(pr: HomePullRequest | null): boolean {
  if (pr === null || pr.state !== "open") return false;
  return prCiFailed(pr) || pr.signals?.conflict === true;
}

export function runHasPrProblem(run: HomeRun): boolean {
  return (
    prHasProblem(run.pullRequest) ||
    (run.teamPullRequests ?? []).some(({ pullRequest }) => prHasProblem(pullRequest))
  );
}

export function initialSheetTab(run: HomeRun, mode: SheetMode): SheetTab {
  return sharedInitialTab(run.state, mode, runHasPrProblem(run));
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
