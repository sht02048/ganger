import type { AppDashboard, AppNotificationOverview } from "@ganger/api";
import { createContext, useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";

import type { DashboardRun } from "../dashboard/model";
import type { MobileSnapshot } from "../screen-model";

export type HandledKind = "question" | "human-check" | "permission";

export interface HandledInput {
  runId: string;
  kind: HandledKind;
}

export interface HandledMark extends HandledInput {
  fresh: boolean;
}

export const InputHandled = createContext<(handled: HandledInput) => void>(() => undefined);

function handledOnServer(run: DashboardRun, kind: HandledKind): boolean {
  if (run.state !== "waiting-for-input" || run.input === null) return false;
  const { input } = run;
  switch (input.kind) {
    case "question":
    case "human-check":
      return input.kind === kind && input.answered;
    case "permission":
      return kind === "permission" && input.denied;
    case "unknown":
      return false;
  }
}

function matches(run: DashboardRun, handled: ReadonlyArray<HandledMark>): HandledMark | null {
  return (
    handled.find(
      (mark) =>
        mark.runId === run.id &&
        mark.kind === run.todoTag &&
        (mark.fresh || handledOnServer(run, mark.kind)),
    ) ?? null
  );
}

function handledRun(run: DashboardRun): DashboardRun {
  if (run.state !== "waiting-for-input" || run.input === null) return { ...run, todoTag: null };
  switch (run.input.kind) {
    case "question":
    case "human-check":
      return { ...run, todoTag: null, input: { ...run.input, answered: true } };
    case "permission":
      return { ...run, todoTag: null, input: { ...run.input, denied: true } };
    case "unknown":
      return { ...run, todoTag: null };
  }
}

function splitColumn(
  column: AppDashboard["columns"]["running"],
  handled: ReadonlyArray<HandledMark>,
): AppDashboard["columns"]["running"] {
  const moved = column.todo.filter((run) => matches(run, handled) !== null);
  if (moved.length === 0) return column;
  return {
    todo: column.todo.filter((run) => matches(run, handled) === null),
    rest: [...moved.map(handledRun), ...column.rest],
  };
}

export function dashboardWithHandled(
  dashboard: AppDashboard,
  handled: ReadonlyArray<HandledMark>,
): AppDashboard {
  if (handled.length === 0) return dashboard;
  const { columns, summary } = dashboard;
  const cleared = [...columns.running.todo, ...columns.done.todo].flatMap((run) => {
    const input = matches(run, handled);
    return input === null ? [] : [input];
  });
  if (cleared.length === 0) return dashboard;
  const checks = cleared.filter((input) => input.kind === "human-check").length;
  const answers = cleared.length - checks;
  return {
    ...dashboard,
    summary: {
      ...summary,
      todo: {
        ...summary.todo,
        check: Math.max(0, summary.todo.check - checks),
        answer: Math.max(0, summary.todo.answer - answers),
      },
    },
    columns: {
      ...columns,
      running: splitColumn(columns.running, handled),
      done: splitColumn(columns.done, handled),
    },
  };
}

export function notificationsWithHandled(
  overview: AppNotificationOverview,
  handled: ReadonlyArray<HandledMark>,
): AppNotificationOverview {
  if (!overview.supported || handled.length === 0) return overview;
  const todo = overview.todo.filter((item) => matches(item.run, handled) === null);
  const removed = overview.todo.length - todo.length;
  if (removed === 0) return overview;
  return { ...overview, todo, todoCount: Math.max(0, overview.todoCount - removed) };
}

export function snapshotWithHandled(
  snapshot: MobileSnapshot,
  handled: HandledInputs,
): MobileSnapshot {
  const { dashboards, notifications } = handled;
  if (dashboards.length === 0 && notifications.length === 0) return snapshot;
  const overview = snapshot.notifications ?? null;
  return {
    ...snapshot,
    dashboardFor: (workspaceId) => {
      const dashboard = snapshot.dashboardFor(workspaceId);
      return dashboard === null ? null : dashboardWithHandled(dashboard, dashboards);
    },
    notifications: overview === null ? null : notificationsWithHandled(overview, notifications),
  };
}

interface Mark {
  input: HandledInput;
  dashboards: unknown;
  notifications: unknown;
}

export interface HandledInputs {
  dashboards: ReadonlyArray<HandledMark>;
  notifications: ReadonlyArray<HandledMark>;
  mark: (input: HandledInput) => void;
}

export function useHandledInputs({
  dashboards,
  notifications,
}: {
  dashboards: unknown;
  notifications: unknown;
}): HandledInputs {
  const [marks, setMarks] = useState<ReadonlyArray<Mark>>([]);
  const read = useRef({ dashboards, notifications });
  useLayoutEffect(() => {
    read.current = { dashboards, notifications };
  });
  const mark = useCallback((input: HandledInput) => {
    const current = read.current;
    setMarks((previous) => [
      ...previous.filter(
        (kept) => kept.input.runId !== input.runId || kept.input.kind !== input.kind,
      ),
      { input, ...current },
    ]);
  }, []);
  return useMemo(
    () => ({
      dashboards: marks.map((kept) => ({ ...kept.input, fresh: kept.dashboards === dashboards })),
      notifications: marks.map((kept) => ({
        ...kept.input,
        fresh: kept.notifications === notifications,
      })),
      mark,
    }),
    [marks, dashboards, notifications, mark],
  );
}
