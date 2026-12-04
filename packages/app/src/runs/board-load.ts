import { listRunners, listRunsWithRecords, listWorkspaces, toWorkspaceId } from "@ganger/db";
import type { Database, RunRecords, StoredRun } from "@ganger/db";
import { pendingInput } from "../home/load.js";
import type { NextStepInputWait } from "../run-next-step.js";
import { resolveWorkspace } from "../shell/model.js";
import { DAY_MS, DEFAULT_TIME_ZONE, calendarDay } from "../time-zone.js";
import {
  DEFAULT_ENDED_DAYS,
  DEFAULT_RUN_LIST_VIEW,
  dayGroups,
  isLive,
  isProblemRun,
  queuedOrder,
  summarizeEnded,
} from "./board.js";
import type {
  BoardRun,
  HandledInput,
  RunBoardConditions,
  RunBoardDays,
  RunGroup,
  RunListView,
  RunsBoardPage,
} from "./board.js";
import { pickConditions, startOfCalendarDay, toRunsFilter } from "./conditions.js";
import type { ServerGitHub } from "../pr-read-diagnosis.js";
import { ACTIVE_STATES, describeConditions, runViewBuilder } from "./load.js";
import { ENDED_RUNS_PAGE_SIZE } from "./model.js";
import type { RunView } from "./model.js";

export interface RunsBoardOptions {
  endedLimit?: number;
  conditions?: RunBoardConditions;
  view?: RunListView;
  failedOnly?: boolean;
  timeZone?: string;
  serverGitHub?: ServerGitHub | null;
}

export function loadRunsBoard(
  db: Database,
  ws: string | undefined,
  now: Date,
  options: RunsBoardOptions = {},
): RunsBoardPage {
  const {
    endedLimit = ENDED_RUNS_PAGE_SIZE,
    conditions = {},
    view = DEFAULT_RUN_LIST_VIEW,
    failedOnly = false,
    timeZone = DEFAULT_TIME_ZONE,
    serverGitHub = null,
  } = options;
  const workspace = resolveWorkspace(
    listWorkspaces(db).map((w) => ({ id: w.id, name: w.name })),
    ws,
  );
  const days = conditions.days ?? DEFAULT_ENDED_DAYS;
  if (workspace.kind !== "one")
    return {
      workspace,
      view,
      groups: [],
      counts: { all: 0, now: 0, ended: 0, problem: 0 },
      summary: summarizeEnded([]),
      failedOnly,
      days,
      shownEnded: 0,
      moreEnded: false,
      runners: [],
      conditions: [],
    };

  const { runners, toView } = runViewBuilder(db, now, serverGitHub);
  const scope = {
    workspaceId: toWorkspaceId(workspace.workspace.id),
    ...toRunsFilter(
      pickConditions({
        runner: conditions.runner,
        project: conditions.project,
        agent: conditions.agent,
      }),
      now,
      timeZone,
    ),
  };
  const endedScope = { ...scope, endedBetween: endedBounds(days, now, timeZone) };

  const toBoardRun = (entry: RunEntry) => boardRun(db, toView(entry, false), entry);

  const active = failedOnly
    ? []
    : listRunsWithRecords(db, { ...scope, states: ACTIVE_STATES, order: "newest" }).map(toBoardRun);
  const live = active.filter(isLive);
  const queued = queuedOrder(active);

  const ended = listRunsWithRecords(db, { ...endedScope, states: ["ended"], order: "newest" })
    .map(toBoardRun)
    .filter((run) => !failedOnly || (run.state === "ended" && run.summary === "failed"))
    .toSorted((a, b) => endedTime(b) - endedTime(a));
  const problems = ended.filter(isProblemRun);
  const listedEnded = view === "problem" ? problems : view === "now" ? [] : ended;
  const shownEnded = listedEnded.slice(0, endedLimit);
  const showsNow = view === "all" || view === "now";

  return {
    workspace,
    view,
    groups: [
      ...(showsNow ? nowGroups(live, queued) : []),
      ...dayGroups(shownEnded, listedEnded, now, timeZone),
    ],
    counts: {
      all: live.length + queued.length + ended.length,
      now: live.length + queued.length,
      ended: ended.length,
      problem: problems.length,
    },
    summary: summarizeEnded(ended),
    failedOnly,
    days,
    shownEnded: shownEnded.length,
    moreEnded: listedEnded.length > endedLimit,
    runners: listRunners(db).map((runner) => ({ id: runner.id, name: runner.name })),
    conditions: describeConditions(db, conditions, runners),
  };
}

function nowGroups(live: BoardRun[], queued: BoardRun[]): RunGroup[] {
  return [
    ...(live.length === 0 ? [] : [{ kind: "live" as const, count: live.length, runs: live }]),
    ...(queued.length === 0
      ? []
      : [{ kind: "queued" as const, count: queued.length, runs: queued }]),
  ];
}

type RunEntry = { run: StoredRun; records: RunRecords };

function boardRun(db: Database, view: RunView, entry: RunEntry): BoardRun {
  const { run } = entry;
  const pending = run.state === "waiting-for-input" ? pendingInput(db, run.id) : null;
  return {
    ...view,
    runnerId: run.runnerId,
    waitingFor: pending?.kind ?? null,
    handledInput: pending === null ? null : handledInputOf(pending),
  };
}

function handledInputOf(input: NextStepInputWait): HandledInput | null {
  switch (input.kind) {
    case "question":
    case "human-check":
      return input.answered ? "answered" : null;
    case "permission":
      return input.denied ? "denied" : null;
    case "unknown":
      return null;
  }
}

function endedBounds(days: RunBoardDays, now: Date, timeZone: string) {
  const lastDay = calendarDay(now, timeZone);
  return {
    from: startOfCalendarDay(lastDay - (days - 1) * DAY_MS, timeZone),
    before: startOfCalendarDay(lastDay + DAY_MS, timeZone),
  };
}

function endedTime(run: BoardRun): number {
  return run.state === "ended" ? Date.parse(run.endedAt) : 0;
}
