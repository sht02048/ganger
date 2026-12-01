export type AnswerPick = { kind: "choice"; index: number } | { kind: "other" } | null;

export interface AnswerDraft {
  pick: AnswerPick;
  otherText: string;
}

export const emptyDraft: AnswerDraft = { pick: null, otherText: "" };

export function pickChoice(draft: AnswerDraft, index: number): AnswerDraft {
  return { ...draft, pick: { kind: "choice", index } };
}

export function pickOther(draft: AnswerDraft): AnswerDraft {
  return { ...draft, pick: { kind: "other" } };
}

export function writeOther(draft: AnswerDraft, otherText: string): AnswerDraft {
  return { pick: { kind: "other" }, otherText };
}

export function answerToSend(choices: ReadonlyArray<string>, draft: AnswerDraft): string | null {
  const { pick } = draft;
  if (pick === null) return null;
  if (pick.kind === "other") {
    const text = draft.otherText.trim();
    return text === "" ? null : text;
  }
  return choices[pick.index] ?? null;
}

export interface DecisionDraft {
  pick: AnswerPick;
  note: string;
}

export function decisionDraft(recommended: number | null): DecisionDraft {
  return { pick: recommended === null ? null : { kind: "choice", index: recommended }, note: "" };
}

export function decisionAnswer(
  choices: ReadonlyArray<string>,
  draft: DecisionDraft,
): string | null {
  const { pick } = draft;
  const note = draft.note.trim();
  if (pick === null) return null;
  if (pick.kind === "other") return note === "" ? null : note;
  const choice = choices[pick.index];
  if (choice === undefined) return null;
  return note === "" ? choice : `${choice}\n\n${note}`;
}
