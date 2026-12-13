import { describe, expect, it } from "vitest";

import { busySnapshot } from "../demo/data";
import { runsOf } from "../dashboard/model";
import { appBadgeCount, todoCountOf } from "../notifications/app-badge";
import {
  dashboardWithHandled,
  notificationsWithHandled,
  snapshotWithHandled,
} from "./handled-inputs";
import type { HandledInputs } from "./handled-inputs";

const busy = busySnapshot(new Date("2026-11-23T03:00:00.000Z"));
const dashboard = busy.dashboardFor("all");
if (dashboard === null) throw new Error("dashboard not found");
const overview = busy.notifications;
const todoRuns = [...dashboard.columns.running.todo, ...dashboard.columns.done.todo];
const runTagged = (tag: string) => {
  const run = todoRuns.find((candidate) => candidate.todoTag === tag);
  if (run === undefined) throw new Error(`${tag} run not found`);
  return run;
};

describe("보낸 입력의 낙관적 반영(GAN-69)", () => {
  it("보낸 질문의 런을 처리할 일에서 빼고 답을 보냈다고 표시하며 답할 질문 수를 1 내린다", () => {
    const question = runTagged("question");
    const next = dashboardWithHandled(dashboard, [
      { runId: question.id, kind: "question", fresh: true },
    ]);
    expect(next.columns.running.todo.map((run) => run.id)).not.toContain(question.id);
    const moved = runsOf(next).find((run) => run.id === question.id);
    expect(moved?.todoTag).toBeNull();
    expect(moved?.state === "waiting-for-input" && moved.input?.kind === "question").toBe(true);
    expect(
      moved?.state === "waiting-for-input" &&
        moved.input?.kind === "question" &&
        moved.input.answered,
    ).toBe(true);
    expect(next.summary.todo.answer).toBe(dashboard.summary.todo.answer - 1);
    expect(next.summary.todo.check).toBe(dashboard.summary.todo.check);
    expect(todoCountOf(next)).toBe(todoCountOf(dashboard) - 1);
  });

  it("Human Check는 확인할 일 수를, 거절은 거절했다고 표시하고 답할 수를 내린다", () => {
    const check = runTagged("human-check");
    const permission = runTagged("permission");
    const next = dashboardWithHandled(dashboard, [
      { runId: check.id, kind: "human-check", fresh: true },
      { runId: permission.id, kind: "permission", fresh: true },
    ]);
    expect(next.summary.todo.check).toBe(dashboard.summary.todo.check - 1);
    expect(next.summary.todo.answer).toBe(dashboard.summary.todo.answer - 1);
    const denied = runsOf(next).find((run) => run.id === permission.id);
    expect(
      denied?.state === "waiting-for-input" &&
        denied.input?.kind === "permission" &&
        denied.input.denied,
    ).toBe(true);
  });

  it("종류가 다른 입력이면 바꾸지 않고, 두 번 반영해도 한 번만 내린다", () => {
    const question = runTagged("question");
    expect(
      dashboardWithHandled(dashboard, [{ runId: question.id, kind: "human-check", fresh: true }]),
    ).toBe(dashboard);
    const once = dashboardWithHandled(dashboard, [
      { runId: question.id, kind: "question", fresh: true },
    ]);
    expect(
      dashboardWithHandled(once, [{ runId: question.id, kind: "question", fresh: true }]),
    ).toBe(once);
  });

  it("알림 처리할 일에서 그 런을 빼고 종 숫자와 앱 아이콘 배지를 1 내린다", () => {
    if (!overview.supported) throw new Error("overview unsupported");
    const question = runTagged("question");
    const next = notificationsWithHandled(overview, [
      { runId: question.id, kind: "question", fresh: true },
    ]);
    if (!next.supported) throw new Error("overview unsupported");
    expect(next.todo.map((item) => item.run.id)).not.toContain(question.id);
    expect(next.todoCount).toBe(overview.todoCount - 1);
    expect(appBadgeCount({ pushEnabled: true, allWorkspaces: null, notifications: next })).toBe(
      overview.todoCount - 1,
    );
  });

  it("스냅숏 전체에 반영하고, 반영할 것이 없으면 같은 스냅숏을 돌려준다", () => {
    const question = runTagged("question");
    const none: HandledInputs = { dashboards: [], notifications: [], mark: () => undefined };
    expect(snapshotWithHandled(busy, none)).toBe(busy);
    const marks = [{ runId: question.id, kind: "question" as const, fresh: true }];
    const next = snapshotWithHandled(busy, { ...none, dashboards: marks, notifications: marks });
    expect(next.dashboardFor("all")?.summary.todo.answer).toBe(dashboard.summary.todo.answer - 1);
    expect(next.notifications?.supported === true && next.notifications.todoCount).toBe(
      overview.supported ? overview.todoCount - 1 : null,
    );
  });

  it("새 서버 값이 그 입력을 처리됨으로 보이는 동안은 처리할 일로 되돌리지 않는다", () => {
    const question = runTagged("question");
    const stale = [{ runId: question.id, kind: "question" as const, fresh: false }];
    expect(dashboardWithHandled(dashboard, stale)).toBe(dashboard);
    const answeredOnServer = {
      ...dashboard,
      columns: {
        ...dashboard.columns,
        running: {
          ...dashboard.columns.running,
          todo: dashboard.columns.running.todo.map((run) =>
            run.id === question.id &&
            run.state === "waiting-for-input" &&
            run.input?.kind === "question"
              ? { ...run, input: { ...run.input, answered: true } }
              : run,
          ),
        },
      },
    };
    const next = dashboardWithHandled(answeredOnServer, stale);
    expect(next.columns.running.todo.map((run) => run.id)).not.toContain(question.id);
    expect(next.summary.todo.answer).toBe(dashboard.summary.todo.answer - 1);
  });
});
