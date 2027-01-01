import {
  AGENT_RESULTS,
  toAgentMessageRequestId,
  toPermissionRequestId,
  toPullRequestId,
  toQuestionId,
} from "@ganger/core";
import type { AgentResult, RunId } from "@ganger/core";
import type { Database } from "@ganger/db";
import {
  changeRunState,
  completeLogTailRequest,
  getLogTailRequest,
  listRunPermissionWaits,
  listRunQuestions,
  markAnswerSent,
  markCancelRequestProcessed,
  recordAgentCheck,
  recordMcpAction,
  recordPermissionWaits,
  recordRunQuestions,
  requestAgentMessage,
  recordStartFailure,
  updateRunRecords,
} from "@ganger/db";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { endedCases, minutes, now, seedDatabase } from "../testing/seed";
import {
  AnswerRejectedError,
  answerInput,
  denyInput,
  submitAnswer,
  submitDenial,
} from "@ganger/app/home/actions";
import {
  cancelRunRequest,
  continueRunRequest,
  removeWorktreeRequest,
} from "@ganger/app/run-detail/actions";
import { loadRunDetail, requestRunLogTail, toCiView } from "@ganger/app/run-detail/load";
import { addExtraEnded, assign, extraEndedCases, startedOn, walk } from "./testing";
import type { RunDetail } from "@ganger/app/run-detail/model";

function detail(db: Parameters<typeof loadRunDetail>[0], id: RunId | undefined): RunDetail {
  if (id === undefined) throw new Error("no run id");
  const page = loadRunDetail(db, id, now);
  if (page.kind !== "found") throw new Error(`run ${id} not found`);
  return page.run;
}

const TEAM_RESULTS: ReadonlySet<AgentResult> = new Set([
  "reported-partial",
  "team-stopped",
  "team-failed",
]);

