import type { AppDashboard, AppNotificationOverview } from "@ganger/api";
import { createContext, useCallback, useEffect, useMemo, useRef, useState } from "react";

import type { DashboardRun } from "../dashboard/model";
import type { MobileSnapshot } from "../screen-model";

export type HandledKind = "question" | "human-check" | "permission";

export interface HandledInput {
  runId: string;
  kind: HandledKind;
}

export const InputHandled = createContext<(handled: HandledInput) => void>(() => undefined);

function matches(run: DashboardRun, handled: ReadonlyArray<HandledInput>): HandledInput | null {
  return handled.find((input) => input.runId === run.id && input.kind === run.todoTag) ?? null;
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
  handled: ReadonlyArray<HandledInput>,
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
  handled: ReadonlyArray<HandledInput>,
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
  handled: ReadonlyArray<HandledInput>,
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
  dashboards: ReadonlyArray<HandledInput>;
  notifications: ReadonlyArray<HandledInput>;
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
  useEffect(() => {
    read.current = { dashboards, notifications };
  });
  const mark = useCallback((input: HandledInput) => {
    const current = read.current;
    setMarks((previous) => [
      ...previous.filter(
        (kept) =>
          kept.dashboards === current.dashboards || kept.notifications === current.notifications,
      ),
      { input, ...current },
    ]);
  }, []);
  return useMemo(
    () => ({
      dashboards: marks.filter((kept) => kept.dashboards === dashboards).map((kept) => kept.input),
      notifications: marks
        .filter((kept) => kept.notifications === notifications)
        .map((kept) => kept.input),
      mark,
    }),
    [marks, dashboards, notifications, mark],
  );
}
