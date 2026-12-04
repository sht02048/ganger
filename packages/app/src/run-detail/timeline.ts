import type {
  RunRecords,
  RunStateChangeRecord,
  StoredAgentMessage,
  StoredMcpAction,
  StoredPermissionWait,
  StoredRun,
  StoredRunQuestion,
} from "@ganger/db";
import { isAgentMessageFailure } from "@ganger/core";
import { mcpActionView } from "../mcp/actions.js";
import { readQuestion } from "../question.js";
import type { AgentMessageDelivery, TimelineEvent } from "./model.js";

export interface TimelineSources {
  run: StoredRun;
  records: RunRecords;
  changes: ReadonlyArray<RunStateChangeRecord>;
  questions: ReadonlyArray<StoredRunQuestion>;
  permissionWaits: ReadonlyArray<StoredPermissionWait>;
  cancelRequestedAt?: Date | null;
  mcpActions?: ReadonlyArray<StoredMcpAction>;
  agentMessages?: ReadonlyArray<{ message: StoredAgentMessage; delivery: AgentMessageDelivery }>;
  continuation?: ReadonlyArray<TimelineEvent>;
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
  const plain = (event: TimelineEvent) => entries.push({ event, source: null });
  for (const event of sources.continuation ?? []) plain(event);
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
  for (const change of changes) {
    const event = changeEvent(run, change);
    if (event !== null) plain(event);
  }
  for (const question of questions) {
    const source = { kind: "question" as const, question };
    entries.push({
      event: {
        kind: question.kind,
        body: timelineQuestionBody(question),
        at: question.askedAt.toISOString(),
      },
      source,
    });
    if (question.answer !== null) {
      entries.push({
        event: {
          kind: "answer",
          body: question.answer.text,
          at: question.answer.answeredAt.toISOString(),
        },
        source,
      });
    }
  }
  for (const wait of permissionWaits) {
    const source = { kind: "permission" as const, wait };
    entries.push({
      event: { kind: "permission", body: wait.detail, at: wait.requestedAt.toISOString() },
      source,
    });
    if (wait.denial !== null) {
      entries.push({
        event: {
          kind: "denied",
          body: wait.denial.reason,
          at: wait.denial.deniedAt.toISOString(),
        },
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
  return entries.toSorted((a, b) => Date.parse(a.event.at) - Date.parse(b.event.at));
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

function changeEvent(run: StoredRun, change: RunStateChangeRecord): TimelineEvent | null {
  const at = change.at.toISOString();
  if (change.from === null) return { kind: "assigned", at };
  switch (change.to) {
    case "queued":
      return null;
    case "running":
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
    case "ended":
      return run.state === "ended" ? { kind: "ended", agentResult: run.agentResult, at } : null;
  }
}