describe("loadRunDetail", () => {
  it("모르는 런이면 not-found 다", () => {
    const { db } = seedDatabase();
    expect(loadRunDetail(db, "run-missing", now)).toEqual({ kind: "not-found" });
  });

  it("에이전트 런의 결과 아홉과 PR 상태 넷에 core 로 계산한 요약 결과(Canceled 포함)를 담는다", () => {
    const { db, ids } = seedDatabase();
    const extra = addExtraEnded(db);
    const cases = [
      ...endedCases.map((c) => ({ ...c, id: ids.get(c.key) })),
      ...extraEndedCases.map((c) => ({ ...c, id: extra.get(c.key) })),
    ];
    for (const c of cases) {
      expect({ key: c.key, status: detail(db, c.id).status }).toMatchObject({
        key: c.key,
        status: {
          state: "ended",
          agentResult: c.agentResult,
          prState: c.prState,
          summary: c.summary,
        },
      });
    }
    expect(new Set(cases.map((c) => c.agentResult))).toEqual(
      new Set(AGENT_RESULTS.filter((result) => !TEAM_RESULTS.has(result))),
    );
    expect(new Set(cases.map((c) => c.prState)).size).toBe(4);
  });

  it("러너에 닿지 못한 채 끝난 취소 런은 워크트리를 남긴 이유를 담는다(Q82.21)", () => {
    const { db } = seedDatabase();
    const extra = addExtraEnded(db);
    expect(detail(db, extra.get("ACME-22")).status).toMatchObject({
      summary: "canceled",
      keptWorktree: { reason: "runner-unreached", removing: false },
    });
    expect(detail(db, extra.get("ACME-21")).status).toMatchObject({ keptWorktree: null });
    expect(detail(db, extra.get("ACME-23")).status).toMatchObject({ keptWorktree: null });
  });

  it("Succeeded 인데 PR 이 없으면 워크트리를 남긴 이유가 PR 없음이다 (0145 R7-2)", () => {
    const { db } = seedDatabase();
    const id = assign(db, "ACME-32", 60);
    walk(db, id, 60, [
      startedOn("ACME-32"),
      { to: "ended", agentResult: "reported-success", prState: "none" },
    ]);
    expect(detail(db, id).status).toMatchObject({
      summary: "succeeded",
      keptWorktree: { reason: "no-pr", removing: false },
    });
  });

  it("worker 가 남긴 워크트리는 그 이유를 담고, 지우기를 요청하면 지우는 중이며, 지우면 사라진다 (0145 R7)", () => {
    const { db, ids } = seedDatabase();
    const id = ids.get("ACME-3");
    if (id === undefined) throw new Error("no ACME-3");
    expect(detail(db, id).status).toMatchObject({ keptWorktree: null });
    updateRunRecords(db, id, { worktreeKept: "uncommitted-changes" });
    expect(detail(db, id).status).toMatchObject({
      keptWorktree: { reason: "uncommitted-changes", removing: false },
    });
    expect(removeWorktreeRequest(db, id, minutes(110))).toEqual({ ok: true });
    expect(detail(db, id).status).toMatchObject({
      keptWorktree: { reason: "uncommitted-changes", removing: true },
    });
    updateRunRecords(db, id, { worktreeRemovedAt: minutes(111) });
    expect(detail(db, id).status).toMatchObject({ keptWorktree: null });
    expect(removeWorktreeRequest(db, id, minutes(112))).toEqual({
      ok: false,
      reason: "nothing-to-remove",
    });
  });

  it("시작하지 않고 끝난 런은 브랜치·워크트리가 없고 실행 시간이 0 이다(Q82.10·Q82.20)", () => {
    const { db } = seedDatabase();
    const extra = addExtraEnded(db);
    expect(detail(db, extra.get("ACME-23"))).toMatchObject({
      branch: null,
      worktree: null,
      startedAt: null,
      waitMs: 60_000,
      executionMs: 0,
      startError: null,
    });
  });

  it("시작할 수 없음으로 끝난 런은 마지막 시작 오류를 담는다(Q86)", () => {
    const { db } = seedDatabase();
    const id = assign(db, "ACME-30", 60);
    recordStartFailure(db, id, { failures: 3, error: "worker-start: project not found" });
    walk(db, id, 60, [{ to: "ended", agentResult: "could-not-start", prState: "none" }]);
    expect(detail(db, id)).toMatchObject({
      startError: "worker-start: project not found",
      status: { agentResult: "could-not-start", summary: "failed" },
    });
  });

  it("완료 보고 본문을 담는다(Q82.2)", () => {
    const { db } = seedDatabase();
    const id = assign(db, "ACME-31", 60);
    walk(db, id, 60, [
      startedOn("ACME-31"),
      {
        to: "ended",
        agentResult: "reported-failure",
        prState: "open",
        reportBody: "테스트 하나를 고치지 못했어요.",
      },
    ]);
    expect(detail(db, id)).toMatchObject({
      report: "테스트 하나를 고치지 못했어요.",
      status: { agentResult: "reported-failure", prState: "open", summary: "failed" },
    });
  });

  it("러너 연결 끊김 런은 워크트리를 지우기 전까지 남긴 이유를 담는다(Q75)", () => {
    const { db, ids } = seedDatabase();
    const id = ids.get("ACME-5");
    expect(detail(db, id).status).toMatchObject({
      keptWorktree: { reason: "runner-disconnected", removing: false },
    });
    expect(detail(db, ids.get("ACME-3")).status).toMatchObject({ keptWorktree: null });
    if (id === undefined) throw new Error("no ACME-5");
    updateRunRecords(db, id, { worktreeRemovedAt: minutes(100) });
    expect(detail(db, id).status).toMatchObject({ keptWorktree: null });
  });

  it("Disconnected 런은 ssh 가 실패하기 시작한 시각을 담고 타임라인에 남긴다(Q50·Q67)", () => {
    const { db, ids } = seedDatabase();
    const id = ids.get("ACME-12");
    if (id === undefined) throw new Error("no ACME-12");
    updateRunRecords(db, id, { unreachableSince: minutes(40) });
    const run = detail(db, id);
    expect(run.status).toEqual({
      state: "disconnected",
      unreachableSince: minutes(40).toISOString(),
      paused: false,
    });
    expect(run.timeline.map((e) => e.kind)).toEqual([
      "assigned",
      "started",
      "disconnected",
      "unreachable",
    ]);
  });

  it("타임라인은 할당·시작·입력 기다림·연결 끊김·다시 연결·종료와 이후 PR 상태를 시각 순서로 담는다", () => {
    const { db } = seedDatabase();
    const id = assign(db, "ACME-40", 50);
    walk(db, id, 50, [
      startedOn("ACME-40"),
      { to: "waiting-for-input" },
      { to: "disconnected" },
      { to: "waiting-for-input" },
      { to: "running" },
      { to: "ended", agentResult: "reported-success", prState: "open" },
    ]);
    updateRunRecords(db, id, { laterPrState: { state: "merged", at: minutes(70) } });

    const run = detail(db, id);
    expect(run.timeline).toEqual([
      { kind: "assigned", side: "axis", at: minutes(50).toISOString() },
      { kind: "started", side: "axis", at: minutes(51).toISOString() },
      { kind: "waiting-for-input", side: "axis", at: minutes(52).toISOString() },
      { kind: "disconnected", side: "axis", at: minutes(53).toISOString() },
      { kind: "reconnected", side: "axis", at: minutes(54).toISOString() },
      { kind: "resumed", side: "axis", at: minutes(55).toISOString() },
      {
        kind: "ended",
        side: "axis",
        agentResult: "reported-success",
        at: minutes(56).toISOString(),
      },
      { kind: "later-pr", side: "axis", state: "merged", at: minutes(70).toISOString() },
    ]);
    expect(run.status).toMatchObject({
      laterPrState: { state: "merged", at: minutes(70).toISOString() },
    });
  });

  it("PR 열림·머지 시각이 있으면 타임라인에 PR 열림·머지 사건을 시각 순서로 담고, 머지가 있으면 이후 PR 머지 줄은 빼다", () => {
    const { db } = seedDatabase();
    const id = assign(db, "ACME-40", 50);
    walk(db, id, 50, [
      startedOn("ACME-40"),
      { to: "ended", agentResult: "reported-success", prState: "open" },
    ]);
    updateRunRecords(db, id, {
      pullRequest: {
        id: toPullRequestId("pr-40"),
        displayId: "#40",
        url: "https://example.com/acme/web/pull/40",
        ci: "success",
        checkedAt: minutes(52),
        openedAt: minutes(51),
        mergedAt: minutes(60),
      },
      laterPrState: { state: "merged", at: minutes(70) },
    });

    expect(detail(db, id).timeline).toEqual([
      { kind: "assigned", side: "axis", at: minutes(50).toISOString() },
      { kind: "started", side: "axis", at: minutes(51).toISOString() },
      { kind: "pr-opened", side: "axis", displayId: "#40", at: minutes(51).toISOString() },
      {
        kind: "ended",
        side: "axis",
        agentResult: "reported-success",
        at: minutes(52).toISOString(),
      },
      { kind: "merged", side: "axis", displayId: "#40", at: minutes(60).toISOString() },
    ]);
  });

  it("PR 열림·머지 시각을 모르면 그 사건을 만들지 않고 이후 PR 상태를 그대로 담는다", () => {
    const { db } = seedDatabase();
    const id = assign(db, "ACME-40", 50);
    walk(db, id, 50, [
      startedOn("ACME-40"),
      { to: "ended", agentResult: "reported-success", prState: "open" },
    ]);
    updateRunRecords(db, id, {
      pullRequest: {
        id: toPullRequestId("pr-40"),
        displayId: "#40",
        url: "https://example.com/acme/web/pull/40",
        ci: "success",
        checkedAt: minutes(52),
      },
      laterPrState: { state: "merged", at: minutes(70) },
    });

    const kinds = detail(db, id).timeline.map((event) => event.kind);
    expect(kinds).not.toContain("pr-opened");
    expect(kinds).not.toContain("merged");
    expect(kinds).toContain("later-pr");
  });

  it("대기 시간과 실행 시간을 나눠 담는다(Q59)", () => {
    const { db, ids } = seedDatabase();
    expect(detail(db, ids.get("ACME-2"))).toMatchObject({
      waitMs: 60_000,
      executionMs: 29 * 60_000,
    });
    expect(detail(db, ids.get("ACME-13"))).toMatchObject({ executionMs: null, worktree: null });
  });

  it("PR 과 CI 상태를 담고, 볼 수 없는 CI 는 요약 결과를 바꾸지 않는다(Q79)", () => {
    const { db, ids } = seedDatabase();
    const id = ids.get("ACME-2");
    if (id === undefined) throw new Error("no ACME-2");
    expect(detail(db, id).pullRequest).toEqual({
      displayId: "#2",
      url: "https://example.com/acme/web/pull/2",
      ci: "success",
      signals: null,
    });
    expect(toCiView("failure")).toBe("failure");
    expect(toCiView("unavailable")).toBe("unavailable");
    expect(toCiView("something-new")).toBe("unknown");
    updateRunRecords(db, id, {
      pullRequest: {
        id: toPullRequestId("pr-2"),
        displayId: "#2",
        url: "javascript:alert(1)",
        ci: "success",
        checkedAt: minutes(40),
      },
    });
    expect(detail(db, id).pullRequest).toBeNull();
  });

  it("CI 상태를 볼 수 없어도 요약 결과는 그대로다(Q79)", () => {
    const { db, ids } = seedDatabase();
    const id = ids.get("ACME-2");
    if (id === undefined) throw new Error("no ACME-2");
    updateRunRecords(db, id, {
      pullRequest: {
        id: toPullRequestId("pr-2"),
        displayId: "#2",
        url: "https://example.com/acme/web/pull/2",
        ci: "unavailable",
        checkedAt: minutes(40),
      },
    });
    expect(detail(db, id)).toMatchObject({
      pullRequest: { ci: "unavailable" },
      status: { summary: "failed" },
    });
  });

  it("같은 티켓의 다른 런을 새 것부터 담는다", () => {
    const { db, ids } = seedDatabase();
    const first = ids.get("ACME-1");
    if (first === undefined) throw new Error("no ACME-1");
    const again = assign(db, "ACME-1", 90);
    expect(detail(db, again).otherRuns).toEqual([
      { id: first, assignedAt: minutes(1).toISOString(), state: "ended", summary: "succeeded" },
    ]);
    expect(detail(db, first).otherRuns.map((o) => o.id)).toEqual([again]);
  });
});

