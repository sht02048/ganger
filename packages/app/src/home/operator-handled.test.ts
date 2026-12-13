import {
  toAgentId,
  toAgentRef,
  toPermissionRequestId,
  toQuestionId,
  toRunnerId,
  toRunnerKind,
  toRunnerProjectId,
  toTicketKey,
  toTrackerConnectionId,
  toTrackerKind,
  toTrackerProjectId,
  toWorktreeRef,
} from "@ganger/core";
import type { RunId } from "@ganger/core";
import {
  SecretBox,
  answerRunQuestion,
  assignRun,
  changeRunState,
  denyPermissionWait,
  listOpenNotificationEvents,
  migrate,
  openDatabase,
  recordPermissionWaits,
  recordRunQuestions,
  saveMapping,
  saveRunner,
  saveTrackerConnection,
  saveWorkspace,
  saveWorkspaceTrackerProject,
  toWorkspaceId,
} from "@ganger/db";
import type { Database } from "@ganger/db";
import { listRunQuestions } from "@ganger/db";
import { afterEach, describe, expect, it, vi } from "vitest";
import { toV1Dashboard } from "../devices/dashboard.js";
import { toV1NotificationOverview } from "../devices/notification-overview.js";
import { handleV1RunAction } from "../devices/run-actions.js";
import { syncNotifications } from "../notifications/sync.js";
import { denyPermissionOnce, submitAnswerOnce } from "../run-detail/actions.js";
import { loadShell } from "../shell/load.js";
import { submitAnswer, submitDenial, submitHumanCheckAnswer } from "./actions.js";
import { loadHomePage } from "./load.js";
import { todoTagOf } from "./model.js";

const causesFail = vi.hoisted(() => ({ on: false }));

vi.mock("../notifications/causes.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../notifications/causes.js")>();
  return {
    ...actual,
    loadNotificationCauses: (...args: Parameters<typeof actual.loadNotificationCauses>) => {
      if (causesFail.on) throw new Error("causes broke");
      return actual.loadNotificationCauses(...args);
    },
  };
});

afterEach(() => {
  causesFail.on = false;
});

const origin = new Date("2026-12-10T00:00:00.000Z");
const at = (minute: number) => new Date(origin.getTime() + minute * 60_000);
const now = at(60);
const workspaceId = toWorkspaceId("ws");

function world(): { db: Database; runId: RunId } {
  const db = openDatabase(":memory:");
  migrate(db);
  const connection = toTrackerConnectionId("conn");
  const trackerProject = toTrackerProjectId("tp");
  const runnerProject = toRunnerProjectId("fake:acme/web");
  const agent = toAgentId("claude");
  saveTrackerConnection(db, new SecretBox(new Uint8Array(32).fill(7)), {
    id: connection,
    kind: toTrackerKind("fake"),
    name: "Acme",
    config: {},
    secrets: {},
  });
  saveWorkspace(db, { id: workspaceId, name: "Acme" });
  saveWorkspaceTrackerProject(db, {
    workspaceId,
    connection,
    projectId: trackerProject,
    name: "Web",
    inProgressStateId: null,
  });
  saveMapping(db, { connection, trackerProject, runnerProject, agent });
  const runnerId = toRunnerId("runner-a");
  saveRunner(db, {
    id: runnerId,
    kind: toRunnerKind("fake"),
    name: "runner-a",
    config: {},
    capacity: 2,
  });
  const assigned = assignRun(db, {
    ticket: { connection, key: toTicketKey("ACME-1") },
    trackerProject,
    runnerProject,
    agent,
    runnerId,
    now: at(0),
  });
  if (!assigned.ok) throw new Error(assigned.reason);
  const runId = assigned.run.id;
  const started = {
    worktree: toWorktreeRef("fake::/wt/1"),
    branch: "acme/ganger-ACME-1-1",
    agentRef: toAgentRef("agent-1"),
  };
  for (const change of [{ to: "running", started }, { to: "waiting-for-input" }] as const) {
    const result = changeRunState(db, runId, change, at(1));
    if (!result.ok) throw new Error(JSON.stringify(result.error));
  }
  return { db, runId };
}

