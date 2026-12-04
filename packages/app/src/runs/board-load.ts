import { summarizeRunOutcome, toRunId } from "@ganger/core";
import {
  continueRunBlock,
  getRunWithRecords,
  listRunners,
  listRuns,
  listRunsWithRecords,
  listTakenOverRunIds,
  listWorkspaces,
  toWorkspaceId,
} from "@ganger/db";
import type { Database, RunRecords, StoredRun } from "@ganger/db";
import { pendingInput } from "../home/load.js";
import { keptWorktreeOf } from "../run-detail/load.js";
import { runNextStep } from "../run-next-step.js";
import type { NextStepInputWait, RunNextStep } from "../run-next-step.js";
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

  const nextStepOf = nextStepReader(db, listRuns(db));
  const toBoardRun = (entry: RunEntry) => boardRun(db, toView(entry, false), entry, nextStepOf);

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

export function loadBoardRun(
  db: Database,
  ws: string | undefined,
  runId: string,
  now: Date,
  serverGitHub: ServerGitHub | null = null,
): BoardRun | null {
  const workspace = resolveWorkspace(
    listWorkspaces(db).map((w) => ({ id: w.id, name: w.name })),
    ws,
  );
  if (workspace.kind !== "one") return null;
  const entry = getRunWithRecords(db, toRunId(runId));
  if (entry === null || entry.run.workspaceId !== workspace.workspace.id) return null;
  return withContinue(
    db,
    boardRun(
      db,
      runViewBuilder(db, now, serverGitHub).toView(entry, false),
      entry,
      nextStepReader(db, listRuns(db, { ticket: entry.run.ticket })),
    ),
  );
}

function withContinue(db: Database, run: BoardRun): BoardRun {
  return { ...run, canContinue: continueRunBlock(db, toRunId(run.id)) === null };
}

type RunEntry = { run: StoredRun; records: RunRecords };

function boardRun(
  db: Database,
  view: RunView,
  entry: RunEntry,
  nextStepOf: (view: RunView, entry: RunEntry, input: NextStepInputWait) => RunNextStep,
): BoardRun {
  const { run } = entry;
  const pending = run.state === "waiting-for-input" ? pendingInput(db, run.id) : null;
  return {
    ...view,
    runnerId: run.runnerId,
    waitingFor: pending?.kind ?? null,
    handledInput: pending === null ? null : handledInputOf(pending),
    nextStep: nextStepOf(view, entry, pending ?? { kind: "unknown" }),
    canContinue: false,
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

function nextStepReader(db: Database, ticketRuns: ReadonlyArray<StoredRun>) {
  const takenOver = listTakenOverRunIds(db);
  const newest = new Map<string, StoredRun>();
  for (const run of ticketRuns) {
    const key = ticketKeyOf(run);
    const current = newest.get(key);
    if (current === undefined || isNewer(run, current)) newest.set(key, run);
  }
  return (view: RunView, { run, records }: RunEntry, input: NextStepInputWait): RunNextStep => {
    const pullRequest = view.pullRequest;
    switch (view.state) {
      case "queued":
        return runNextStep({
          pullRequest,
          cancelling: view.cancelling,
          state: "queued",
          queuedReason: view.queuedReason,
        });
      case "running":
      case "paused":
      case "disconnected":
        return runNextStep({ pullRequest, cancelling: view.cancelling, state: view.state });
      case "waiting-for-input":
        return runNextStep({
          pullRequest,
          cancelling: view.cancelling,
          state: "waiting-for-input",
          input,
        });
      case "ended": {
        if (run.state !== "ended") return "none";
        const taken = takenOver.has(run.id);
        return runNextStep({
          pullRequest,
          state: "ended",
          summary: view.summary,
          todoCleared: view.todoCleared ?? null,
          prState: view.prState,
          laterPrState: view.laterPrState,
          keptWorktree: taken
            ? null
            : keptWorktreeOf(run, records, summarizeRunOutcome(run).worktree),
          superseded: taken || newest.get(ticketKeyOf(run))?.id !== run.id,
        });
      }
    }
  };
}

function ticketKeyOf(run: StoredRun): string {
  return `${run.ticket.connection}\u0000${run.ticket.key}`;
}

function isNewer(run: StoredRun, than: StoredRun): boolean {
  const diff = run.assignedAt.getTime() - than.assignedAt.getTime();
  return diff > 0 || (diff === 0 && run.id > than.id);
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