describe("로그 꼬리(Q46·Q61)", () => {
  it("화면을 열면 요청이 DB 에 하나 생기고, worker 가 쓴 결과가 보인다", () => {
    const { db, ids } = seedDatabase();
    const id = ids.get("ACME-10");
    if (id === undefined) throw new Error("no ACME-10");
    expect(getLogTailRequest(db, id)).toBeNull();

    expect(requestRunLogTail(db, id, minutes(100))).toBe(true);
    expect(getLogTailRequest(db, id)).toEqual({ status: "pending", requestedAt: minutes(100) });
    expect(detail(db, id).log).toEqual({ kind: "pending" });

    completeLogTailRequest(db, {
      runId: id,
      requestedAt: minutes(100),
      completedAt: minutes(101),
      lines: ["build ok", "tests ok"],
    });
    expect(detail(db, id).log).toEqual({
      kind: "done",
      lines: ["build ok", "tests ok"],
      at: minutes(101).toISOString(),
    });
  });

  it("worker 가 가져오지 못했으면 그 오류를 담는다", () => {
    const { db, ids } = seedDatabase();
    const id = ids.get("ACME-11");
    if (id === undefined) throw new Error("no ACME-11");
    requestRunLogTail(db, id, minutes(100));
    completeLogTailRequest(db, {
      runId: id,
      requestedAt: minutes(100),
      completedAt: minutes(101),
      error: "ssh timeout",
    });
    expect(detail(db, id).log).toEqual({
      kind: "failed",
      error: "ssh timeout",
      at: minutes(101).toISOString(),
    });
  });

  it("Queued 와 Ended 런은 요청하지 않는다. Ended 는 저장한 마지막 줄을 보인다", () => {
    const { db, ids } = seedDatabase();
    const queued = ids.get("ACME-13");
    const ended = ids.get("ACME-1");
    if (queued === undefined || ended === undefined) throw new Error("missing runs");
    expect(requestRunLogTail(db, queued, minutes(100))).toBe(false);
    expect(requestRunLogTail(db, ended, minutes(100))).toBe(false);
    expect(requestRunLogTail(db, "run-missing", minutes(100))).toBe(false);
    expect(getLogTailRequest(db, queued)).toBeNull();
    expect(getLogTailRequest(db, ended)).toBeNull();

    expect(detail(db, queued).log).toEqual({ kind: "none" });
    updateRunRecords(db, ended, { lastLog: ["done", "pushed"] });
    expect(detail(db, ended).log).toEqual({ kind: "stored", lines: ["done", "pushed"] });
  });
});

