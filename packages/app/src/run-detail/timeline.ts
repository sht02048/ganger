import type {
  LateSignal,
  RunRecords,
  RunStateChangeRecord,
  StoredAgentMessage,
  StoredMcpAction,
  StoredPermissionWait,
  StoredRun,
  StoredRunQuestion,
} from "@ganger/db";
import { AGENT_RESULTS, REVIVAL_SIGNALS, isAgentMessageFailure } from "@ganger/core";
import type { AgentResult, RevivalSignal } from "@ganger/core";
import { mcpActionView } from "../mcp/actions.js";
import { readQuestion, sentAnswerOf } from "../question.js";
import { timelineSideOf } from "./model.js";
import type { AgentMessageDelivery, TimelineEvent, TimelineFact } from "./model.js";

export interface TimelineSources {
  run: StoredRun;
  records: RunRecords;
  changes: ReadonlyArray<RunStateChangeRecord>;
  questions: ReadonlyArray<StoredRunQuestion>;
  permissionWaits: ReadonlyArray<StoredPermissionWait>;
  cancelRequestedAt?: Date | null;
  mcpActions?: ReadonlyArray<StoredMcpAction>;
  agentMessages?: ReadonlyArray<{ message: StoredAgentMessage; delivery: AgentMessageDelivery }>;
  continuation?: ReadonlyArray<TimelineFact>;
  lateSignals?: ReadonlyArray<LateSignal>;
}

export type TimelineEntry =
  | { event: TimelineEvent; source: { kind: "question"; question: StoredRunQuestion } }
  | { event: TimelineEvent; source: { kind: "permission"; wait: StoredPermissionWait } }
  | { event: TimelineEvent; source: null };

export function timelineOf(sources: TimelineSources): TimelineEvent[] {
  return timelineEntriesOf(sources).map((entry) => entry.event);
}

export function timelineEntriesOf(sources: TimelineSources): TimelineEntry[] {
  const { run, records, changes, questions, permissionWaits } = sources;
  const entries: TimelineEntry[] = [];
  const plain = (fact: TimelineFact) => entries.push({ event: sided(fact), source: null });
  for (const event of sources.continuation ?? []) plain(event);
  for (const late of sources.lateSignals ?? []) {
    plain({
      kind: "late-signal",
      signal: late.signal,
      fromNumber: late.fromNumber,
      at: late.at.toISOString(),
    });
  }
  for (const { message, delivery } of sources.agentMessages ?? []) {
    plain({
      kind: "operator-message",
      body: message.body,
      delivery,
      at: message.requestedAt.toISOString(),
    });
  }
  for (const action of sources.mcpActions ?? []) {
    const view = mcpActionView(action);
    plain({
      kind: "mcp",
      client: view.client,
      tool: view.tool,
      outcome: view.outcome,
      reason: view.reason,
      at: view.at,
    });
  }
  const report = reportOf(run, records);
  const finalEnd = changes.findLastIndex((change) => change.to === "ended");
  for (const [index, change] of changes.entries()) {
    const event = changeEvent(run, change, index === finalEnd);
    if (event === null) continue;
    if (event.kind === "ended" && report !== null) {
      plain({ kind: "report", body: report, at: event.at });
    }
    plain(event);
  }
  for (const question of questions) {
    const source = { kind: "question" as const, question };
    const at = question.askedAt.toISOString();
    entries.push({
      event: sided(
        question.kind === "question"
          ? {
              kind: "question",
              body: timelineQuestionBody(question),
              fullBody: question.body,
              ...choicesOf(question),
              at,
            }
          : { kind: question.kind, body: question.body, at },
      ),
      source,
    });
    if (question.answer !== null) {
      entries.push({
        event: sided({
          kind: "answer",
          body: question.answer.text,
          askedAt: at,
          at: question.answer.answeredAt.toISOString(),
        }),
        source,
      });
    }
  }
  for (const wait of permissionWaits) {
    const source = { kind: "permission" as const, wait };
    entries.push({
      event: sided({ kind: "permission", body: wait.detail, at: wait.requestedAt.toISOString() }),
      source,
    });
    if (wait.denial !== null) {
      entries.push({
        event: sided({
          kind: "denied",
          body: wait.denial.reason,
          at: wait.denial.deniedAt.toISOString(),
        }),
        source,
      });
    }
  }
  const cancelRequestedAt = sources.cancelRequestedAt ?? null;
  if (cancelRequestedAt !== null) {
    plain({ kind: "cancel-requested", at: cancelRequestedAt.toISOString() });
  }
  if (records.unreachableSince !== null) {
    plain({ kind: "unreachable", at: records.unreachableSince.toISOString() });
  }
  if (records.endingSignalSince !== null) {
    plain({ kind: "checking-agent", at: records.endingSignalSince.toISOString() });
  }
  const pr = records.pullRequest;
  const openedAt = pr?.openedAt ?? null;
  const mergedAt = pr?.mergedAt ?? null;
  if (pr !== null && openedAt !== null) {
    plain({ kind: "pr-opened", displayId: pr.displayId, at: openedAt.toISOString() });
  }
  if (pr !== null && mergedAt !== null) {
    plain({ kind: "merged", displayId: pr.displayId, at: mergedAt.toISOString() });
  }
  if (
    records.laterPrState !== null &&
    (mergedAt === null || records.laterPrState.state !== "merged")
  ) {
    plain({
      kind: "later-pr",
      state: records.laterPrState.state,
      at: records.laterPrState.at.toISOString(),
    });
  }
  const sorted = entries.toSorted((a, b) => Date.parse(a.event.at) - Date.parse(b.event.at));
  return withLastOutput(sorted, stopLineOf(run, records));
}

