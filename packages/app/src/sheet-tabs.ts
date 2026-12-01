export type SheetTab = "run" | "question" | "pr";

export type SheetOpenMode = "summary" | "answer";

export type QuestionTabDot = "answer" | "check";

export type SheetWaitingInput =
  | { kind: "question" | "human-check"; answered: boolean }
  | { kind: "permission"; denied: boolean }
  | { kind: "unknown" };

export function sheetTabs(state: string): SheetTab[] {
  return state === "queued" ? ["run"] : ["run", "question", "pr"];
}

export function questionTabDot(input: SheetWaitingInput | null): QuestionTabDot | null {
  if (input === null) return null;
  switch (input.kind) {
    case "question":
      return input.answered ? null : "answer";
    case "human-check":
      return input.answered ? null : "check";
    case "permission":
      return input.denied ? null : "answer";
    case "unknown":
      return null;
  }
}

export function opensAnswer(input: SheetWaitingInput | null): boolean {
  return questionTabDot(input) !== null;
}

export function initialSheetTab(state: string, mode: SheetOpenMode, prProblem: boolean): SheetTab {
  if (mode === "answer" && state !== "queued") return "question";
  if (state === "waiting-for-input" || state === "paused") return "run";
  if (state === "ended" && prProblem) return "pr";
  return "run";
}