describe("질문과 답(Q82.3)", () => {
  function waitingWithQuestion() {
    const { db, ids } = seedDatabase();
    const id = ids.get("ACME-11");
    if (id === undefined) throw new Error("no ACME-11");
    recordRunQuestions(db, id, [
      {
        id: toQuestionId("q-1"),
        body: "마이그레이션을 지금 돌릴까요?",
        options: ["돌려 주세요", "멈춰 주세요"],
        askedAt: minutes(60),
      },
    ]);
    return { db, id };
  }

  function answer(db: Database, runId: string, questionId: string, text: string, at: number) {
    submitAnswer(db, answerInput.parse({ runId, questionId, answer: text }), minutes(at));
  }

  it("질문으로 기다리는 런은 질문 내용과 선택지를 담는다", () => {
    const { db, id } = waitingWithQuestion();
    expect(detail(db, id).status).toEqual({
      state: "waiting-for-input",
      input: {
        kind: "question",
        questionId: "q-1",
        body: "마이그레이션을 지금 돌릴까요?",
        choices: ["돌려 주세요", "멈춰 주세요"],
        answered: false,
      },
      inputSince: minutes(60).toISOString(),
    });
  });

  it("답하면 DB 에 답이 하나 생기고, 지난 질문과 답은 타임라인에 남는다", () => {
    const { db, id } = waitingWithQuestion();
    answer(db, id, "q-1", " 돌려 주세요 ", 61);
    expect(listRunQuestions(db, id).map((q) => q.answer)).toEqual([
      { text: "돌려 주세요", answeredAt: minutes(61), sentAt: null },
    ]);
    expect(() => answer(db, id, "q-1", "멈춰 주세요", 62)).toThrow(AnswerRejectedError);
    expect(listRunQuestions(db, id)).toHaveLength(1);

    const run = detail(db, id);
    expect(run.status).toMatchObject({ input: { kind: "question", answered: true } });
    expect(run.timeline.filter((e) => e.kind === "question" || e.kind === "answer")).toEqual([
      {
        kind: "question",
        side: "agent",
        body: "마이그레이션을 지금 돌릴까요?",
        fullBody: "마이그레이션을 지금 돌릴까요?",
        choices: ["돌려 주세요", "멈춰 주세요"],
        chosen: "돌려 주세요",
        at: minutes(60).toISOString(),
      },
      {
        kind: "answer",
        side: "operator",
        body: "돌려 주세요",
        askedAt: minutes(60).toISOString(),
        at: minutes(61).toISOString(),
      },
    ]);
    markAnswerSent(db, { runId: id, questionId: toQuestionId("q-1") }, minutes(63));
    expect(detail(db, id).status).toEqual({
      state: "waiting-for-input",
      input: { kind: "unknown" },
      inputSince: null,
    });
  });

  it("빈 답과 모르는 질문은 받지 않는다", () => {
    const { db, id } = waitingWithQuestion();
    expect(() => answer(db, id, "q-1", "  ", 61)).toThrow(z.ZodError);
    expect(() => answer(db, id, "q-9", "네", 61)).toThrow(AnswerRejectedError);
    expect(listRunQuestions(db, id)[0]?.answer).toBeNull();
  });
});

