import {
  toAgentId,
  toPermissionRequestId,
  toQuestionId,
  toRunId,
  toRunnerProjectId,
  toTicketKey,
  toTrackerConnectionId,
  toTrackerKind,
  toTrackerProjectId,
} from "@ganger/core";
import {
  SecretBox,
  answerRunQuestion,
  assignRun,
  denyPermissionWait,
  markAnswerSent,
  markDenialSent,
  migrate,
  openDatabase,
  recordPermissionWaits,
  recordRunQuestions,
  resolvePermissionWaits,
  saveMapping,
  saveTrackerConnection,
  saveWorkspace,
  saveWorkspaceTrackerProject,
  toWorkspaceId,
} from "@ganger/db";
import type { Database } from "@ganger/db";
import type { RunId } from "@ganger/core";
import { describe, expect, it } from "vitest";
import { loadRunInputHistory } from "./input-history.js";

const origin = new Date("2026-11-30T00:00:00.000Z");
const at = (minute: number) => new Date(origin.getTime() + minute * 60_000);
const now = at(60);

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
  saveWorkspace(db, { id: toWorkspaceId("ws"), name: "Acme" });
  saveWorkspaceTrackerProject(db, {
    workspaceId: toWorkspaceId("ws"),
    connection,
    projectId: trackerProject,
    name: "Web",
    inProgressStateId: null,
  });
  saveMapping(db, { connection, trackerProject, runnerProject, agent });
  const assigned = assignRun(db, {
    ticket: { connection, key: toTicketKey("ACME-1") },
    trackerProject,
    runnerProject,
    agent,
  });
  if (!assigned.ok) throw new Error(assigned.reason);
  return { db, runId: assigned.run.id };
}

function ask(
  db: Database,
  runId: RunId,
  input: { id: string; kind?: "question" | "human-check"; body: string; options?: string[] },
  askedAt: Date,
) {
  recordRunQuestions(db, runId, [
    {
      id: toQuestionId(input.id),
      kind: input.kind ?? "question",
      body: input.body,
      options: input.options ?? [],
      askedAt,
    },
  ]);
}

function answer(
  db: Database,
  runId: RunId,
  input: { id: string; kind?: "question" | "human-check"; answer: string },
  answeredAt: Date,
  sentAt: Date | null,
) {
  const questionId = toQuestionId(input.id);
  answerRunQuestion(
    db,
    { runId, questionId, answer: input.answer, kind: input.kind ?? "question" },
    answeredAt,
  );
  if (sentAt !== null) markAnswerSent(db, { runId, questionId }, sentAt);
}