function ask(
  db: Database,
  runId: RunId,
  id: string,
  kind: "question" | "human-check" = "question",
) {
  recordRunQuestions(db, runId, [
    { id: toQuestionId(id), kind, body: `${id} 질문`, options: [], askedAt: at(5) },
  ]);
}

function requestPermission(db: Database, runId: RunId, id: string) {
  recordPermissionWaits(db, runId, [
    { id: toPermissionRequestId(id), detail: `Bash: ${id}`, requestedAt: at(6) },
  ]);
}

function answer(db: Database, runId: RunId, id: string, kind: "question" | "human-check") {
  const result = answerRunQuestion(
    db,
    { runId, questionId: toQuestionId(id), answer: "네", kind },
    at(10),
  );
  if (!result.ok) throw new Error(result.reason);
}

function deny(db: Database, runId: RunId, id: string) {
  const result = denyPermissionWait(
    db,
    { runId, permissionId: toPermissionRequestId(id), reason: "안 돼요" },
    at(10),
  );
  if (!result.ok) throw new Error(result.reason);
}

function todoView(db: Database) {
  const page = loadHomePage(db, "ws", now, "UTC");
  const run = page.attention[0]?.run ?? page.running[0];
  const dashboard = toV1Dashboard(page);
  return {
    attention: page.attention.map((item) => item.run.id),
    running: page.running.map((item) => item.id),
    tag: run === undefined ? undefined : todoTagOf(run),
    bell: loadShell(db).todo.all,
    v1Todo: dashboard.columns.running.todo.map((item) => item.id),
    v1Rest: dashboard.columns.running.rest.map((item) => [item.id, item.todoTag]),
    v1Answer: dashboard.summary.todo.answer + dashboard.summary.todo.check,
    overviewCount: toV1NotificationOverview({
      page,
      reportOf: () => null,
      openEvents: [],
      contents: new Map(),
      resolvedEvents: [],
      ticketTitleOf: () => null,
    }).todoCount,
  };
}

const handledCases = [
  {
    name: "답했지만 아직 전하지 않은 질문",
    setUp: (db: Database, runId: RunId) => {
      ask(db, runId, "q-1");
      answer(db, runId, "q-1", "question");
    },
  },
  {
    name: "답했지만 아직 전하지 않은 Human Check",
    setUp: (db: Database, runId: RunId) => {
      ask(db, runId, "hc-1", "human-check");
      answer(db, runId, "hc-1", "human-check");
    },
  },
  {
    name: "거절했지만 아직 전하지 않은 Permission",
    setUp: (db: Database, runId: RunId) => {
      requestPermission(db, runId, "p-1");
      deny(db, runId, "p-1");
    },
  },
];

describe("운영자가 처리한 입력은 전달 전이라도 할 일이 아니다(GAN-68)", () => {
  it.each(handledCases)("$name 만 남은 런은 할 일이 아니고 진행 중에 둔다", ({ setUp }) => {
    const { db, runId } = world();
    setUp(db, runId);

    expect(todoView(db)).toEqual({
      attention: [],
      running: [runId],
      tag: null,
      bell: 0,
      v1Todo: [],
      v1Rest: [[runId, null]],
      v1Answer: 0,
      overviewCount: 0,
    });
  });

  it.each(handledCases)(
    "$name 옆에 처리 안 한 질문이 하나 더 있으면 여전히 할 일이다",
    ({ setUp }) => {
      const { db, runId } = world();
      setUp(db, runId);
      ask(db, runId, "q-open");

      expect(todoView(db)).toEqual({
        attention: [runId],
        running: [],
        tag: "question",
        bell: 1,
        v1Todo: [runId],
        v1Rest: [],
        v1Answer: 1,
        overviewCount: 1,
      });
    },
  );

  it("처리 안 한 Permission 이 남아 있으면 여전히 할 일이다", () => {
    const { db, runId } = world();
    ask(db, runId, "q-1");
    answer(db, runId, "q-1", "question");
    requestPermission(db, runId, "p-open");

    expect(todoView(db)).toMatchObject({ attention: [runId], tag: "permission", bell: 1 });
  });

  it("입력을 아직 읽지 못한 기다림은 할 일로 둔다", () => {
    const { db, runId } = world();
    expect(todoView(db)).toMatchObject({ attention: [runId], tag: "waiting-for-input", bell: 1 });
  });
});