describe("권한 대기(Q82.4)", () => {
  function waitingForPermission() {
    const { db, ids } = seedDatabase();
    const id = ids.get("ACME-11");
    if (id === undefined) throw new Error("no ACME-11");
    recordPermissionWaits(db, id, [
      {
        id: toPermissionRequestId("perm-1"),
        detail: "Bash: rm -rf node_modules",
        requestedAt: minutes(60),
      },
    ]);
    return { db, id };
  }

  it("권한 대기 런은 무엇을 허용하려는지 담는다", () => {
    const { db, id } = waitingForPermission();
    expect(detail(db, id).status).toEqual({
      state: "waiting-for-input",
      input: {
        kind: "permission",
        promptId: "perm-1",
        detail: "Bash: rm -rf node_modules",
        denied: false,
      },
      inputSince: minutes(60).toISOString(),
    });
  });

  it("거절하면 DB 에 거절이 하나 생기고 타임라인에 남는다", () => {
    const { db, id } = waitingForPermission();
    submitDenial(
      db,
      denyInput.parse({ runId: id, promptId: "perm-1", reason: "지우지 말고 캐시만 비워 주세요" }),
      minutes(61),
    );
    expect(listRunPermissionWaits(db, id).map((w) => w.denial)).toEqual([
      { reason: "지우지 말고 캐시만 비워 주세요", deniedAt: minutes(61), sentAt: null },
    ]);
    const run = detail(db, id);
    expect(run.status).toMatchObject({ input: { kind: "permission", denied: true } });
    expect(run.timeline.filter((e) => e.kind === "permission" || e.kind === "denied")).toEqual([
      {
        kind: "permission",
        side: "agent",
        body: "Bash: rm -rf node_modules",
        at: minutes(60).toISOString(),
      },
      {
        kind: "denied",
        side: "operator",
        body: "지우지 말고 캐시만 비워 주세요",
        at: minutes(61).toISOString(),
      },
    ]);
  });
});

describe("취소(Q77·Q82.8·Q82.21)", () => {
  it("끝나지 않은 런은 취소 요청이 하나 생기고 취소 중이다", () => {
    const { db, ids } = seedDatabase();
    for (const key of ["ACME-10", "ACME-11", "ACME-12", "ACME-13"]) {
      const id = ids.get(key);
      if (id === undefined) throw new Error(`no ${key}`);
      expect(detail(db, id).cancelPending).toBe(false);
      expect(cancelRunRequest(db, id, minutes(100))).toEqual({ ok: true });
      expect(cancelRunRequest(db, id, minutes(101))).toEqual({ ok: true });
      const run = detail(db, id);
      expect(run.cancelPending).toBe(true);
      expect(run.timeline.filter((e) => e.kind === "cancel-requested")).toEqual([
        { kind: "cancel-requested", side: "axis", at: minutes(100).toISOString() },
      ]);
    }
  });

  it("Ended 런의 취소는 거부한다", () => {
    const { db, ids } = seedDatabase();
    const id = ids.get("ACME-1");
    if (id === undefined) throw new Error("no ACME-1");
    expect(cancelRunRequest(db, id, minutes(100))).toEqual({ ok: false, reason: "already-ended" });
    expect(detail(db, id).cancelPending).toBe(false);
  });

  it("worker 가 처리하면 취소 중이 사라지고 종료로 남는다", () => {
    const { db, ids } = seedDatabase();
    const id = ids.get("ACME-13");
    if (id === undefined) throw new Error("no ACME-13");
    cancelRunRequest(db, id, minutes(100));
    const ended = changeRunState(
      db,
      id,
      { to: "ended", agentResult: "canceled", prState: "none" },
      minutes(101),
    );
    if (!ended.ok) throw new Error(JSON.stringify(ended));
    markCancelRequestProcessed(db, id, minutes(101));
    const run = detail(db, id);
    expect(run.cancelPending).toBe(false);
    expect(run.status).toMatchObject({ agentResult: "canceled", summary: "canceled" });
    expect(run.timeline.slice(-2)).toEqual([
      { kind: "cancel-requested", side: "axis", at: minutes(100).toISOString() },
      { kind: "ended", side: "axis", agentResult: "canceled", at: minutes(101).toISOString() },
    ]);
  });

  it("다른 결과로 끝나 처리되지 않은 요청이 남아도 Ended 런은 취소 중이 아니다(Q82.21)", () => {
    const { db, ids } = seedDatabase();
    const id = ids.get("ACME-10");
    if (id === undefined) throw new Error("no ACME-10");
    cancelRunRequest(db, id, minutes(100));
    const ended = changeRunState(
      db,
      id,
      { to: "ended", agentResult: "reported-success", prState: "merged" },
      minutes(101),
    );
    if (!ended.ok) throw new Error(JSON.stringify(ended));
    const run = detail(db, id);
    expect(run.cancelPending).toBe(false);
    expect(run.timeline.filter((e) => e.kind === "cancel-requested")).toEqual([
      { kind: "cancel-requested", side: "axis", at: minutes(100).toISOString() },
    ]);
  });
});

