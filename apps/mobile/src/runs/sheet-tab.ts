import { initialSheetTab, opensAnswer } from "@ganger/app/sheet-tabs";
import type { SheetOpenMode, SheetTab } from "@ganger/app/sheet-tabs";

import type { DashboardRun } from "../dashboard/model";

export function prProblemOf(run: DashboardRun): boolean {
  const pr = run.pullRequest;
  if (pr === null) return false;
  if (run.state === "ended" && (run.prState === "merged" || run.prState === "closed")) return false;
  return pr.problems.some((problem) => problem.kind === "ci-failed" || problem.kind === "conflict");
}

export function sheetTabFor(run: DashboardRun, mode: SheetOpenMode): SheetTab {
  return initialSheetTab(run.state, mode, prProblemOf(run));
}

export function waitsForAnswer(run: DashboardRun): boolean {
  return run.state === "waiting-for-input" && opensAnswer(run.input);
}

export function openedTabFor(run: DashboardRun): SheetTab {
  return sheetTabFor(run, waitsForAnswer(run) ? "answer" : "summary");
}