describe("답·거절 저장 직후 알림 사건 정리(GAN-68)", () => {
  const openCauses = (db: Database) =>
    listOpenNotificationEvents(db).flatMap((event) =>
      event.resolvedAt === null ? [event.cause] : [],
    );

  function opened(setUp: (db: Database, runId: RunId) => void) {
    const { db, runId } = world();
    setUp(db, runId);
    syncNotifications(db, at(20));
    return { db, runId };
  }

  it("질문에 답하면 worker 틱 없이 그 질문 사건이 해결된다", () => {
    const { db, runId } = opened((db, runId) => {
      ask(db, runId, "q-1");
    });
    expect(openCauses(db)).toEqual([`question:${runId}:q-1`]);

    submitAnswer(db, { runId, questionId: "q-1", answer: "네" }, now);
    expect(openCauses(db)).toEqual([]);
  });

  it("Human Check 에 답하면 worker 틱 없이 그 사건이 해결된다", () => {
    const { db, runId } = opened((db, runId) => {
      ask(db, runId, "hc-1", "human-check");
    });
    expect(openCauses(db)).toEqual([`human-check:${runId}:hc-1`]);

    submitHumanCheckAnswer(db, { runId, questionId: "hc-1", decision: "confirmed", note: "" }, now);
    expect(openCauses(db)).toEqual([]);
  });

  it("Permission 을 거절하면 worker 틱 없이 그 사건이 해결된다", () => {
    const { db, runId } = opened((db, runId) => {
      requestPermission(db, runId, "p-1");
    });
    expect(openCauses(db)).toEqual([`permission:${runId}:p-1`]);

    submitDenial(db, { runId, promptId: "p-1", reason: "" }, now);
    expect(openCauses(db)).toEqual([]);
  });

  it("한 번만 처리하는 웹·기기 경로도 저장 직후 사건을 해결한다", () => {
    const { db, runId } = opened((db, runId) => {
      ask(db, runId, "q-1");
      ask(db, runId, "hc-1", "human-check");
      requestPermission(db, runId, "p-1");
      requestPermission(db, runId, "p-2");
    });
    expect(openCauses(db)).toHaveLength(1);

    submitAnswerOnce(
      db,
      { runId, questionId: "q-1", answer: "네", requestId: "request-00000001" },
      now,
    );
    expect(openCauses(db)).toEqual([`human-check:${runId}:hc-1`]);

    expect(
      handleV1RunAction(
        db,
        runId,
        "human-check",
        { questionId: "hc-1", decision: "confirmed", note: "", requestId: "request-00000002" },
        now,
      ),
    ).toEqual({ status: 200 });
    expect(openCauses(db)).toEqual([`permission:${runId}:p-1`]);

    expect(
      handleV1RunAction(
        db,
        runId,
        "deny",
        { promptId: "p-1", reason: "", requestId: "request-00000003" },
        now,
      ),
    ).toEqual({ status: 200 });
    expect(openCauses(db)).toEqual([`permission:${runId}:p-2`]);

    expect(
      denyPermissionOnce(
        db,
        { runId, promptId: "p-2", reason: "", requestId: "request-00000004" },
        now,
      ),
    ).toEqual({ ok: true });
    expect(openCauses(db)).toEqual([]);
  });

  it("알림 사건을 맞추지 못해도 답 저장은 되돌리지 않고 요청도 성공한다", () => {
    const { db, runId } = opened((db, runId) => {
      ask(db, runId, "q-1");
      ask(db, runId, "q-2");
    });
    causesFail.on = true;

    submitAnswerOnce(
      db,
      { runId, questionId: "q-1", answer: "네", requestId: "request-00000011" },
      now,
    );
    submitAnswer(db, { runId, questionId: "q-2", answer: "네" }, now);

    expect(listRunQuestions(db, runId).map((q) => q.answer?.text ?? null)).toEqual(["네", "네"]);
  });
});