describe("주고받은 말(GAN-46)", () => {
  function exchangedRun() {
    const { db } = seedDatabase();
    const id = assign(db, "ACME-46", 50);
    walk(db, id, 50, [startedOn("ACME-46")]);
    recordRunQuestions(db, id, [
      {
        id: toQuestionId("q-46"),
        body: "마이그레이션을 지금 돌릴까요?",
        options: ["돌려 주세요", "멈춰 주세요"],
        askedAt: minutes(53),
      },
      {
        id: toQuestionId("hc-46"),
        kind: "human-check",
        body: "PR #46 화면을 확인해 주세요",
        options: [],
        askedAt: minutes(56),
      },
    ]);
    submitAnswer(
      db,
      answerInput.parse({ runId: id, questionId: "q-46", answer: "멈춰 주세요" }),
      minutes(54),
    );
    recordPermissionWaits(db, id, [
      {
        id: toPermissionRequestId("perm-46"),
        detail: "Bash: rm -rf dist",
        requestedAt: minutes(57),
      },
    ]);
    submitDenial(
      db,
      denyInput.parse({ runId: id, promptId: "perm-46", reason: "dist는 남겨 주세요" }),
      minutes(58),
    );
    const message = requestAgentMessage(
      db,
      id,
      { requestId: toAgentMessageRequestId("message-46"), body: "테스트도 돌려 주세요" },
      minutes(55),
    );
    if (!message.ok) throw new Error("message not requested");
    recordMcpAction(db, {
      at: minutes(59),
      client: "hermes",
      tool: "request_run_log",
      target: "ACME-46",
      runId: id,
      outcome: "done",
      reason: null,
    });
    changeRunState(
      db,
      id,
      {
        to: "ended",
        agentResult: "reported-success",
        prState: "open",
        reportBody: "마이그레이션 없이 고쳤어요.",
      },
      minutes(60),
    );
    updateRunRecords(db, id, {
      pullRequest: {
        id: toPullRequestId("pr-46"),
        displayId: "#46",
        url: "https://example.com/acme/web/pull/46",
        ci: "success",
        checkedAt: minutes(61),
        openedAt: minutes(59),
        mergedAt: minutes(62),
      },
    });
    return { db, id };
  }

  it("사건마다 쪽을 싣는다: 질문·Human Check·Permission·보고는 에이전트, 답·거절·보낸 말·MCP는 운영자, 상태 변화·PR은 축이다", () => {
    const { db, id } = exchangedRun();
    expect(detail(db, id).timeline.map((event) => [event.kind, event.side])).toEqual([
      ["assigned", "axis"],
      ["started", "axis"],
      ["question", "agent"],
      ["answer", "operator"],
      ["operator-message", "operator"],
      ["human-check", "agent"],
      ["permission", "agent"],
      ["denied", "operator"],
      ["mcp", "operator"],
      ["pr-opened", "axis"],
      ["report", "agent"],
      ["ended", "axis"],
      ["merged", "axis"],
    ]);
  });

  it("질문은 고를 수 있던 답과 고른 답을, 답은 질문한 때를, 보고는 끝남 사건의 보고 본문을 싣는다", () => {
    const { db, id } = exchangedRun();
    const timeline = detail(db, id).timeline;
    expect(timeline.find((event) => event.kind === "question")).toMatchObject({
      choices: ["돌려 주세요", "멈춰 주세요"],
      chosen: "멈춰 주세요",
    });
    expect(timeline.find((event) => event.kind === "answer")).toMatchObject({
      askedAt: minutes(53).toISOString(),
      at: minutes(54).toISOString(),
    });
    expect(timeline.find((event) => event.kind === "report")).toEqual({
      kind: "report",
      side: "agent",
      body: "마이그레이션 없이 고쳤어요.",
      at: minutes(60).toISOString(),
    });
  });

  it("주고받음 수는 에이전트 쪽과 운영자 쪽 사건 수를 더한 값이다", () => {
    const { db, id } = exchangedRun();
    const run = detail(db, id);
    const agent = run.timeline.filter((event) => event.side === "agent").length;
    const operator = run.timeline.filter((event) => event.side === "operator").length;
    expect([agent, operator]).toEqual([4, 4]);
    expect(run.exchangeCount).toBe(agent + operator);
  });

  it("보고가 없거나 빈 끝난 런에는 보고 사건이 없다", () => {
    const { db } = seedDatabase();
    const id = assign(db, "ACME-47", 50);
    walk(db, id, 50, [
      startedOn("ACME-47"),
      { to: "ended", agentResult: "ended-without-report", prState: "none", reportBody: "  " },
    ]);
    expect(detail(db, id).timeline.map((event) => event.kind)).toEqual([
      "assigned",
      "started",
      "ended",
    ]);
  });

  const LAST_LOG = [
    "[assistant] 마이그레이션 파일을 읽었어요",
    "[user] 결과",
    "[assistant] 돌려도 될지 물어볼게요",
    "[assistant]   ",
    "[tool] done",
  ];

  it("입력을 기다리다 멈춘 런은 끝남 사건에 마지막 출력의 마지막 비어 있지 않은 [assistant] 줄 하나만 붙인다", () => {
    const { db } = seedDatabase();
    const id = assign(db, "ACME-48", 50);
    walk(db, id, 50, [
      startedOn("ACME-48"),
      { to: "waiting-for-input" },
      { to: "ended", agentResult: "stopped-waiting-for-input", prState: "none" },
    ]);
    updateRunRecords(db, id, { lastLog: LAST_LOG });
    const timeline = detail(db, id).timeline;
    expect(timeline.find((event) => event.kind === "ended")).toEqual({
      kind: "ended",
      side: "axis",
      agentResult: "stopped-waiting-for-input",
      lastLine: "돌려도 될지 물어볼게요",
      at: minutes(53).toISOString(),
    });
    expect(timeline.filter((event) => "lastLine" in event)).toHaveLength(1);
  });

  it("멈춤 알림에서 온 접두 없는 터미널 출력은 멈춤 사건에 붙이지 않는다", () => {
    const { db } = seedDatabase();
    const id = assign(db, "ACME-52", 50);
    walk(db, id, 50, [startedOn("ACME-52"), { to: "paused", source: "unreported" }]);
    updateRunRecords(db, id, {
      lastLog: ["로그인 버튼 색을 고쳤어요.", "", "- `src/login.tsx` 를 바꿨어요.", "❯"],
    });
    const run = detail(db, id);
    expect(run.timeline.filter((event) => "lastLine" in event)).toEqual([]);
    expect(run.status).toMatchObject({
      lastOutput: ["로그인 버튼 색을 고쳤어요.", "", "- `src/login.tsx` 를 바꿨어요.", "❯"],
    });
  });

  it("보고 없이 멈춘 런은 마지막 멈춤 사건에 그 줄을 붙이고, 운영자가 멈춘 런과 성공한 런에는 붙이지 않는다", () => {
    const { db } = seedDatabase();
    const unreported = assign(db, "ACME-49", 50);
    walk(db, unreported, 50, [
      startedOn("ACME-49"),
      { to: "paused", source: "unreported" },
      { to: "running" },
      { to: "paused", source: "unreported" },
    ]);
    updateRunRecords(db, unreported, { lastLog: LAST_LOG });
    const paused = detail(db, unreported).timeline.filter((event) => event.kind === "paused");
    expect(paused.map((event) => ("lastLine" in event ? event.lastLine : null))).toEqual([
      null,
      "돌려도 될지 물어볼게요",
    ]);

    const byOperator = assign(db, "ACME-50", 70);
    walk(db, byOperator, 70, [startedOn("ACME-50"), { to: "paused", source: "operator" }]);
    updateRunRecords(db, byOperator, { lastLog: LAST_LOG });
    const succeeded = assign(db, "ACME-51", 80);
    walk(db, succeeded, 80, [
      startedOn("ACME-51"),
      { to: "ended", agentResult: "reported-success", prState: "none" },
    ]);
    updateRunRecords(db, succeeded, { lastLog: LAST_LOG });
    for (const runId of [byOperator, succeeded]) {
      expect(detail(db, runId).timeline.filter((event) => "lastLine" in event)).toEqual([]);
    }
  });
});