function sided(fact: TimelineFact): TimelineEvent {
  return { ...fact, side: timelineSideOf(fact.kind) };
}

function reportOf(run: StoredRun, records: RunRecords): string | null {
  if (run.state !== "ended") return null;
  const body = records.reportBody ?? "";
  return body.trim() === "" ? null : body;
}

function choicesOf(question: StoredRunQuestion): { choices: string[]; chosen: string | null } {
  const { choices } = readQuestion(question.body, question.options);
  const texts = choices.map((choice) => choice.text);
  if (question.answer === null) return { choices: texts, chosen: null };
  const sent = sentAnswerOf(question.answer.text, choices).answer;
  return { choices: texts, chosen: texts.includes(sent) ? sent : null };
}

type StopLine = { kind: "paused" | "ended"; line: string } | null;

function stopLineOf(run: StoredRun, records: RunRecords): StopLine {
  const stoppedKind =
    run.state === "ended" && run.agentResult === "stopped-waiting-for-input"
      ? "ended"
      : run.state === "paused" && records.pauseSource === "unreported"
        ? "paused"
        : null;
  if (stoppedKind === null) return null;
  const line = lastAssistantLine(records.lastLog ?? []);
  return line === null ? null : { kind: stoppedKind, line };
}

const ASSISTANT_PREFIX = "[assistant]";

export function lastAssistantLine(lines: ReadonlyArray<string>): string | null {
  for (const line of lines.toReversed()) {
    if (!line.startsWith(ASSISTANT_PREFIX)) continue;
    const text = line.slice(ASSISTANT_PREFIX.length).trim();
    if (text !== "") return text;
  }
  return null;
}

function withLastOutput(entries: TimelineEntry[], stop: StopLine): TimelineEntry[] {
  if (stop === null) return entries;
  const index = entries.findLastIndex((entry) => entry.event.kind === stop.kind);
  if (index === -1) return entries;
  return entries.map((entry, i) =>
    i === index && (entry.event.kind === "paused" || entry.event.kind === "ended")
      ? { ...entry, event: { ...entry.event, lastLine: stop.line } }
      : entry,
  );
}

function timelineQuestionBody(question: StoredRunQuestion): string {
  if (question.kind !== "question" || question.answer === null) return question.body;
  const headline = readQuestion(question.body, question.options).structure?.headline ?? "";
  return headline === "" ? question.body : headline;
}

export function deliveryOf(
  message: StoredAgentMessage,
  run: StoredRun,
  records: RunRecords,
): AgentMessageDelivery {
  if (message.completedAt !== null) {
    if (message.error === null) return { status: "sent" };
    return {
      status: "failed",
      reason: isAgentMessageFailure(message.error) ? message.error : "unknown",
    };
  }
  if (message.followUpRef !== null) return { status: "stopping-follow-up" };
  if (message.sendStartedAt !== null) return { status: "sending" };
  if (run.state === "paused") return { status: "after-resume" };
  if (run.state === "disconnected") {
    return { status: records.pausedSince === null ? "after-reconnect" : "after-resume" };
  }
  return { status: "sending" };
}

function changeEvent(
  run: StoredRun,
  change: RunStateChangeRecord,
  finalEnd: boolean,
): TimelineFact | null {
  const at = change.at.toISOString();
  if (change.from === null) return { kind: "assigned", at };
  switch (change.to) {
    case "queued":
      return null;
    case "running":
      if (change.from === "ended") {
        const signal = revivalSignalOf(change.detail);
        return signal === null ? null : { kind: "revived", signal, at };
      }
      if (change.from === "disconnected") return { kind: "reconnected", at };
      if (change.from === "waiting-for-input") return { kind: "resumed", at };
      if (change.from === "paused") return { kind: "unpaused", at };
      return { kind: "started", at };
    case "paused":
      return change.from === "disconnected" ? { kind: "reconnected", at } : { kind: "paused", at };
    case "waiting-for-input":
      return change.from === "disconnected"
        ? { kind: "reconnected", at }
        : { kind: "waiting-for-input", at };
    case "disconnected":
      return { kind: "disconnected", at };
    case "ended": {
      if (run.state === "ended" && finalEnd) {
        return { kind: "ended", agentResult: run.agentResult, at };
      }
      const agentResult = agentResultOf(change.detail);
      return agentResult === null ? null : { kind: "closed", agentResult, at };
    }
  }
}

function agentResultOf(detail: string | null): AgentResult | null {
  return AGENT_RESULTS.find((result) => result === detail) ?? null;
}

function revivalSignalOf(detail: string | null): RevivalSignal | null {
  return REVIVAL_SIGNALS.find((signal) => signal === detail) ?? null;
}
