import { usageLimitsAt } from "@ganger/core";
import type { AgentResult, RunId } from "@ganger/core";
import { getRunWithRecords, listOpenLateSignals, listRunners, toWorkspaceId } from "@ganger/db";
import type {
  Database,
  LateSignal,
  NotificationCause,
  NotificationTarget,
  StoredRunner,
} from "@ganger/db";
import { loadHomePage } from "../home/load.js";
import type { HomePage, HomeRun } from "../home/model.js";
import { ALL_WORKSPACES, runnerIssueCause } from "../shell/model.js";
import { localTimeZone } from "../time-zone.js";
import {
  disconnectedContent,
  failedContent,
  finishedContent,
  humanCheckContent,
  lateSignalContent,
  permissionContent,
  questionContent,
  runnerAuthContent,
  runnerOfflineContent,
  runnerUsageLimitContent,
} from "./content.js";
import type { NotificationContent } from "./content.js";

export interface NotificationCauseWithContent extends NotificationCause {
  content: NotificationContent;
}

export interface NotificationCauseContext {
  timeZone: string;
  reportOf: (runId: RunId) => string | null;
}

const NO_REPORTS: NotificationCauseContext["reportOf"] = () => null;

function runTarget(run: HomeRun): NotificationTarget {
  return {
    kind: "run",
    runId: run.id,
    workspaceId: toWorkspaceId(run.workspace.id),
    ticketKey: run.ticketKey,
  };
}

function runCause(
  run: HomeRun,
  context: NotificationCauseContext,
): NotificationCauseWithContent | null {
  const base = { target: runTarget(run), subject: run.ticketKey, detail: null };
  switch (run.state) {
    case "waiting-for-input": {
      const input = run.input;
      if (input?.kind === "question" && !input.answered) {
        return {
          ...base,
          kind: "question",
          cause: `question:${run.id}:${input.questionId}`,
          content: questionContent(run, input),
        };
      }
      if (input?.kind === "human-check" && !input.answered) {
        return {
          ...base,
          kind: "human-check",
          cause: `human-check:${run.id}:${input.questionId}`,
          content: humanCheckContent(run, input),
        };
      }
      if (input?.kind === "permission" && !input.denied) {
        return {
          ...base,
          kind: "permission",
          cause: `permission:${run.id}:${input.promptId}`,
          content: permissionContent(run, input),
        };
      }
      return null;
    }
    case "disconnected":
      if (run.kind === "swarm") return null;
      return {
        ...base,
        kind: "disconnected",
        cause: `disconnected:${run.id}`,
        content: disconnectedContent(run),
      };
    case "ended":
      if (run.summary === "failed") {
        return {
          ...base,
          kind: "failed",
          cause: `failed:${run.id}`,
          content: failedContent(
            run,
            reportsFailure(run.agentResult) ? context.reportOf(run.id) : null,
          ),
        };
      }
      if (run.kind === "swarm" && run.summary !== "canceled") {
        return {
          ...base,
          kind: "finished",
          cause: `finished:${run.id}`,
          content: finishedContent(run, context.reportOf(run.id)),
        };
      }
      return null;
    case "queued":
    case "running":
    case "paused":
      return null;
  }
}

export function reportsFailure(agentResult: AgentResult): boolean {
  return agentResult === "reported-failure" || agentResult === "team-failed";
}

function finishedTeams(page: HomePage): HomeRun[] {
  return page.endedRecently.filter(
    (run) => run.kind === "swarm" && run.state === "ended" && run.summary === "succeeded",
  );
}

function runnerCauses(
  runner: StoredRunner,
  now: Date,
  context: NotificationCauseContext,
): NotificationCauseWithContent[] {
  const base = {
    target: { kind: "runner", runnerId: runner.id } satisfies NotificationTarget,
    subject: runner.name,
  };
  const issue = runnerIssueCause(runner);
  if (issue === "offline") {
    return runner.checkedAt === null
      ? []
      : [
          {
            ...base,
            kind: "runner-offline",
            cause: `runner-offline:${runner.id}`,
            detail: null,
            content: runnerOfflineContent(runner.offlineSince, now, context.timeZone),
          },
        ];
  }
  const causes: NotificationCauseWithContent[] = [];
  if (issue === "auth") {
    causes.push({
      ...base,
      kind: "runner-auth",
      cause: `runner-auth:${runner.id}`,
      detail: null,
      content: runnerAuthContent(),
    });
  }
  for (const limit of usageLimitsAt(runner.providerUsage, now)) {
    causes.push({
      ...base,
      kind: "runner-usage-limit",
      cause: `runner-usage-limit:${runner.id}:${limit.provider}`,
      detail: limit.provider,
      content: runnerUsageLimitContent(limit.provider, limit.until, now, context.timeZone),
    });
  }
  return causes;
}

function lateSignalCause(signal: LateSignal): NotificationCauseWithContent {
  const { from, to } = signal;
  return {
    kind: "late-signal",
    cause: `late-signal:${from.id}`,
    target: {
      kind: "run",
      runId: to.id,
      workspaceId: to.workspaceId,
      ticketKey: to.ticket.key,
    },
    subject: to.ticket.key,
    detail: signal.signal,
    content: lateSignalContent({
      ticketTitle: to.ticketTitle,
      fromNumber: signal.fromNumber,
      signal: signal.signal,
    }),
  };
}

export function notificationCauses(
  page: HomePage,
  runners: ReadonlyArray<StoredRunner>,
  now: Date,
  context: NotificationCauseContext = { timeZone: localTimeZone(), reportOf: NO_REPORTS },
  lateSignals: ReadonlyArray<LateSignal> = [],
): NotificationCauseWithContent[] {
  return [
    ...[...page.attention.map(({ run }) => run), ...finishedTeams(page)].flatMap((run) => {
      const cause = runCause(run, context);
      return cause === null ? [] : [cause];
    }),
    ...lateSignals.map(lateSignalCause),
    ...runners.flatMap((runner) => runnerCauses(runner, now, context)),
  ];
}

export function loadNotificationCauses(
  db: Database,
  now: Date,
  reportOf: NotificationCauseContext["reportOf"] = NO_REPORTS,
): NotificationCauseWithContent[] {
  const timeZone = localTimeZone();
  return notificationCauses(
    loadHomePage(db, ALL_WORKSPACES, now, timeZone),
    listRunners(db),
    now,
    { timeZone, reportOf },
    listOpenLateSignals(db, now),
  );
}

export function loadNotificationContents(
  db: Database,
  now: Date,
): ReadonlyMap<string, NotificationContent> {
  const reportOf = (runId: RunId) => getRunWithRecords(db, runId)?.records.reportBody ?? null;
  return new Map(
    loadNotificationCauses(db, now, reportOf).map((cause) => [cause.cause, cause.content]),
  );
}