describe("이어서 맡긴 런 체인(GAN-47)", () => {
  const HUMAN_CHECK = {
    id: toQuestionId("hc-1"),
    kind: "human-check" as const,
    body: "PR을 머지해도 될까요?",
    options: [],
  };

  function keepForContinue(db: Database, id: RunId) {
    updateRunRecords(db, id, { worktreeKept: "unpushed-commits" });
    recordAgentCheck(db, id, "gone", { stopHandled: true });
  }

  function stoppedWaitingOnHumanCheck(db: Database, key: string) {
    const id = assign(db, key, 10);
    walk(db, id, 10, [
      startedOn(key),
      { to: "waiting-for-input" },
      { to: "ended", agentResult: "stopped-waiting-for-input", prState: "none" },
    ]);
    recordRunQuestions(db, id, [{ ...HUMAN_CHECK, askedAt: minutes(12) }]);
    keepForContinue(db, id);
    return id;
  }

  function continueAt(db: Database, from: RunId, message: string, at: number): RunId {
    const result = continueRunRequest(db, from, message, minutes(at));
    if (!result.ok) throw new Error(result.reason);
    return result.runId;
  }

  function threeRuns() {
    const { db } = seedDatabase();
    const first = stoppedWaitingOnHumanCheck(db, "ACME-70");
    const second = continueAt(db, first, "확인했어요. 머지해 주세요.", 40);
    walk(db, second, 40, [
      startedOn("ACME-70"),
      { to: "ended", agentResult: "reported-failure", prState: "none" },
    ]);
    keepForContinue(db, second);
    const third = continueAt(db, second, "테스트를 고쳐 주세요.", 60);
    walk(db, third, 60, [startedOn("ACME-70")]);
    return { db, first, second, third };
  }

  const continuedOf = (run: RunDetail, id: RunId) =>
    run.chain.runs
      .find((segment) => segment.id === id)
      ?.timeline.find((e) => e.kind === "continued");

  it("앞·뒤·중간 런 어디서 열어도 같은 체인을 같은 순서와 런 번호로 담는다", () => {
    const { db, first, second, third } = threeRuns();
    const shape = (id: RunId) =>
      detail(db, id).chain.runs.map(({ id: runId, number, continued }) => ({
        id: runId,
        number,
        continued,
      }));
    const expected = [
      { id: first, number: 1, continued: false },
      { id: second, number: 2, continued: true },
      { id: third, number: 3, continued: true },
    ];
    expect(shape(first)).toEqual(expected);
    expect(shape(second)).toEqual(expected);
    expect(shape(third)).toEqual(expected);
  });

  it("이어서 맡김 말을 다음 런 맡김 시각에 운영자 쪽 사건으로 싣는다", () => {
    const { db, first, second, third } = threeRuns();
    const run = detail(db, first);
    expect(continuedOf(run, first)).toBeUndefined();
    expect(continuedOf(run, second)).toMatchObject({
      side: "operator",
      body: "확인했어요. 머지해 주세요.",
      at: minutes(40).toISOString(),
    });
    expect(continuedOf(run, third)).toMatchObject({
      body: "테스트를 고쳐 주세요.",
      at: minutes(60).toISOString(),
    });
  });

  it("앞 런이 답 없는 Human Check로 기다리다 끝났으면 이어서 맡김 말을 그 답으로 짝짓는다", () => {
    const { db, first, second, third } = threeRuns();
    const run = detail(db, second);
    expect(continuedOf(run, second)).toMatchObject({
      answers: { kind: "human-check", askedAt: minutes(12).toISOString() },
    });
    expect(continuedOf(run, third)).toMatchObject({ answers: null });
    expect(detail(db, first).chain).toEqual(run.chain);
  });

  it("앞 런이 답을 받고 정상으로 끝났으면 짝 없이 이어서 맡김이다", () => {
    const { db } = seedDatabase();
    const first = assign(db, "ACME-71", 10);
    walk(db, first, 10, [startedOn("ACME-71"), { to: "waiting-for-input" }]);
    recordRunQuestions(db, first, [
      { id: toQuestionId("q-71"), body: "돌릴까요?", options: ["네"], askedAt: minutes(12) },
    ]);
    submitAnswer(
      db,
      answerInput.parse({ runId: first, questionId: "q-71", answer: "네" }),
      minutes(14),
    );
    walk(db, first, 14, [
      { to: "running" },
      { to: "ended", agentResult: "reported-failure", prState: "none" },
    ]);
    keepForContinue(db, first);
    const second = continueAt(db, first, "다시 해 주세요.", 40);
    expect(continuedOf(detail(db, second), second)).toMatchObject({
      body: "다시 해 주세요.",
      answers: null,
    });
  });

  it("답 없는 질문이 여럿이면 마지막으로 물은 것과 짝짓는다", () => {
    const { db } = seedDatabase();
    const first = stoppedWaitingOnHumanCheck(db, "ACME-72");
    recordRunQuestions(db, first, [
      {
        id: toQuestionId("q-later"),
        body: "어느 브랜치로 할까요?",
        options: ["main", "develop"],
        askedAt: minutes(12.5),
      },
    ]);
    const second = continueAt(db, first, "develop으로 해 주세요.", 40);
    expect(continuedOf(detail(db, second), second)).toMatchObject({
      answers: { kind: "question", askedAt: minutes(12.5).toISOString() },
    });
  });

  it("Permission으로 기다리다 끝난 런은 앞서 남은 답 없는 질문이 있어도 짝짓지 않는다", () => {
    const { db } = seedDatabase();
    const first = assign(db, "ACME-73", 10);
    walk(db, first, 10, [
      startedOn("ACME-73"),
      { to: "waiting-for-input" },
      { to: "ended", agentResult: "stopped-waiting-for-input", prState: "none" },
    ]);
    recordRunQuestions(db, first, [{ ...HUMAN_CHECK, askedAt: minutes(11.5) }]);
    recordPermissionWaits(db, first, [
      {
        id: toPermissionRequestId("perm-73"),
        detail: "Bash: rm -rf dist",
        requestedAt: minutes(12),
      },
    ]);
    keepForContinue(db, first);
    const second = continueAt(db, first, "지워도 돼요.", 40);
    expect(continuedOf(detail(db, second), second)).toMatchObject({ answers: null });
  });

  it("일한 시간 합계와 주고받음 수는 체인 전체로 세고, 지금 런의 값은 그대로 둔다", () => {
    const { db, first, third } = threeRuns();
    const run = detail(db, third);
    expect(run.chain.executionMs).toBe(2 * 60_000 + 60_000 + 59 * 60_000);
    expect(run.chain.exchangeCount).toBe(3);
    expect(run.executionMs).toBe(59 * 60_000);
    expect(run.exchangeCount).toBe(0);
    expect(run.timeline.map((event) => event.kind)).not.toContain("continued");
    expect(detail(db, first).chain.exchangeCount).toBe(3);
  });

  it("체인의 가장 최근 PR을 담고, 같은 티켓의 다른 런은 그대로 둔다", () => {
    const { db, first, second, third } = threeRuns();
    updateRunRecords(db, second, {
      pullRequest: {
        id: toPullRequestId("71"),
        displayId: "#71",
        url: "https://code.example.com/acme/pull/71",
        ci: "success",
        checkedAt: minutes(42),
      },
    });
    const run = detail(db, first);
    expect(run.pullRequest).toBeNull();
    expect(run.chain.pullRequest).toMatchObject({ runId: second, displayId: "#71" });
    expect(run.otherRuns.map((other) => other.id).toSorted()).toEqual([second, third].toSorted());
  });
});