describe("loadRunInputHistory(GAN-19)", () => {
  it("질문·Human Check·Permission 을 처리한 때 최근 순으로 섞고, 기다리는 입력은 뺀다", () => {
    const { db, runId } = world();
    ask(
      db,
      runId,
      { id: "q-1", body: "샤드를 나눌까요?", options: ["4개로 나누기", "2개 그대로"] },
      at(1),
    );
    answer(db, runId, { id: "q-1", answer: "4개로 나누기" }, at(2), at(3));
    ask(db, runId, { id: "hc-1", kind: "human-check", body: "미리보기를 확인해 주세요" }, at(3));
    answer(
      db,
      runId,
      { id: "hc-1", kind: "human-check", answer: "고쳐 주세요\n\n로그인 버튼이 안 보여요" },
      at(4),
      at(4),
    );
    recordPermissionWaits(db, runId, [
      { id: toPermissionRequestId("p-1"), detail: "rm -rf .turbo", requestedAt: at(5) },
      { id: toPermissionRequestId("p-2"), detail: "gh run rerun 1", requestedAt: at(7) },
    ]);
    denyPermissionWait(
      db,
      { runId, permissionId: toPermissionRequestId("p-1"), reason: "캐시는 지우지 말아 주세요" },
      at(6),
    );
    markDenialSent(db, { runId, permissionId: toPermissionRequestId("p-1") }, at(6));
    resolvePermissionWaits(db, runId, [], at(8));
    ask(db, runId, { id: "q-2", body: "라벨을 바꿀까요?", options: ["바꾸기", "그대로"] }, at(8));
    answer(db, runId, { id: "q-2", answer: "runs-on 만 맞춰 주세요" }, at(9), at(9));
    ask(db, runId, { id: "q-3", body: "아직 답하지 않은 질문" }, at(10));
    ask(db, runId, { id: "q-4", body: "답했지만 전하는 중" }, at(10));
    answer(db, runId, { id: "q-4", answer: "좋아요" }, at(11), null);
    recordPermissionWaits(db, runId, [
      { id: toPermissionRequestId("p-3"), detail: "git push --force", requestedAt: at(12) },
    ]);

    const history = loadRunInputHistory(db, runId, now);

    expect(history?.map((item) => [item.kind, item.id])).toEqual([
      ["question", "q-2"],
      ["permission", "p-2"],
      ["permission", "p-1"],
      ["human-check", "hc-1"],
      ["question", "q-1"],
    ]);
    expect(history?.[0]).toMatchObject({
      title: "라벨을 바꿀까요?",
      choices: ["바꾸기", "그대로"],
      picked: null,
      written: "runs-on 만 맞춰 주세요",
      handledAt: at(9).toISOString(),
      handledAgoMs: now.getTime() - at(9).getTime(),
    });
    expect(history?.[1]).toMatchObject({
      detail: "gh run rerun 1",
      outcome: "allowed-on-runner",
      denyReason: null,
      handledAt: at(8).toISOString(),
    });
    expect(history?.[2]).toMatchObject({
      detail: "rm -rf .turbo",
      outcome: "denied",
      denyReason: "캐시는 지우지 말아 주세요",
      handledAt: at(6).toISOString(),
    });
    expect(history?.[3]).toMatchObject({
      title: "미리보기를 확인해 주세요",
      decision: "changes-requested",
      answer: "고쳐 주세요",
      note: "로그인 버튼이 안 보여요",
    });
    expect(history?.[4]).toMatchObject({
      picked: "4개로 나누기",
      written: null,
      note: null,
    });
  });

  it("고른 선택지에 덧붙인 말은 note 로, 이유 없는 거절은 denyReason 없이 담는다", () => {
    const { db, runId } = world();
    ask(db, runId, { id: "q-1", body: "어느 쪽으로 할까요?", options: ["왼쪽", "오른쪽"] }, at(1));
    answer(db, runId, { id: "q-1", answer: "왼쪽\n\n천천히 해 주세요" }, at(2), at(2));
    recordPermissionWaits(db, runId, [
      { id: toPermissionRequestId("p-1"), detail: "rm -rf /", requestedAt: at(3) },
    ]);
    denyPermissionWait(
      db,
      { runId, permissionId: toPermissionRequestId("p-1"), reason: "" },
      at(4),
    );
    markDenialSent(db, { runId, permissionId: toPermissionRequestId("p-1") }, at(4));

    expect(loadRunInputHistory(db, runId, now)).toEqual([
      expect.objectContaining({ kind: "permission", outcome: "denied", denyReason: null }),
      expect.objectContaining({ kind: "question", picked: "왼쪽", note: "천천히 해 주세요" }),
    ]);
  });

  it("거절을 러너에 전하기 전에 러너에서 풀린 Permission 은 러너에서 허용됨으로 남긴다", () => {
    const { db, runId } = world();
    recordPermissionWaits(db, runId, [
      { id: toPermissionRequestId("p-1"), detail: "pnpm build", requestedAt: at(1) },
    ]);
    denyPermissionWait(
      db,
      { runId, permissionId: toPermissionRequestId("p-1"), reason: "멈춰 주세요" },
      at(2),
    );
    expect(loadRunInputHistory(db, runId, now)).toEqual([]);
    resolvePermissionWaits(db, runId, [], at(3));

    expect(loadRunInputHistory(db, runId, now)).toEqual([
      expect.objectContaining({
        kind: "permission",
        id: "p-1",
        outcome: "allowed-on-runner",
        denyReason: null,
        handledAt: at(3).toISOString(),
      }),
    ]);
  });

  it("기록이 없으면 빈 목록, 없는 런이면 null 이다", () => {
    const { db, runId } = world();
    expect(loadRunInputHistory(db, runId, now)).toEqual([]);
    expect(loadRunInputHistory(db, toRunId("run-missing"), now)).toBeNull();
  });
});
