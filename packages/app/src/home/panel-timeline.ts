import { decideBlockerWait, summarizeRunOutcome, toRunId } from "@ganger/core";
import type { AgentId, AgentResult, RunId, SummaryOutcome, TicketKey } from "@ganger/core";
import {
  getRunBlockerState,
  getRunWithRecords,
  listRunPermissionWaits,
  listRunQuestions,
  listRunStateChanges,
  listRunners,
} from "@ganger/db";
import type { Database, StoredRun } from "@ganger/db";
import { z } from "zod";
import { questionSummary, readHumanCheck } from "../question.js";
import { timelineEntriesOf } from "../run-detail/timeline.js";
import type { TimelineEntry } from "../run-detail/timeline.js";

export type PanelTimelineEvent = { at: string } & (
  | { kind: "assigned"; blockers: TicketKey[] }
  | {
      kind: "started";
      runner: string | null;
      agent: AgentId;
      waitMs: number;
      branch: string | null;
    }
  | { kind: "question" | "human-check"; title: string; body: string }
  | { kind: "permission"; detail: string }
  | { kind: "answer"; text: string }
  | { kind: "denied"; reason: string }
  | { kind: "pr-opened" | "merged"; displayId: string }
  | { kind: "paused" | "unpaused" }
  | {
      kind: "ended";
      agentResult: AgentResult;
      outcome: SummaryOutcome;
      report: string | null;
    }
);

export interface PanelTimeline {
  now: string;
  events: PanelTimelineEvent[];
}

export const runPanelTimelineInput = z.object({
  runId: z.string().min(1).max(200).transform(toRunId),
});

export function loadRunPanelTimeline(db: Database, runId: RunId, now: Date): PanelTimeline | null {
  const found = getRunWithRecords(db, runId);
  if (found === null) return null;
  const { run, records } = found;
  const entries = timelineEntriesOf({
    run,
    records,
    changes: listRunStateChanges(db, run.id),
    questions: listRunQuestions(db, run.id),
    permissionWaits: listRunPermissionWaits(db, run.id),
  });
  const context: PanelContext = {
    run,
    blockers: waitedBlockers(db, run),
    runner:
      run.runnerId === null
        ? null
        : (listRunners(db).find((runner) => runner.id === run.runnerId)?.name ?? null),
    report: records.reportBody,
  };
  return {
    now: now.toISOString(),
    events: entries.flatMap((entry) => {
      const event = panelEventOf(entry, context);
      return event === null ? [] : [event];
    }),
  };
}

interface PanelContext {
  run: StoredRun;
  blockers: TicketKey[];
  runner: string | null;
  report: string | null;
}

function waitedBlockers(db: Database, run: StoredRun): TicketKey[] {
  const state = getRunBlockerState(db, run.id);
  if (state === null || state.skipped || state.startRequested) return [];
  if (run.state !== "queued") return state.blockers.map((blocker) => blocker.key);
  const wait = decideBlockerWait(state);
  switch (wait.kind) {
    case "waiting":
    case "stuck":
      return wait.blockers.map((blocker) => blocker.key);
    case "none":
    case "checking":
      return [];
  }
}

function panelEventOf(entry: TimelineEntry, context: PanelContext): PanelTimelineEvent | null {
  const { event, source } = entry;
  const { run } = context;
  const at = event.at;
  switch (event.kind) {
    case "assigned":
      return { kind: "assigned", blockers: context.blockers, at };
    case "started":
      return {
        kind: "started",
        runner: context.runner,
        agent: run.agent,
        waitMs: Math.max(0, Date.parse(at) - run.assignedAt.getTime()),
        branch: run.state === "queued" ? null : run.branch,
        at,
      };
    case "question":
    case "human-check": {
      if (source?.kind !== "question") return null;
      const { question } = source;
      return {
        kind: event.kind,
        title: firstLine(
          question.kind === "human-check"
            ? (readHumanCheck(question.body)?.headline ?? question.body)
            : questionSummary(question.body, question.options),
        ),
        body: question.body,
        at,
      };
    }
    case "permission":
      return { kind: "permission", detail: event.body, at };
    case "answer":
      return { kind: "answer", text: event.body, at };
    case "denied":
      return { kind: "denied", reason: event.body, at };
    case "pr-opened":
    case "merged":
      return { kind: event.kind, displayId: event.displayId, at };
    case "paused":
    case "unpaused":
      return { kind: event.kind, at };
    case "ended":
      return run.state === "ended"
        ? {
            kind: "ended",
            agentResult: event.agentResult,
            outcome: summarizeRunOutcome(run).outcome,
            report: context.report,
            at,
          }
        : null;
    case "waiting-for-input":
    case "resumed":
    case "unreachable":
    case "disconnected":
    case "reconnected":
    case "checking-agent":
    case "closed":
    case "revived":
    case "late-signal":
    case "cancel-requested":
    case "operator-message":
    case "later-pr":
    case "continued":
    case "mcp":
    case "report":
      return null;
  }
}

function firstLine(text: string): string {
  return (
    text
      .split("\n")
      .map((line) => line.trim())
      .find((line) => line !== "") ?? text.trim()
  );
}
