import { toRunId } from "@ganger/core";
import type { PermissionRequestId, QuestionId, RunId } from "@ganger/core";
import { getRun, listRunPermissionWaits, listRunQuestions } from "@ganger/db";
import type { Database, StoredPermissionWait, StoredRunQuestion } from "@ganger/db";
import { z } from "zod";
import { paragraphsOf, questionSummary, readQuestion, sentAnswerOf } from "../question.js";
import { HUMAN_CHECK_ANSWER_WORDS, HUMAN_CHECK_DECISIONS } from "./actions.js";
import type { HumanCheckDecision } from "./actions.js";

interface InputHistoryBase {
  handledAt: string;
  handledAgoMs: number;
}

export interface QuestionHistoryItem extends InputHistoryBase {
  kind: "question";
  id: QuestionId;
  title: string;
  choices: string[];
  picked: string | null;
  written: string | null;
  note: string | null;
}

export interface HumanCheckHistoryItem extends InputHistoryBase {
  kind: "human-check";
  id: QuestionId;
  title: string;
  body: string;
  decision: HumanCheckDecision | null;
  answer: string;
  note: string | null;
}

export interface PermissionHistoryItem extends InputHistoryBase {
  kind: "permission";
  id: PermissionRequestId;
  detail: string;
  outcome: "denied" | "allowed-on-runner";
  denyReason: string | null;
}

export type InputHistoryItem = QuestionHistoryItem | HumanCheckHistoryItem | PermissionHistoryItem;

export const runInputHistoryInput = z.object({
  runId: z.string().min(1).max(200).transform(toRunId),
});

export function loadRunInputHistory(
  db: Database,
  runId: RunId,
  now: Date,
): InputHistoryItem[] | null {
  if (getRun(db, runId) === null) return null;
  const items: Array<{ at: Date; item: InputHistoryItem }> = [];
  for (const question of listRunQuestions(db, runId)) {
    const answer = question.answer;
    if (answer === null || answer.sentAt === null) continue;
    items.push({ at: answer.answeredAt, item: questionItem(question, answer, now) });
  }
  for (const wait of listRunPermissionWaits(db, runId)) {
    const item = permissionItem(wait, now);
    if (item !== null) items.push(item);
  }
  return items
    .toSorted((a, b) => b.at.getTime() - a.at.getTime() || b.item.id.localeCompare(a.item.id))
    .map(({ item }) => item);
}

function handledOf(at: Date, now: Date): Pick<InputHistoryBase, "handledAt" | "handledAgoMs"> {
  return {
    handledAt: at.toISOString(),
    handledAgoMs: Math.max(0, now.getTime() - at.getTime()),
  };
}

function questionItem(
  question: StoredRunQuestion,
  answer: NonNullable<StoredRunQuestion["answer"]>,
  now: Date,
): InputHistoryItem {
  const base = { id: question.id, ...handledOf(answer.answeredAt, now) };
  if (question.kind === "human-check")
    return {
      kind: "human-check",
      ...base,
      title: paragraphsOf(question.body)[0] ?? question.body,
      body: question.body,
      ...humanCheckAnswerOf(answer.text),
    };
  const { choices } = readQuestion(question.body, question.options);
  const sent = sentAnswerOf(answer.text, choices);
  const matched = choices.some(
    (choice) => answer.text === choice.answer || answer.text.startsWith(`${choice.answer}\n\n`),
  );
  return {
    kind: "question",
    ...base,
    title: questionSummary(question.body, question.options),
    choices: choices.map((choice) => choice.text),
    picked: matched ? sent.answer : null,
    written: matched ? null : answer.text,
    note: matched ? sent.note : null,
  };
}

function humanCheckAnswerOf(
  text: string,
): Pick<HumanCheckHistoryItem, "decision" | "answer" | "note"> {
  for (const decision of HUMAN_CHECK_DECISIONS) {
    const words = HUMAN_CHECK_ANSWER_WORDS[decision];
    if (text === words) return { decision, answer: words, note: null };
    if (text.startsWith(`${words}\n\n`))
      return {
        decision,
        answer: words,
        note: text.slice(words.length).trim() || null,
      };
  }
  return { decision: null, answer: text, note: null };
}

function permissionItem(
  wait: StoredPermissionWait,
  now: Date,
): { at: Date; item: PermissionHistoryItem } | null {
  if (wait.denial !== null && wait.denial.sentAt !== null) {
    return {
      at: wait.denial.deniedAt,
      item: {
        kind: "permission",
        id: wait.id,
        ...handledOf(wait.denial.deniedAt, now),
        detail: wait.detail,
        outcome: "denied",
        denyReason: wait.denial.reason.trim() || null,
      },
    };
  }
  if (wait.resolvedAt === null) return null;
  return {
    at: wait.resolvedAt,
    item: {
      kind: "permission",
      id: wait.id,
      ...handledOf(wait.resolvedAt, now),
      detail: wait.detail,
      outcome: "allowed-on-runner",
      denyReason: null,
    },
  };
}
