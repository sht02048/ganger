import {
  AdapterError,
  DISCONNECT_AFTER_MS,
  ENDING_SIGNAL_GRACE_MS,
  REVIVE_WINDOW_MS,
  summarizeRunOutcome,
} from "@ganger/core";
import { loadHomePage } from "@ganger/app/home/load";
import { loadRunDetail } from "@ganger/app/run-detail/load";
import { loadStatsPage } from "@ganger/app/stats/load";
import { useLogger } from "@ganger/log";
import type { RunnerErrorDetail, RunnerId, WorktreeRef } from "@ganger/core";
import {
  DEFAULT_MAX_RUN_MS,
  answerRunQuestion,
  changeRunState,
  continueRun,
  denyPermissionWait,
  getRun,
  getRunControlRequest,
  getRunWithRecords,
  hasPendingCancelRequest,
  listRunPermissionWaits,
  listRunQuestions,
  listRunners,
  listOpenNotificationEvents,
  listNotificationChanges,
  listRunStateChanges,
  listRuns,
  recordAgentCheck,
  runTimeline,
  requestRunCancel,
  requestRunControl,
  requestPreviousAgentStop,
  requestWorktreeRemoval,
  saveWorkspace,
  updateRunRecords,
} from "@ganger/db";
import type { StoredRun } from "@ganger/db";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { Harness, projectA, projectB } from "./test-fixtures.js";
import { RUNNER_CHECK_INTERVAL_MS } from "./runner-check.js";
import type { Worker } from "./worker.js";
import { FAKE_AGENT_PROTOCOL } from "@ganger/core/testing";
import type { FakeRunner, FakeRunnerRun } from "@ganger/core/testing";

let h: Harness;

beforeEach(() => {
  h = new Harness();
  agents.clear();
});

afterEach(async () => {
  await h.cleanup();
});

const MINUTE = 60_000;

function current(run: StoredRun): StoredRun {
  const found = getRun(h.db, run.id);
  if (found === null) throw new Error(`run ${run.id} is gone`);
  return found;
}

function stateOf(run: StoredRun): string {
  return current(run).state;
}

function ended(run: StoredRun) {
  const found = current(run);
  if (found.state !== "ended") throw new Error(`run ${run.id} is ${found.state}, not ended`);
  return found;
}

function worktreeOf(run: StoredRun): WorktreeRef {
  const found = current(run);
  if (found.state === "queued" || found.worktree === null) throw new Error("run has not started");
  return found.worktree;
}

function unreachableSince(run: StoredRun): Date | null {
  return getRunWithRecords(h.db, run.id)?.records.unreachableSince ?? null;
}

async function startOne(): Promise<{ run: StoredRun; runnerId: RunnerId; worker: Worker }> {
  const runnerId = h.addRunner({ id: "runner-a", capacity: 1, projects: [projectA] });
  const run = h.assign("ENG-1", projectA);
  const worker = h.worker();
  await worker.tick();
  expect(stateOf(run)).toBe("running");
  agentOf(run, runnerId);
  return { run, runnerId, worker };
}

const agents = new Map<string, FakeRunnerRun>();

function agentOf(run: StoredRun, runnerId: RunnerId): FakeRunnerRun {
  const known = agents.get(run.id);
  if (known !== undefined) return known;
  const agent = h.runner(runnerId).runAt(worktreeOf(run));
  agents.set(run.id, agent);
  return agent;
}

function cutSsh(runnerId: RunnerId, cut = true): void {
  h.runner(runnerId).online = !cut;
}

async function disconnect(run: StoredRun, runnerId: RunnerId, worker: Worker): Promise<void> {
  cutSsh(runnerId);
  await worker.tick();
  h.advance(DISCONNECT_AFTER_MS);
  await worker.tick();
  expect(stateOf(run)).toBe("disconnected");
}

describe("입력 기다림", () => {
  it("질문을 DB에 쓰고 Waiting for Input으로 바꾼 뒤, 답을 한 번 보내면 Running으로 돌아간다", async () => {
    const { run, runnerId, worker } = await startOne();
    const questionId = h.runner(runnerId).ask(worktreeOf(run), {
      body: "어느 쪽으로 할까요?",
      options: ["A", "B"],
      at: h.now,
    });

    await worker.tick();
    expect(stateOf(run)).toBe("waiting-for-input");
    expect(listRunQuestions(h.db, run.id)).toEqual([
      expect.objectContaining({ id: questionId, body: "어느 쪽으로 할까요?", options: ["A", "B"] }),
    ]);

    await worker.tick();
    expect(stateOf(run)).toBe("waiting-for-input");

    expect(answerRunQuestion(h.db, { runId: run.id, questionId, answer: "A" }, h.now)).toEqual({
      ok: true,
    });
    await worker.tick();
    expect(stateOf(run)).toBe("running");
    expect(agentOf(run, runnerId).answers).toEqual([{ questionId, answer: "A" }]);
    expect(listRunQuestions(h.db, run.id)[0]?.answer?.sentAt).toEqual(h.now);

    await worker.tick();
    expect(stateOf(run)).toBe("running");
    expect(agentOf(run, runnerId).answers).toHaveLength(1);
  });

  it("Human Check 를 종류와 함께 저장해 Waiting for Input 으로 바꾸고, 답을 보내면 Running 으로 돌아간다", async () => {
    const { run, runnerId, worker } = await startOne();
    const questionId = h.runner(runnerId).ask(worktreeOf(run), {
      kind: "human-check",
      body: "PR #7 머지를 확인해 주세요",
      at: h.now,
    });

    await worker.tick();
    expect(stateOf(run)).toBe("waiting-for-input");
    expect(listRunQuestions(h.db, run.id)).toEqual([
      expect.objectContaining({ id: questionId, kind: "human-check" }),
    ]);

    answerRunQuestion(
      h.db,
      {
        runId: run.id,
        questionId,
        answer: "고쳐 주세요\n\n시험을 더해 주세요",
        kind: "human-check",
      },
      h.now,
    );
    await worker.tick();
    await worker.tick();
    expect(stateOf(run)).toBe("running");
    expect(agentOf(run, runnerId).answers).toEqual([
      { questionId, answer: "고쳐 주세요\n\n시험을 더해 주세요" },
    ]);
    expect(agentOf(run, runnerId).resumes).toEqual([]);
  });

  it("Human Check 를 보내고 차례를 끝낸 에이전트는 답을 보낼 때 깨우고, 깨우지 못하면 Waiting for Input 에 두고 다시 깨운다", async () => {
    const { run, runnerId, worker } = await startOne();
    const fake = h.runner(runnerId);
    const questionId = fake.ask(worktreeOf(run), {
      kind: "human-check",
      body: "PR #7 머지를 확인해 주세요",
      at: h.now,
    });
    fake.stopWithoutReport(worktreeOf(run), { at: h.now });
    await worker.tick();
    expect(stateOf(run)).toBe("waiting-for-input");

    answerRunQuestion(
      h.db,
      {
        runId: run.id,
        questionId,
        answer: "고쳐 주세요\n\n시험을 더해 주세요",
        kind: "human-check",
      },
      h.now,
    );
    const resume = vi.spyOn(fake, "resumeAgent");
    resume.mockRejectedValueOnce(new Error("terminal busy"));
    await worker.tick();
    expect(stateOf(run)).toBe("waiting-for-input");
    expect(listRunQuestions(h.db, run.id)[0]?.answer?.sentAt).toBeNull();

    await worker.tick();
    expect(stateOf(run)).toBe("running");
    expect(agentOf(run, runnerId).answers).toHaveLength(1);
    expect(agentOf(run, runnerId).resumes.map((r) => r.message)).toEqual([
      `운영자가 Human Check(${questionId})에 답했어요: 고쳐 주세요 시험을 더해 주세요`,
    ]);
  });

  it("활동을 알 수 없으면 터미널에 입력하지 않고 Waiting for Input 에 둔 채 다음 차례에 다시 본다", async () => {
    const { run, runnerId, worker } = await startOne();
    const questionId = h
      .runner(runnerId)
      .ask(worktreeOf(run), { kind: "human-check", body: "확인", at: h.now });
    await worker.tick();
    answerRunQuestion(
      h.db,
      { runId: run.id, questionId, answer: "확인했어요", kind: "human-check" },
      h.now,
    );
    await worker.tick();
    expect(stateOf(run)).toBe("waiting-for-input");
    expect(listRunQuestions(h.db, run.id)[0]?.answer?.sentAt).toBeNull();
    expect(agentOf(run, runnerId).resumes).toEqual([]);

    await worker.tick();
    expect(stateOf(run)).toBe("running");
    expect(agentOf(run, runnerId).answers).toHaveLength(1);
    expect(agentOf(run, runnerId).resumes).toEqual([]);
  });

  it("깨우기가 다른 에이전트를 찾기만 했으면 답을 보낸 것으로 적지 않는다", async () => {
    const { run, runnerId, worker } = await startOne();
    const fake = h.runner(runnerId);
    const questionId = fake.ask(worktreeOf(run), {
      kind: "human-check",
      body: "확인",
      at: h.now,
    });
    fake.stopWithoutReport(worktreeOf(run), { at: h.now });
    await worker.tick();
    answerRunQuestion(
      h.db,
      { runId: run.id, questionId, answer: "확인했어요", kind: "human-check" },
      h.now,
    );
    vi.spyOn(fake, "resumeAgent").mockResolvedValueOnce({
      agentRef: agentOf(run, runnerId).started.agentRef,
      restarted: true,
    });
    await worker.tick();
    expect(stateOf(run)).toBe("waiting-for-input");
    expect(listRunQuestions(h.db, run.id)[0]?.answer?.sentAt).toBeNull();
    expect(agentOf(run, runnerId).answers).toHaveLength(1);
  });

  it("권한 대기가 열려 있으면 차례가 끝나 보여도 터미널에 답을 넣지 않는다", async () => {
    const { run, runnerId, worker } = await startOne();
    const fake = h.runner(runnerId);
    const questionId = fake.ask(worktreeOf(run), { kind: "human-check", body: "확인", at: h.now });
    const permissionId = fake.requestPermission(worktreeOf(run), "Bash: rm -rf build", h.now);
    fake.stopWithoutReport(worktreeOf(run), { at: h.now });
    await worker.tick();
    answerRunQuestion(
      h.db,
      { runId: run.id, questionId, answer: "확인했어요", kind: "human-check" },
      h.now,
    );

    await worker.tick();
    expect(stateOf(run)).toBe("waiting-for-input");
    expect(agentOf(run, runnerId).resumes).toEqual([]);

    fake.allowPermission(worktreeOf(run), permissionId);
    await worker.tick();
    expect(stateOf(run)).toBe("running");
    expect(agentOf(run, runnerId).resumes).toHaveLength(1);
  });

  it("일하는 에이전트에게 간 Human Check 답은 터미널로 다시 넣지 않는다", async () => {
    const { run, runnerId, worker } = await startOne();
    const fake = h.runner(runnerId);
    const questionId = fake.ask(worktreeOf(run), { kind: "human-check", body: "확인", at: h.now });
    fake.continueOnRunner(worktreeOf(run), h.now);
    await worker.tick();
    answerRunQuestion(
      h.db,
      { runId: run.id, questionId, answer: "확인했어요", kind: "human-check" },
      h.now,
    );
    await worker.tick();
    expect(stateOf(run)).toBe("running");
    expect(agentOf(run, runnerId).resumes).toEqual([]);
  });

  it("같은 질문의 답은 데몬을 다시 띄워도 한 번만 보낸다", async () => {
    const { run, runnerId, worker } = await startOne();
    const questionId = h.runner(runnerId).ask(worktreeOf(run), { body: "계속할까요?" });
    await worker.tick();
    answerRunQuestion(h.db, { runId: run.id, questionId, answer: "네" }, h.now);
    await worker.tick();
    await worker.close();

    const restarted = h.worker();
    await restarted.tick();
    await restarted.tick();
    expect(agentOf(run, runnerId).answers).toEqual([{ questionId, answer: "네" }]);
    expect(stateOf(run)).toBe("running");
  });

  it("권한 대기를 DB에 쓰고 Waiting for Input으로 바꾸며, 러너 화면에서 허용하면 닫고 Running으로 돌아간다", async () => {
    const { run, runnerId, worker } = await startOne();
    const permissionId = h
      .runner(runnerId)
      .requestPermission(worktreeOf(run), "Bash: rm -rf dist", h.now);

    await worker.tick();
    expect(stateOf(run)).toBe("waiting-for-input");
    expect(listRunPermissionWaits(h.db, run.id)).toEqual([
      expect.objectContaining({ id: permissionId, detail: "Bash: rm -rf dist", resolvedAt: null }),
    ]);

    h.runner(runnerId).allowPermission(worktreeOf(run), permissionId);
    await worker.tick();
    expect(stateOf(run)).toBe("running");
    expect(listRunPermissionWaits(h.db, run.id)[0]?.resolvedAt).toEqual(h.now);
  });

  it("운영자의 거절을 한 번만 보내고, 데몬을 다시 띄워도 다시 보내지 않는다", async () => {
    const { run, runnerId, worker } = await startOne();
    const permissionId = h.runner(runnerId).requestPermission(worktreeOf(run), "Bash: curl");
    await worker.tick();
    expect(stateOf(run)).toBe("waiting-for-input");

    expect(
      denyPermissionWait(h.db, { runId: run.id, permissionId, reason: "필요 없어요" }, h.now),
    ).toEqual({ ok: true });
    await worker.tick();
    expect(stateOf(run)).toBe("running");
    expect(agentOf(run, runnerId).denials).toEqual([{ permissionId, reason: "필요 없어요" }]);
    expect(listRunPermissionWaits(h.db, run.id)[0]?.denial?.sentAt).toEqual(h.now);
    await worker.close();

    const restarted = h.worker();
    await restarted.tick();
    expect(agentOf(run, runnerId).denials).toHaveLength(1);
    expect(listRunPermissionWaits(h.db, run.id)[0]?.resolvedAt).not.toBeNull();
  });

  it("거절을 남긴 뒤 러너 화면에서 허용돼 닫힌 대기에는 거절을 보내지 않는다", async () => {
    const { run, runnerId, worker } = await startOne();
    const permissionId = h.runner(runnerId).requestPermission(worktreeOf(run), "Bash: ls");
    await worker.tick();
    denyPermissionWait(h.db, { runId: run.id, permissionId, reason: "아니요" }, h.now);
    h.runner(runnerId).allowPermission(worktreeOf(run), permissionId);

    await worker.tick();
    expect(stateOf(run)).toBe("running");
    expect(agentOf(run, runnerId).denials).toEqual([]);
  });

  it("런이 끝나면 열린 권한 대기를 닫는다", async () => {
    const { run, runnerId, worker } = await startOne();
    h.runner(runnerId).requestPermission(worktreeOf(run), "Bash: make");
    await worker.tick();
    expect(listRunPermissionWaits(h.db, run.id)[0]?.resolvedAt).toBeNull();

    h.advance(DEFAULT_MAX_RUN_MS);
    await worker.tick();
    expect(ended(run).agentResult).toBe("stopped-waiting-for-input");
    expect(listRunPermissionWaits(h.db, run.id)[0]?.resolvedAt).toEqual(h.now);
  });
});

describe("완료 보고와 보고 없이 사라짐", () => {
  it.each([
    { outcome: "succeeded", agentResult: "reported-success" },
    { outcome: "failed", agentResult: "reported-failure" },
  ])(
    "완료 보고 $outcome → $agentResult로 기록하고 에이전트를 닫는다",
    async ({ outcome, agentResult }) => {
      const { run, runnerId, worker } = await startOne();
      h.putPullRequest(current(run), "open");
      h.runner(runnerId).report(worktreeOf(run), { outcome, body: "끝났어요" });

      await worker.tick();
      const found = ended(run);
      expect(found).toMatchObject({ agentResult, prState: "open" });
      expect(getRunWithRecords(h.db, run.id)?.records.reportBody).toBe("끝났어요");
      expect(agentOf(run, runnerId)).toMatchObject({ agentClosed: true, agentStopped: false });
    },
  );

  it("에이전트를 닫지 못하면 기록하지 않고 다음 바퀴에 다시 닫는다", async () => {
    const { run, runnerId, worker } = await startOne();
    h.runner(runnerId).report(worktreeOf(run), { outcome: "succeeded" });
    const close = vi
      .spyOn(h.runner(runnerId), "closeAgent")
      .mockRejectedValueOnce(new AdapterError(runnerError("close_failed")));

    await worker.tick();
    expect(stateOf(run)).toBe("running");

    await worker.tick();
    expect(ended(run).agentResult).toBe("reported-success");
    expect(close).toHaveBeenCalledTimes(2);
  });

  it("보고 없이 사라진 채 5분이 지나면 비정상 종료로 끝낸다", async () => {
    const { run, runnerId, worker } = await startOne();
    h.runner(runnerId).vanish(worktreeOf(run));

    await worker.tick();
    h.advance(ENDING_SIGNAL_GRACE_MS);
    await worker.tick();
    expect(ended(run)).toMatchObject({ agentResult: "ended-without-report", prState: "none" });
    expect(agentOf(run, runnerId).agentClosed).toBe(false);
  });

  it("Running 중 워크트리가 사라지면 워크트리 없음으로 끝낸다", async () => {
    const { run, runnerId, worker } = await startOne();
    h.runner(runnerId).deleteWorktree(worktreeOf(run));

    await worker.tick();
    const found = ended(run);
    expect(found.agentResult).toBe("worktree-missing");
    expect(summarizeRunOutcome(found).worktree).toBe("nothing-to-remove");
  });
});

describe("판정 유예", () => {
  const SECOND = 1000;

  function endingSignalSince(run: StoredRun): Date | null {
    return getRunWithRecords(h.db, run.id)?.records.endingSignalSince ?? null;
  }

  function checkingAgentLines(run: StoredRun): number {
    const page = loadRunDetail(h.db, run.id, h.now);
    if (page.kind !== "found") throw new Error(`run ${run.id} not found`);
    return page.run.timeline.filter((event) => event.kind === "checking-agent").length;
  }

  async function vanishAndTick(run: StoredRun, runnerId: RunnerId, worker: Worker): Promise<Date> {
    h.runner(runnerId).vanish(worktreeOf(run), "lost: Worker lost without reporting", "mail-lost");
    await worker.tick();
    return h.now;
  }

  it("G1·T1·T6a. 처음 본 틱에는 Running 그대로 두고 유예 시작 시각과 타임라인 줄·로그를 남긴다", async () => {
    const { run, runnerId, worker } = await startOne();
    const seenAt = await vanishAndTick(run, runnerId, worker);

    expect(stateOf(run)).toBe("running");
    expect(endingSignalSince(run)).toEqual(seenAt);
    expect(checkingAgentLines(run)).toBe(1);
    expect(
      h.log.entries
        .filter((entry) => entry.event === "run.ending_signal_seen")
        .map((entry) => entry.fields),
    ).toMatchObject([
      {
        runId: run.id,
        ticketKey: run.ticket.key,
        runnerId,
        signal: "mail-lost",
        detail: "lost: Worker lost without reporting",
      },
    ]);
  });

  it("G2·N5·T6a. 신호가 4분 59초 이어져도 Running이고 알림 사건이 없으며, 5분이 되면 비정상 종료로 닫고 닫은 조건을 로그에 남긴다", async () => {
    const restore = useLogger(h.log);
    onTestFinished(restore);
    const { run, runnerId, worker } = await startOne();
    await vanishAndTick(run, runnerId, worker);

    h.advance(ENDING_SIGNAL_GRACE_MS - SECOND);
    await worker.tick();
    expect(stateOf(run)).toBe("running");
    expect(listOpenNotificationEvents(h.db)).toEqual([]);

    h.advance(SECOND);
    await worker.tick();
    expect(ended(run)).toMatchObject({ agentResult: "ended-without-report" });
    expect(endingSignalSince(run)).toBeNull();
    expect(checkingAgentLines(run)).toBe(0);
    expect(
      h.log.entries.find(
        (entry) => entry.event === "run.state_changed" && entry.fields.to === "ended",
      )?.fields,
    ).toMatchObject({
      outcome: "ended-without-report",
      detail: "lost: Worker lost without reporting",
    });
  });

  it("G3·T1. 유예 중 다시 보이면 시각과 타임라인 줄을 지우고, 다시 사라지면 그때부터 5분을 센다", async () => {
    const { run, runnerId, worker } = await startOne();
    await vanishAndTick(run, runnerId, worker);

    h.advance(3 * MINUTE);
    h.runner(runnerId).reappear(worktreeOf(run));
    await worker.tick();
    expect(stateOf(run)).toBe("running");
    expect(endingSignalSince(run)).toBeNull();
    expect(checkingAgentLines(run)).toBe(0);
    expect(h.log.entries.map((entry) => entry.event)).toContain("run.ending_signal_cleared");

    h.advance(MINUTE);
    const seenAgainAt = await vanishAndTick(run, runnerId, worker);
    expect(endingSignalSince(run)).toEqual(seenAgainAt);

    h.advance(ENDING_SIGNAL_GRACE_MS - SECOND);
    await worker.tick();
    expect(stateOf(run)).toBe("running");

    h.advance(SECOND);
    await worker.tick();
    expect(ended(run).agentResult).toBe("ended-without-report");
  });

  it("G4. 유예 2분째에 worker를 다시 띄워도 시계가 이어져 3분 뒤에 닫는다", async () => {
    const { run, runnerId, worker } = await startOne();
    await vanishAndTick(run, runnerId, worker);
    h.advance(2 * MINUTE);
    await worker.tick();
    await worker.close();

    const restarted = h.worker();
    h.advance(3 * MINUTE);
    await restarted.tick();
    expect(ended(run).agentResult).toBe("ended-without-report");
  });

  it("G5. Waiting for Input 런은 유예 중 Waiting for Input 그대로다", async () => {
    const { run, runnerId, worker } = await startOne();
    h.runner(runnerId).ask(worktreeOf(run), { body: "어떻게 할까요?" });
    await worker.tick();
    expect(stateOf(run)).toBe("waiting-for-input");

    const seenAt = await vanishAndTick(run, runnerId, worker);
    expect(stateOf(run)).toBe("waiting-for-input");
    expect(endingSignalSince(run)).toEqual(seenAt);

    h.advance(ENDING_SIGNAL_GRACE_MS - SECOND);
    await worker.tick();
    expect(stateOf(run)).toBe("waiting-for-input");
  });

  it("G6. Paused 런은 신호가 와도 Paused이고 유예 시계를 쓰지 않는다", async () => {
    const { run, runnerId, worker } = await startOne();
    expect(requestRunControl(h.db, run.id, "pause", h.now)).toMatchObject({ ok: true });
    await worker.tick();
    expect(stateOf(run)).toBe("paused");

    await vanishAndTick(run, runnerId, worker);
    h.advance(ENDING_SIGNAL_GRACE_MS);
    await worker.tick();
    expect(stateOf(run)).toBe("paused");
    expect(endingSignalSince(run)).toBeNull();
  });

  it("G7. 유예 중 취소 요청이 오면 기다리지 않고 운영자가 취소함으로 끝낸다", async () => {
    const { run, runnerId, worker } = await startOne();
    await vanishAndTick(run, runnerId, worker);

    requestRunCancel(h.db, run.id, h.now);
    await worker.tick();
    expect(ended(run).agentResult).toBe("canceled");
    expect(endingSignalSince(run)).toBeNull();
  });

  it("G7. 유예 중 최대 실행 시간이 지나면 시간 초과로 끝낸다", async () => {
    const { run, runnerId, worker } = await startOne();
    h.advance(DEFAULT_MAX_RUN_MS - 2 * MINUTE);
    await vanishAndTick(run, runnerId, worker);

    h.advance(2 * MINUTE);
    await worker.tick();
    expect(ended(run).agentResult).toBe("timed-out");
  });

  it("G8. 유예 중 완료 보고가 오면 바로 그 결과로 끝낸다", async () => {
    const { run, runnerId, worker } = await startOne();
    await vanishAndTick(run, runnerId, worker);

    h.advance(MINUTE);
    h.runner(runnerId).report(worktreeOf(run), { outcome: "succeeded", body: "끝났어요" });
    await worker.tick();
    expect(ended(run).agentResult).toBe("reported-success");
    expect(endingSignalSince(run)).toBeNull();
  });

  it("G8. 유예 중 워크트리가 사라지면 바로 워크트리 없음으로 끝낸다", async () => {
    const { run, runnerId, worker } = await startOne();
    await vanishAndTick(run, runnerId, worker);

    h.advance(MINUTE);
    h.runner(runnerId).deleteWorktree(worktreeOf(run));
    await worker.tick();
    expect(ended(run).agentResult).toBe("worktree-missing");
  });

  it("G9. 유예 중 러너에 5분 넘게 닿지 않아 Disconnected가 되면 유예 시각을 지운다", async () => {
    const { run, runnerId, worker } = await startOne();
    await vanishAndTick(run, runnerId, worker);

    cutSsh(runnerId);
    await worker.tick();
    expect(endingSignalSince(run)).not.toBeNull();
    h.advance(DISCONNECT_AFTER_MS);
    await worker.tick();
    expect(stateOf(run)).toBe("disconnected");
    expect(endingSignalSince(run)).toBeNull();
  });

  it("Disconnected에서 다시 닿았는데 신호가 보이면 Running으로 돌리고 그때부터 5분을 센다", async () => {
    const { run, runnerId, worker } = await startOne();
    await disconnect(run, runnerId, worker);
    h.runner(runnerId).vanish(worktreeOf(run));

    cutSsh(runnerId, false);
    await worker.tick();
    expect(stateOf(run)).toBe("running");
    expect(endingSignalSince(run)).toEqual(h.now);

    h.advance(ENDING_SIGNAL_GRACE_MS);
    await worker.tick();
    expect(ended(run).agentResult).toBe("ended-without-report");
  });
});

describe("되살리기", () => {
  const SECOND = 1000;

  async function closeWithoutReport(): Promise<{
    run: StoredRun;
    runnerId: RunnerId;
    worker: Worker;
    closedAt: Date;
  }> {
    const started = await startOne();
    const { run, runnerId, worker } = started;
    h.runner(runnerId).vanish(worktreeOf(run), "agent exited: lost", "liveness-exited");
    await worker.tick();
    h.advance(ENDING_SIGNAL_GRACE_MS);
    await worker.tick();
    expect(ended(run).agentResult).toBe("ended-without-report");
    return { ...started, closedAt: h.now };
  }

  function timelineKinds(run: StoredRun): string[] {
    const page = loadRunDetail(h.db, run.id, h.now);
    if (page.kind !== "found") throw new Error(`run ${run.id} not found`);
    return page.run.timeline
      .filter((event) => ["closed", "revived", "ended"].includes(event.kind))
      .map((event) => event.kind);
  }

  function todoRunIds(): string[] {
    return loadHomePage(h.db, undefined, h.now, "UTC").attention.map((item) => item.run.id);
  }

  function resultComments(run: StoredRun): string[] {
    return (h.tracker.comments.get(run.ticket.key) ?? [])
      .map((comment) => comment.body)
      .filter((body) => body.includes(run.id));
  }

  it("R1·T2·T5·C2. 10분 뒤 완료 보고(성공)가 오면 Running을 거쳐 Succeeded로 끝나고 결과 댓글은 Succeeded 하나다", async () => {
    const { run, runnerId, worker } = await closeWithoutReport();
    expect(resultComments(run)).toEqual([]);

    h.advance(10 * MINUTE);
    h.runner(runnerId).report(worktreeOf(run), { outcome: "succeeded", body: "끝났어요" });
    await worker.tick();
    expect(stateOf(run)).toBe("running");
    expect(timelineKinds(run)).toEqual(["closed", "revived"]);

    await worker.tick();
    const found = ended(run);
    expect(found.agentResult).toBe("reported-success");
    expect(summarizeRunOutcome(found).outcome).toBe("succeeded");
    expect(timelineKinds(run)).toEqual(["closed", "revived", "ended"]);

    const comments = resultComments(run);
    expect(comments).toHaveLength(1);
    expect(comments[0]).toContain("Succeeded");
    expect(comments.join("\n")).not.toContain("Failed");

    const detail = loadRunDetail(h.db, run.id, h.now);
    if (detail.kind !== "found") throw new Error("run not found");
    expect(detail.run.status).toMatchObject({ state: "ended", summary: "succeeded" });
    const stats = loadStatsPage(h.db, undefined, h.now, "UTC", 7);
    if (!("total" in stats)) throw new Error("no stats");
    expect(stats.total.outcomes).toMatchObject({ succeeded: 1, failed: 0 });
  });

  it.each([
    {
      signal: "permission",
      send: (runner: FakeRunner, wt: WorktreeRef) =>
        void runner.requestPermission(wt, "rm -rf node_modules"),
    },
    {
      signal: "question",
      send: (runner: FakeRunner, wt: WorktreeRef) =>
        void runner.ask(wt, { body: "어떻게 할까요?" }),
    },
    {
      signal: "human-check",
      send: (runner: FakeRunner, wt: WorktreeRef) =>
        void runner.ask(wt, { body: "PR을 확인해 주세요", kind: "human-check" }),
    },
  ])(
    "R2·N3. 닫힌 런의 에이전트가 $signal을 보내면 되살아나 Waiting for Input이 되고 To do에 오른다",
    async ({ signal, send }) => {
      const { run, runnerId, worker } = await closeWithoutReport();
      expect(listOpenNotificationEvents(h.db).map((event) => event.kind)).toEqual(["failed"]);

      h.advance(MINUTE);
      h.runner(runnerId).reappear(worktreeOf(run), "unverifiable");
      send(h.runner(runnerId), worktreeOf(run));
      await worker.tick();
      expect(stateOf(run)).toBe("running");
      expect(listRunStateChanges(h.db, run.id).at(-1)).toMatchObject({
        from: "ended",
        to: "running",
        detail: signal,
      });

      await worker.tick();
      expect(stateOf(run)).toBe("waiting-for-input");
      expect(todoRunIds()).toContain(run.id);
      const kind = signal === "human-check" ? "human-check" : signal;
      expect(listOpenNotificationEvents(h.db).map((event) => event.kind)).toEqual([kind]);
    },
  );

  it("R3. 닫힌 런이 live로 보이면 Running으로 돌아와 그대로 Running이다", async () => {
    const { run, runnerId, worker } = await closeWithoutReport();

    h.advance(MINUTE);
    h.runner(runnerId).reappear(worktreeOf(run), "live");
    await worker.tick();
    expect(stateOf(run)).toBe("running");
    await worker.tick();
    expect(stateOf(run)).toBe("running");
  });

  it("다시 보여도 live가 아니고 질문도 없으면 되살리지 않는다", async () => {
    const { run, runnerId, worker } = await closeWithoutReport();

    h.advance(MINUTE);
    h.runner(runnerId).reappear(worktreeOf(run), "unverifiable");
    await worker.tick();
    expect(stateOf(run)).toBe("ended");
  });

  it("R4·C3. 29분 59초에 온 신호로는 되살아난다", async () => {
    const { run, runnerId, worker } = await closeWithoutReport();

    h.advance(REVIVE_WINDOW_MS - SECOND);
    h.runner(runnerId).reappear(worktreeOf(run));
    await worker.tick();
    expect(stateOf(run)).toBe("running");
  });

  it("R4·C3. 30분이 지난 뒤 온 신호로는 되살아나지 않고, 창이 끝날 때 Failed 결과 댓글을 한 번 단다", async () => {
    const { run, runnerId, worker } = await closeWithoutReport();
    h.advance(REVIVE_WINDOW_MS - SECOND);
    await worker.tick();
    expect(resultComments(run)).toEqual([]);

    h.advance(SECOND);
    h.runner(runnerId).reappear(worktreeOf(run));
    await worker.tick();
    expect(ended(run).agentResult).toBe("ended-without-report");
    const comments = resultComments(run);
    expect(comments).toHaveLength(1);
    expect(comments[0]).toContain("Failed");

    h.advance(MINUTE);
    await worker.tick();
    expect(resultComments(run)).toHaveLength(1);
  });

  it.each([
    {
      agentResult: "reported-failure",
      end: async (run: StoredRun, runnerId: RunnerId, worker: Worker) => {
        h.runner(runnerId).report(worktreeOf(run), { outcome: "failed" });
        await worker.tick();
      },
    },
    {
      agentResult: "canceled",
      end: async (run: StoredRun, _runnerId: RunnerId, worker: Worker) => {
        requestRunCancel(h.db, run.id, h.now);
        await worker.tick();
      },
    },
    {
      agentResult: "timed-out",
      end: async (_run: StoredRun, _runnerId: RunnerId, worker: Worker) => {
        h.advance(DEFAULT_MAX_RUN_MS);
        await worker.tick();
      },
    },
  ])(
    "R5. 에이전트 결과가 $agentResult 인 런은 신호가 와도 되살아나지 않는다",
    async ({ agentResult, end }) => {
      const { run, runnerId, worker } = await startOne();
      h.runner(runnerId).worktreeWork.set(worktreeOf(run), {
        uncommittedChanges: true,
        unpushedCommits: false,
      });
      await end(run, runnerId, worker);
      expect(ended(run).agentResult).toBe(agentResult);
      expect(h.runner(runnerId).removed).toEqual([]);

      h.advance(MINUTE);
      h.runner(runnerId).reappear(worktreeOf(run));
      h.runner(runnerId).ask(worktreeOf(run), { body: "아직 있어요" });
      await worker.tick();
      expect(ended(run).agentResult).toBe(agentResult);
    },
  );

  it("R6. 되살린 런에는 PR 기록과 마지막 로그가 남는다", async () => {
    const { run, runnerId, worker } = await startOne();
    h.putPullRequest(current(run), "open");
    h.runner(runnerId).appendLog(worktreeOf(run), "[assistant] 테스트를 돌려요");
    h.runner(runnerId).vanish(worktreeOf(run));
    await worker.tick();
    h.advance(ENDING_SIGNAL_GRACE_MS);
    await worker.tick();
    expect(ended(run).prState).toBe("open");

    h.advance(MINUTE);
    h.runner(runnerId).reappear(worktreeOf(run));
    await worker.tick();
    const found = getRunWithRecords(h.db, run.id);
    expect(found?.run.state).toBe("running");
    expect(found?.records.pullRequest).toMatchObject({ displayId: "#1" });
    expect(found?.records.lastLog).toEqual(["[assistant] 테스트를 돌려요"]);
  });

  it("R8. 닫힌 런을 보는 동안 worker를 다시 띄워도 창은 ended_at 기준으로 이어진다", async () => {
    const { run, runnerId, worker } = await closeWithoutReport();
    h.advance(20 * MINUTE);
    await worker.tick();
    await worker.close();

    const restarted = h.worker();
    h.advance(10 * MINUTE);
    h.runner(runnerId).reappear(worktreeOf(run));
    await restarted.tick();
    expect(ended(run).agentResult).toBe("ended-without-report");

    const other = await closeAnotherAndRestart();
    h.advance(29 * MINUTE);
    h.runner(other.runnerId).reappear(worktreeOf(other.run));
    await other.restarted.tick();
    expect(stateOf(other.run)).toBe("running");
  });

  async function closeAnotherAndRestart(): Promise<{
    run: StoredRun;
    runnerId: RunnerId;
    restarted: Worker;
  }> {
    const runnerId = h.addRunner({ id: "runner-b", capacity: 1, projects: [projectB] });
    const run = h.assign("ENG-2", projectB);
    const worker = h.worker();
    await worker.tick();
    expect(stateOf(run)).toBe("running");
    h.runner(runnerId).vanish(worktreeOf(run));
    await worker.tick();
    h.advance(ENDING_SIGNAL_GRACE_MS);
    await worker.tick();
    expect(ended(run).agentResult).toBe("ended-without-report");
    await worker.close();
    return { run, runnerId, restarted: h.worker() };
  }

  it("R9. 운영자가 워크트리를 지운 런은 되살아나지 않는다", async () => {
    const { run, worker } = await closeWithoutReport();
    updateRunRecords(h.db, run.id, { worktreeKept: "uncommitted-changes" });
    expect(requestWorktreeRemoval(h.db, run.id, h.now)).toEqual({ ok: true });
    await worker.tick();
    expect(getRunWithRecords(h.db, run.id)?.records.worktreeRemovedAt).not.toBeNull();

    h.advance(MINUTE);
    await worker.tick();
    expect(stateOf(run)).toBe("ended");
  });

  it("운영자가 이전 에이전트를 멈추라고 한 런은 에이전트가 다시 보여도 되살리지 않고 멈춘다", async () => {
    const { run, runnerId, worker } = await startOne();
    const found = current(run);
    if (found.state !== "running") throw new Error("run is not running");
    h.runner(runnerId).liveAgents.add(found.agentRef);
    h.runner(runnerId).vanish(worktreeOf(run));
    await worker.tick();
    h.advance(ENDING_SIGNAL_GRACE_MS);
    await worker.tick();
    expect(ended(run).agentResult).toBe("ended-without-report");
    await worker.tick();
    expect(requestPreviousAgentStop(h.db, run.id, h.now)).toEqual({ ok: true });

    h.runner(runnerId).reappear(worktreeOf(run));
    await worker.tick();
    expect(stateOf(run)).toBe("ended");
    expect(h.runner(runnerId).liveAgents.has(found.agentRef)).toBe(false);
  });

  it("R10·T2. 되살아난 런이 다시 사라지면 유예를 거쳐 닫히고 다시 30분 창이 열린다", async () => {
    const { run, runnerId, worker } = await closeWithoutReport();
    h.advance(MINUTE);
    h.runner(runnerId).reappear(worktreeOf(run));
    await worker.tick();
    expect(stateOf(run)).toBe("running");

    h.advance(MINUTE);
    h.runner(runnerId).vanish(worktreeOf(run));
    await worker.tick();
    expect(stateOf(run)).toBe("running");
    h.advance(ENDING_SIGNAL_GRACE_MS - SECOND);
    await worker.tick();
    expect(stateOf(run)).toBe("running");
    h.advance(SECOND);
    await worker.tick();
    expect(ended(run).agentResult).toBe("ended-without-report");
    expect(timelineKinds(run)).toEqual(["closed", "revived", "ended"]);

    h.advance(REVIVE_WINDOW_MS - SECOND);
    h.runner(runnerId).reappear(worktreeOf(run));
    await worker.tick();
    expect(stateOf(run)).toBe("running");
    expect(timelineKinds(run)).toEqual(["closed", "revived", "closed", "revived"]);
  });

  it("D4. 닫힌 사이 그 자리에서 다른 런이 시작됐어도 되살리고, 새 런 시작만 자리가 날 때까지 기다린다", async () => {
    const { run, runnerId, worker } = await closeWithoutReport();
    const next = h.assign("ENG-2", projectA);
    await worker.tick();
    expect(stateOf(next)).toBe("running");

    h.advance(MINUTE);
    h.runner(runnerId).reappear(worktreeOf(run));
    await worker.tick();
    expect(stateOf(run)).toBe("running");
    expect(stateOf(next)).toBe("running");

    const waiting = h.assign("ENG-3", projectA);
    await worker.tick();
    expect(stateOf(waiting)).toBe("queued");
  });

  it("같은 티켓을 뒤에 다시 맡긴 런이 있으면 되살리지 않는다", async () => {
    const { run, runnerId, worker } = await closeWithoutReport();
    h.assign("ENG-1", projectA);

    h.advance(MINUTE);
    h.runner(runnerId).reappear(worktreeOf(run));
    await worker.tick();
    expect(stateOf(run)).toBe("ended");
  });

  it("N1·N2. 닫히면 failed 사건이 열리고, 되살아난 틱에 그 사건이 해결되며 새 사건은 없다", async () => {
    const { run, runnerId, worker } = await closeWithoutReport();
    const opened = listOpenNotificationEvents(h.db);
    expect(opened).toMatchObject([{ kind: "failed", cause: `failed:${run.id}` }]);
    const seq = Math.max(...listNotificationChanges(h.db, 0).map((event) => event.seq));

    h.advance(MINUTE);
    h.runner(runnerId).reappear(worktreeOf(run));
    await worker.tick();
    expect(listOpenNotificationEvents(h.db)).toEqual([]);
    expect(listNotificationChanges(h.db, seq)).toMatchObject([
      { kind: "failed", cause: `failed:${run.id}`, resolvedAt: h.now },
    ]);
  });

  it("T4. db runTimeline에 ended → running 상태 줄과 detail이 실린다", async () => {
    const { run, runnerId, worker } = await closeWithoutReport();
    h.advance(MINUTE);
    h.runner(runnerId).reappear(worktreeOf(run));
    await worker.tick();

    const states = (runTimeline(h.db, run.id)?.entries ?? []).filter(
      (entry) => entry.source === "state",
    );
    expect(states.slice(-2)).toMatchObject([
      { from: "running", to: "ended", detail: "ended-without-report" },
      { from: "ended", to: "running", detail: "live" },
    ]);
  });

  it("T6b. 되살리면 run.revived를 런 문맥 키와 신호 종류와 함께 남긴다", async () => {
    const { run, runnerId, worker } = await closeWithoutReport();
    h.advance(MINUTE);
    h.runner(runnerId).reappear(worktreeOf(run));
    await worker.tick();

    expect(
      h.log.entries.filter((entry) => entry.event === "run.revived").map((entry) => entry.fields),
    ).toMatchObject([
      {
        runId: run.id,
        ticketKey: run.ticket.key,
        runnerId,
        workspaceId: run.workspaceId,
        worktreeName: run.worktreeName,
        signal: "live",
      },
    ]);
  });

  it("C1. 창 동안에는 결과 댓글을 달지 않는다", async () => {
    const { run, worker } = await closeWithoutReport();
    for (let minute = 0; minute < 29; minute += 1) {
      h.advance(MINUTE);
      await worker.tick();
    }
    expect(resultComments(run)).toEqual([]);
  });

  describe("늦은 신호", () => {
    function lateSignalsOf(run: StoredRun) {
      return (runTimeline(h.db, run.id)?.entries ?? []).filter(
        (entry) => entry.source === "run" && entry.event === "late-signal",
      );
    }

    function lateSignalLines(run: StoredRun) {
      const page = loadRunDetail(h.db, run.id, h.now);
      if (page.kind !== "found") throw new Error(`run ${run.id} not found`);
      return page.run.timeline.filter((event) => event.kind === "late-signal");
    }

    function lateSignalEvents() {
      return listNotificationChanges(h.db, 0).filter((event) => event.kind === "late-signal");
    }

    it("R7. 같은 티켓에 새로 맡긴 런이 있으면 옛 런은 Ended 그대로이고 late_signal은 처음 본 시각으로 한 번만 쓰인다", async () => {
      const { run, runnerId, worker } = await closeWithoutReport();
      const next = h.assign("ENG-1", projectA);
      await worker.tick();

      h.advance(MINUTE);
      h.runner(runnerId).reappear(worktreeOf(run));
      await worker.tick();
      const firstSeenAt = h.now;
      for (let tick = 0; tick < 5; tick += 1) {
        h.advance(MINUTE);
        await worker.tick();
      }

      expect(ended(run).agentResult).toBe("ended-without-report");
      expect(lateSignalsOf(run)).toEqual([
        { at: firstSeenAt, source: "run", runId: run.id, event: "late-signal", signal: "live" },
      ]);
      expect(stateOf(next)).not.toBe("ended");
      expect(
        h.log.entries.filter((entry) => entry.event === "run.late_signal").map((e) => e.fields),
      ).toMatchObject([{ runId: run.id, signal: "live", to: next.id }]);
    });

    it("R7. 이어서 맡긴 2회차가 있어도 1회차를 되살리지 않고 늦은 신호만 한 번 남긴다", async () => {
      const { run, runnerId, worker } = await closeWithoutReport();
      h.advance(SECOND);
      recordAgentCheck(h.db, run.id, "gone", { stopHandled: true });
      const result = continueRun(h.db, { from: run.id, message: "Keep going.", now: h.now });
      if (!result.ok) throw new Error(`continue failed: ${result.reason}`);

      h.advance(MINUTE);
      h.runner(runnerId).reappear(worktreeOf(run));
      await worker.tick();
      h.advance(MINUTE);
      await worker.tick();

      expect(ended(run).agentResult).toBe("ended-without-report");
      expect(lateSignalsOf(run)).toHaveLength(1);
      expect(lateSignalLines(result.run)).toMatchObject([{ kind: "late-signal", fromNumber: 1 }]);
    });

    it("N4·T3. 새 런을 대상으로 late-signal 사건이 하나 열리고 신호가 이어져도 더 열리지 않으며, 새 런 타임라인에 한 줄이 있다", async () => {
      const { run, runnerId, worker } = await closeWithoutReport();
      const next = h.assign("ENG-1", projectA);
      await worker.tick();

      h.advance(MINUTE);
      h.runner(runnerId).reappear(worktreeOf(run));
      await worker.tick();
      for (let tick = 0; tick < 5; tick += 1) {
        h.advance(MINUTE);
        await worker.tick();
      }

      expect(
        listOpenNotificationEvents(h.db).filter((event) => event.kind === "late-signal"),
      ).toMatchObject([
        {
          kind: "late-signal",
          cause: `late-signal:${run.id}`,
          target: { kind: "run", runId: next.id, ticketKey: next.ticket.key },
          detail: "live",
        },
      ]);
      expect(lateSignalEvents()).toHaveLength(1);
      expect(lateSignalLines(next)).toMatchObject([
        { kind: "late-signal", signal: "live", fromNumber: 1 },
      ]);
      expect(lateSignalLines(run)).toEqual([]);
    });

    it("D3. 늦은 신호 사건은 옛 런의 30분 창이 끝날 때 해결된다", async () => {
      const { run, runnerId, worker, closedAt } = await closeWithoutReport();
      h.assign("ENG-1", projectA);
      await worker.tick();
      h.advance(MINUTE);
      h.runner(runnerId).reappear(worktreeOf(run));
      await worker.tick();

      h.advance(closedAt.getTime() + REVIVE_WINDOW_MS - SECOND - h.now.getTime());
      await worker.tick();
      expect(lateSignalEvents()).toMatchObject([{ resolvedAt: null }]);

      h.advance(SECOND);
      await worker.tick();
      expect(lateSignalEvents()).toMatchObject([{ resolvedAt: h.now }]);
    });

    it("새 런이 없으면 늦은 신호를 남기지 않고 되살린다", async () => {
      const { run, runnerId, worker } = await closeWithoutReport();
      h.advance(MINUTE);
      h.runner(runnerId).reappear(worktreeOf(run));
      await worker.tick();

      expect(stateOf(run)).toBe("running");
      expect(lateSignalEvents()).toEqual([]);
    });
  });
});

describe("시간 초과", () => {
  it("PR이 열린 Running 런이 최대 실행 시간을 넘기면 에이전트를 멈추고 시간 초과로 끝낸다", async () => {
    const { run, runnerId, worker } = await startOne();
    h.putPullRequest(current(run), "open");

    h.advance(DEFAULT_MAX_RUN_MS - 1);
    await worker.tick();
    expect(stateOf(run)).toBe("running");

    h.advance(1);
    await worker.tick();
    const found = ended(run);
    expect(found).toMatchObject({ agentResult: "timed-out", prState: "open" });
    expect(summarizeRunOutcome(found)).toEqual({
      outcome: "failed",
      worktree: "keep-until-pr-settles",
    });
    expect(agentOf(run, runnerId).agentStopped).toBe(true);
  });

  it("입력 기다림 중에도 시계가 흘러 최대 실행 시간이 지나면 입력 기다리다 멈춤으로 끝낸다", async () => {
    const { run, runnerId, worker } = await startOne();
    h.runner(runnerId).ask(worktreeOf(run), { body: "어떻게 할까요?" });
    await worker.tick();
    expect(stateOf(run)).toBe("waiting-for-input");

    h.advance(DEFAULT_MAX_RUN_MS);
    await worker.tick();
    expect(ended(run)).toMatchObject({ agentResult: "stopped-waiting-for-input", prState: "none" });
    expect(agentOf(run, runnerId).agentStopped).toBe(true);
  });

  it("Workspace의 최대 실행 시간을 따른다", async () => {
    const { run, worker } = await startOne();
    saveWorkspace(h.db, { id: current(run).workspaceId, name: "Acme", maxRunMs: 10 * MINUTE });

    h.advance(10 * MINUTE);
    await worker.tick();
    expect(ended(run).agentResult).toBe("timed-out");
  });
});

describe("연결 끊김", () => {
  it("ssh가 4분 실패한 뒤 다시 닿으면 상태를 바꾸지 않고 이어서 본다", async () => {
    const { run, runnerId, worker } = await startOne();
    cutSsh(runnerId);
    await worker.tick();
    expect(unreachableSince(run)).toEqual(h.now);

    h.advance(4 * MINUTE);
    await worker.tick();
    expect(stateOf(run)).toBe("running");

    cutSsh(runnerId, false);
    await worker.tick();
    expect(stateOf(run)).toBe("running");
    expect(unreachableSince(run)).toBeNull();
    expect(listRunStateChanges(h.db, run.id).map((c) => c.to)).toEqual(["queued", "running"]);

    cutSsh(runnerId);
    await worker.tick();
    h.advance(4 * MINUTE);
    await worker.tick();
    expect(stateOf(run)).toBe("running");
  });

  it("ssh가 닿았는데 출력 오류면 연속 실패가 아니라 5분 시계를 되돌린다", async () => {
    const { run, runnerId, worker } = await startOne();
    cutSsh(runnerId);
    await worker.tick();
    h.advance(3 * MINUTE);
    cutSsh(runnerId, false);
    vi.spyOn(h.runner(runnerId), "pollRun").mockRejectedValueOnce(
      new AdapterError<RunnerErrorDetail>({ kind: "malformed-output", raw: "?" }),
    );
    await worker.tick();
    expect(unreachableSince(run)).toBeNull();

    cutSsh(runnerId);
    await worker.tick();
    h.advance(3 * MINUTE);
    await worker.tick();
    expect(stateOf(run)).toBe("running");
  });

  it("ssh가 5분 동안 계속 실패하면 끝내지 않고 Disconnected로 바꾸며 워크트리를 건드리지 않는다", async () => {
    const { run, runnerId, worker } = await startOne();
    await disconnect(run, runnerId, worker);
    expect(h.runner(runnerId).removed).toEqual([]);
    expect(h.runner(runnerId).runs.size).toBe(1);
  });

  it("ssh 실패 도중 데몬을 다시 띄워도 5분 시계가 처음부터 다시 시작하지 않는다", async () => {
    const { run, runnerId, worker } = await startOne();
    cutSsh(runnerId);
    await worker.tick();
    h.advance(3 * MINUTE);
    await worker.tick();
    await worker.close();

    const restarted = h.worker();
    h.advance(2 * MINUTE);
    await restarted.tick();
    expect(stateOf(run)).toBe("disconnected");
  });

  it("다시 연결했을 때 에이전트가 돌고 있으면 Running으로 돌아간다", async () => {
    const { run, runnerId, worker } = await startOne();
    await disconnect(run, runnerId, worker);

    cutSsh(runnerId, false);
    await worker.tick();
    expect(stateOf(run)).toBe("running");
    expect(unreachableSince(run)).toBeNull();
  });

  it("다시 연결했을 때 입력을 기다리고 있으면 바로 Waiting for Input으로 돌아간다", async () => {
    const { run, runnerId, worker } = await startOne();
    await disconnect(run, runnerId, worker);
    h.runner(runnerId).ask(worktreeOf(run), { body: "어떻게 할까요?" });

    cutSsh(runnerId, false);
    await worker.tick();
    expect(stateOf(run)).toBe("waiting-for-input");
  });

  it("다시 연결했을 때 에이전트가 이미 끝났으면 보통 종료처럼 두 축을 기록한다", async () => {
    const { run, runnerId, worker } = await startOne();
    await disconnect(run, runnerId, worker);
    h.putPullRequest(current(run), "merged");
    h.runner(runnerId).report(worktreeOf(run), { outcome: "succeeded" });

    cutSsh(runnerId, false);
    await worker.tick();
    expect(ended(run)).toMatchObject({ agentResult: "reported-success", prState: "merged" });
    expect(agentOf(run, runnerId).agentClosed).toBe(true);
  });

  it("다시 연결했을 때 워크트리가 사라졌으면 워크트리 없음으로 끝낸다", async () => {
    const { run, runnerId, worker } = await startOne();
    await disconnect(run, runnerId, worker);
    h.runner(runnerId).deleteWorktree(worktreeOf(run));

    cutSsh(runnerId, false);
    await worker.tick();
    expect(ended(run).agentResult).toBe("worktree-missing");
  });

  it("Disconnected인 채 최대 실행 시간이 지나면 러너 연결 끊김으로 끝내고 PR 상태를 기록한다", async () => {
    const { run, runnerId, worker } = await startOne();
    h.putPullRequest(current(run), "open");
    await disconnect(run, runnerId, worker);

    h.advance(DEFAULT_MAX_RUN_MS);
    await worker.tick();
    const found = ended(run);
    expect(found).toMatchObject({
      agentResult: "runner-disconnected",
      prState: "open",
      runnerUnreached: false,
    });
    expect(summarizeRunOutcome(found).worktree).toBe("operator-decides");
  });

  it("Disconnected 동안 워크트리를 지우거나 에이전트를 멈추는 러너 호출이 없다", async () => {
    const { run, runnerId, worker } = await startOne();
    const fake = h.runner(runnerId);
    const stop = vi.spyOn(fake, "stopAgent");
    const close = vi.spyOn(fake, "closeAgent");
    const remove = vi.spyOn(fake, "removeWorktree");
    await disconnect(run, runnerId, worker);

    requestRunCancel(h.db, run.id, h.now);
    await worker.tick();
    h.advance(DEFAULT_MAX_RUN_MS);
    await worker.tick();
    expect(stateOf(run)).toBe("ended");
    expect(stop).not.toHaveBeenCalled();
    expect(close).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
  });

  it("Disconnected 런도 데몬을 다시 띄운 뒤 다시 연결을 확인한다", async () => {
    const { run, runnerId, worker } = await startOne();
    await disconnect(run, runnerId, worker);
    await worker.close();

    cutSsh(runnerId, false);
    const restarted = h.worker();
    await restarted.tick();
    expect(stateOf(run)).toBe("running");
  });
});

describe("실제 상태를 읽지 못함", () => {
  it("러너에 닿는데 폴링 오류가 이어져도 최대 실행 시간이 지나면 에이전트를 멈추고 시간 초과로 끝낸다", async () => {
    const { run, runnerId, worker } = await startOne();
    const fake = h.runner(runnerId);
    vi.spyOn(fake, "pollRun").mockRejectedValue(
      new AdapterError<RunnerErrorDetail>({ kind: "malformed-output", raw: "?" }),
    );
    await worker.tick();
    expect(stateOf(run)).toBe("running");

    h.advance(DEFAULT_MAX_RUN_MS);
    await worker.tick();
    expect(ended(run).agentResult).toBe("timed-out");
    expect(agentOf(run, runnerId).agentStopped).toBe(true);
  });

  it("폴링 오류 중 멈춘 뒤 기록하지 못해도 다음 바퀴에 시간 초과로 기록한다", async () => {
    const { run, runnerId, worker } = await startOne();
    const poll = vi
      .spyOn(h.runner(runnerId), "pollRun")
      .mockRejectedValueOnce(
        new AdapterError<RunnerErrorDetail>({ kind: "malformed-output", raw: "?" }),
      );
    h.advance(DEFAULT_MAX_RUN_MS);
    const stop = vi.spyOn(h.runner(runnerId), "stopAgent");
    h.db.$client.exec(
      "CREATE TRIGGER fail_end BEFORE UPDATE OF state ON runs BEGIN SELECT RAISE(ABORT, 'locked'); END",
    );
    await worker.tick();
    expect(stateOf(run)).toBe("running");
    expect(stop).toHaveBeenCalledTimes(1);

    h.db.$client.exec("DROP TRIGGER fail_end");
    poll.mockRestore();
    await worker.tick();
    expect(ended(run).agentResult).toBe("timed-out");
    expect(stop).toHaveBeenCalledTimes(1);
  });

  it("폴링 오류가 이어져도 취소 요청은 에이전트를 멈추고 끝낸다", async () => {
    const { run, runnerId, worker } = await startOne();
    vi.spyOn(h.runner(runnerId), "pollRun").mockRejectedValue(
      new AdapterError<RunnerErrorDetail>({ kind: "malformed-output", raw: "?" }),
    );
    requestRunCancel(h.db, run.id, h.now);
    await worker.tick();
    expect(ended(run).agentResult).toBe("canceled");
    expect(agentOf(run, runnerId).agentStopped).toBe(true);
    expect(hasPendingCancelRequest(h.db, run.id)).toBe(false);
  });
});

describe("취소", () => {
  it("PR이 열린 Running 런은 에이전트를 멈춘 뒤 운영자가 취소함으로 끝내고 PR 상태를 기록한다", async () => {
    const { run, runnerId, worker } = await startOne();
    h.putPullRequest(current(run), "open");
    requestRunCancel(h.db, run.id, h.now);

    await worker.tick();
    const found = ended(run);
    expect(found).toMatchObject({
      agentResult: "canceled",
      prState: "open",
      runnerUnreached: false,
    });
    expect(summarizeRunOutcome(found)).toEqual({
      outcome: "canceled",
      worktree: "keep-until-pr-settles",
    });
    expect(agentOf(run, runnerId).agentStopped).toBe(true);
    expect(hasPendingCancelRequest(h.db, run.id)).toBe(false);
  });

  it("Queued 런은 바로 끝내고 PR 상태를 없음으로 둔다", async () => {
    const { runnerId, worker } = await startOne();
    const queued = h.assign("ENG-2", projectA);
    await worker.tick();
    expect(stateOf(queued)).toBe("queued");

    requestRunCancel(h.db, queued.id, h.now);
    await worker.tick();
    expect(ended(queued)).toMatchObject({
      agentResult: "canceled",
      prState: "none",
      startedAt: null,
      runnerUnreached: false,
    });
    expect(hasPendingCancelRequest(h.db, queued.id)).toBe(false);
    expect(h.runner(runnerId).startCalls).toHaveLength(1);
  });

  it("Waiting for Input 런은 에이전트를 멈춘 뒤 끝낸다", async () => {
    const { run, runnerId, worker } = await startOne();
    h.runner(runnerId).ask(worktreeOf(run), { body: "어떻게 할까요?" });
    await worker.tick();
    expect(stateOf(run)).toBe("waiting-for-input");

    requestRunCancel(h.db, run.id, h.now);
    await worker.tick();
    expect(ended(run).agentResult).toBe("canceled");
    expect(agentOf(run, runnerId).agentStopped).toBe(true);
  });

  it("멈추기가 실패하면 요청을 처리하지 않은 채 두고 다음 바퀴에 다시 시도한다", async () => {
    const { run, runnerId, worker } = await startOne();
    const stop = vi
      .spyOn(h.runner(runnerId), "stopAgent")
      .mockRejectedValueOnce(new AdapterError(runnerError("stop_unknown")));
    requestRunCancel(h.db, run.id, h.now);

    await worker.tick();
    expect(stateOf(run)).toBe("running");
    expect(hasPendingCancelRequest(h.db, run.id)).toBe(true);

    await worker.tick();
    expect(ended(run).agentResult).toBe("canceled");
    expect(hasPendingCancelRequest(h.db, run.id)).toBe(false);
    expect(stop).toHaveBeenCalledTimes(2);
  });

  it("Disconnected 런은 다시 연결되면 에이전트를 멈추고 운영자가 취소함으로 끝낸다", async () => {
    const { run, runnerId, worker } = await startOne();
    await disconnect(run, runnerId, worker);
    requestRunCancel(h.db, run.id, h.now);
    await worker.tick();
    expect(stateOf(run)).toBe("disconnected");

    cutSsh(runnerId, false);
    await worker.tick();
    expect(ended(run)).toMatchObject({ agentResult: "canceled", runnerUnreached: false });
    expect(agentOf(run, runnerId).agentStopped).toBe(true);
  });

  it("취소 중에 Disconnected가 된 런이 다시 닿지 않은 채 최대 실행 시간이 지나면 러너에 닿지 못한 채 운영자가 취소함으로 끝낸다", async () => {
    const { run, runnerId, worker } = await startOne();
    h.putPullRequest(current(run), "open");
    requestRunCancel(h.db, run.id, h.now);
    cutSsh(runnerId);
    await worker.tick();
    expect(stateOf(run)).toBe("running");
    h.advance(DISCONNECT_AFTER_MS);
    await worker.tick();
    expect(stateOf(run)).toBe("disconnected");

    h.advance(DEFAULT_MAX_RUN_MS);
    await worker.tick();
    const found = ended(run);
    expect(found).toMatchObject({
      agentResult: "canceled",
      prState: "open",
      runnerUnreached: true,
    });
    expect(summarizeRunOutcome(found)).toEqual({
      outcome: "canceled",
      worktree: "operator-decides",
    });
    expect(hasPendingCancelRequest(h.db, run.id)).toBe(false);
  });

  it("취소 중에 완료 보고가 오면 에이전트를 닫고 운영자가 취소함으로 끝내며 보고 본문을 남긴다", async () => {
    const { run, runnerId, worker } = await startOne();
    requestRunCancel(h.db, run.id, h.now);
    h.runner(runnerId).report(worktreeOf(run), { outcome: "succeeded", body: "다 했어요" });

    await worker.tick();
    expect(ended(run).agentResult).toBe("canceled");
    expect(getRunWithRecords(h.db, run.id)?.records.reportBody).toBe("다 했어요");
    expect(agentOf(run, runnerId)).toMatchObject({ agentClosed: true, agentStopped: false });
  });

  it("시작을 보낸 Queued 런의 취소는 시작했는지 확인하지 못해도 다시 시작을 보내지 않는다", async () => {
    const runnerA = h.addRunner({ id: "runner-a", capacity: 1, projects: [projectA] });
    const run = h.assign("ENG-1", projectA);
    const fake = h.runner(runnerA);
    fake.failNextStart = { kind: "start-outcome-unknown", detail: "lost" };
    const worker = h.worker();
    await worker.tick();
    expect(stateOf(run)).toBe("queued");
    expect(fake.startCalls).toHaveLength(1);

    requestRunCancel(h.db, run.id, h.now);
    vi.spyOn(fake, "findStartedRun")
      .mockRejectedValueOnce(new AdapterError(runnerError("busy")))
      .mockResolvedValue(null);
    await worker.tick();
    expect(stateOf(run)).toBe("queued");
    expect(fake.startCalls).toHaveLength(1);

    await worker.tick();
    expect(ended(run)).toMatchObject({ agentResult: "canceled", prState: "none" });
    expect(fake.startCalls).toHaveLength(1);
  });

  it("이미 Ended인 런의 요청은 처리하지 않는다", async () => {
    const { run, runnerId, worker } = await startOne();
    requestRunCancel(h.db, run.id, h.now);
    h.runner(runnerId).vanish(worktreeOf(run));
    changeRunState(
      h.db,
      run.id,
      { to: "ended", agentResult: "ended-without-report", prState: "none" },
      h.now,
    );

    await worker.tick();
    expect(ended(run).agentResult).toBe("ended-without-report");
    expect(hasPendingCancelRequest(h.db, run.id)).toBe(true);
  });
});

describe("폴링 주기(0232)", () => {
  function agentRefOf(run: StoredRun) {
    const found = current(run);
    if (found.state === "queued" || found.agentRef === null) throw new Error("run has not started");
    return found.agentRef;
  }

  it("러너마다 그 러너의 런을 알리며 주기를 열고, 런을 모두 폴링한 뒤 닫는다", async () => {
    const runnerA = h.addRunner({ id: "runner-a", capacity: 2, projects: [projectA] });
    const runnerB = h.addRunner({ id: "runner-b", capacity: 1, projects: [projectB] });
    const first = h.assign("ENG-1", projectA);
    const second = h.assign("ENG-2", projectA);
    const elsewhere = h.assign("ENG-3", projectB);
    const worker = h.worker();
    await worker.tick();
    expect([first, second, elsewhere].map(stateOf)).toEqual(["running", "running", "running"]);
    h.runner(runnerA).pollCycleEvents.length = 0;
    h.runner(runnerB).pollCycleEvents.length = 0;

    await worker.tick();

    const onA = h.runner(runnerA).pollCycleEvents;
    const bothAgents = [agentRefOf(first), agentRefOf(second)].sort();
    expect(onA.map((event) => event.kind)).toEqual(["begin", "poll", "poll", "end"]);
    expect(onA.flatMap((event) => (event.kind === "begin" ? event.agents : [])).sort()).toEqual(
      bothAgents,
    );
    expect(onA.flatMap((event) => (event.kind === "poll" ? [event.agent] : [])).sort()).toEqual(
      bothAgents,
    );
    expect(h.runner(runnerB).pollCycleEvents).toEqual([
      { kind: "begin", agents: [agentRefOf(elsewhere)] },
      { kind: "poll", agent: agentRefOf(elsewhere) },
      { kind: "end" },
    ]);
  });
});

describe("러너 상태 확인", () => {
  it("간격마다 Online/Offline, 확인 시각, 러너 쪽 프로젝트, GitHub 인증을 DB에 쓴다", async () => {
    const runnerId = h.addRunner({ id: "runner-a", capacity: 1, projects: [projectA] });
    const worker = h.worker();
    const stored = () => listRunners(h.db).find((r) => r.id === runnerId);

    h.runner(runnerId).setProjects([
      { id: projectA, displayName: "a", setupState: "ready" },
      { id: projectB, displayName: "b", setupState: "ready" },
    ]);
    h.setPushAuth(runnerId, false);
    await worker.tick();
    expect(stored()?.projects.map((p) => p.id)).toEqual([projectA]);

    h.advance(RUNNER_CHECK_INTERVAL_MS);
    await worker.tick();
    expect(stored()).toMatchObject({ online: true, assignmentBlocked: true, checkedAt: h.now });
    expect(stored()?.projects.map((p) => p.id)).toEqual([projectA, projectB]);
    const brokenAuth = stored()?.prerequisites?.filter((p) => p.blocksAssignment);
    expect(brokenAuth?.map((p) => p.satisfied)).toEqual([false]);

    cutSsh(runnerId);
    h.advance(RUNNER_CHECK_INTERVAL_MS);
    await worker.tick();
    expect(stored()).toMatchObject({ online: false, assignmentBlocked: true, checkedAt: h.now });
    expect(stored()?.projects.map((p) => p.id)).toEqual([projectA, projectB]);
    expect(stored()?.prerequisites?.filter((p) => p.blocksAssignment)).toEqual(brokenAuth);
  });

  it("정한 러너에서 러너 쪽 프로젝트가 사라진 Queued 런은 러너를 비우고 순서에서 빠진다(Q78)", async () => {
    const runnerA = h.addRunner({ id: "runner-a", capacity: 1, projects: [projectA] });
    const runnerB = h.addRunner({ id: "runner-b", capacity: 1, projects: [projectB] });
    const worker = h.worker();
    const busy = h.assign("ENG-1", projectA);
    await worker.tick();
    expect(stateOf(busy)).toBe("running");
    const head = h.assign("ENG-2", projectA);
    const behind = h.assign("ENG-3", projectB);
    await worker.tick();
    expect(current(head)).toMatchObject({ state: "queued", runnerId: runnerA });
    expect(current(behind)).toMatchObject({ state: "running", runnerId: runnerB });

    h.runner(runnerA).setProjects([]);
    h.advance(RUNNER_CHECK_INTERVAL_MS);
    await worker.tick();
    expect(current(head)).toMatchObject({ state: "queued", runnerId: null });
  });

  it("GitHub 인증이 깨진 러너로 정한 Queued 런은 러너 확인 뒤 러너를 비운다(Q82.22)", async () => {
    const runnerA = h.addRunner({ id: "runner-a", capacity: 1, projects: [projectA] });
    const worker = h.worker();
    const busy = h.assign("ENG-1", projectA);
    await worker.tick();
    const head = h.assign("ENG-2", projectA);
    await worker.tick();
    expect(current(head)).toMatchObject({ state: "queued", runnerId: runnerA });

    h.setPushAuth(runnerA, false);
    h.advance(RUNNER_CHECK_INTERVAL_MS);
    await worker.tick();
    expect(current(head)).toMatchObject({ state: "queued", runnerId: null });
    expect(stateOf(busy)).toBe("running");
  });
});

describe("대기열 맨 앞이 막히지 않음 (0037 남은 위험)", () => {
  it("이미 시작했는지 찾는 일이 계속 실패해도 맨 앞 런이 뒤 런을 막지 않는다", async () => {
    const runnerA = h.addRunner({ id: "runner-a", capacity: 1, projects: [projectA] });
    h.addRunner({ id: "runner-b", capacity: 1, projects: [projectB] });
    const head = h.assign("ENG-1", projectA);
    const behind = h.assign("ENG-2", projectB);
    h.runner(runnerA).loseNextStartResponse = true;
    vi.spyOn(h.runner(runnerA), "findStartedRun").mockRejectedValue(
      new AdapterError<RunnerErrorDetail>({ kind: "malformed-output", raw: "?" }),
    );
    const worker = h.worker();

    await worker.tick();
    expect(stateOf(head)).toBe("queued");
    await worker.tick();
    expect(current(head)).toMatchObject({ state: "queued", runnerId: runnerA });
    expect(stateOf(behind)).toBe("running");
    expect(h.runner(runnerA).startCalls).toHaveLength(1);
  });

  it("트래커에서 티켓이 지워진 맨 앞 런은 시작할 수 없음으로 끝내 뒤 런을 막지 않는다", async () => {
    h.addRunner({ id: "runner-a", capacity: 1, projects: [projectA] });
    const head = h.assign("ENG-1", projectA);
    const behind = h.assign("ENG-2", projectA);
    h.tracker.tickets.delete(current(head).ticket.key);

    const worker = h.worker();
    await worker.tick();
    expect(ended(head)).toMatchObject({ agentResult: "could-not-start", prState: "none" });
    expect(getRunWithRecords(h.db, head.id)?.records.startError).toContain("ticket-not-found");
    await worker.tick();
    expect(stateOf(behind)).toBe("running");
  });
});

function runnerError(code: string): RunnerErrorDetail {
  return { kind: "runner-error", code, message: code };
}

describe("멈추기·재개(0118)", () => {
  async function pause(run: StoredRun, worker: Worker): Promise<void> {
    expect(requestRunControl(h.db, run.id, "pause", h.now)).toMatchObject({ ok: true });
    await worker.tick();
    expect(stateOf(run)).toBe("paused");
  }

  it("멈추기는 에이전트만 멈추고 워크트리·capacity를 그대로 두며, 재개하면 같은 대화로 이어 Running이 된다", async () => {
    const { run, runnerId, worker } = await startOne();
    await pause(run, worker);
    const agent = agentOf(run, runnerId);
    expect(agent.paused).toBe(true);
    expect(agent.agentStopped).toBe(false);
    expect(h.runner(runnerId).removed).toEqual([]);
    expect(getRunControlRequest(h.db, run.id)).toMatchObject({ status: "done" });

    h.assign("ENG-2", projectA);
    await worker.tick();
    expect(listRuns(h.db, { states: ["queued"] })).toHaveLength(1);

    expect(requestRunControl(h.db, run.id, "resume", h.now)).toMatchObject({ ok: true });
    await worker.tick();
    expect(stateOf(run)).toBe("running");
    expect(agent.paused).toBe(false);
    expect(agent.resumes.map((resume) => resume.agent)).toEqual([current(run).agent]);
    expect(agent.resumes[0]?.message).not.toBe("");
  });

  it("Paused 동안 최대 실행 시간 시계도 멈추고, 재개하면 남은 시간부터 센다", async () => {
    const { run, worker } = await startOne();
    h.advance(DEFAULT_MAX_RUN_MS - 10 * MINUTE);
    await pause(run, worker);

    h.advance(3 * DEFAULT_MAX_RUN_MS);
    await worker.tick();
    expect(stateOf(run)).toBe("paused");

    expect(requestRunControl(h.db, run.id, "resume", h.now)).toMatchObject({ ok: true });
    await worker.tick();
    expect(stateOf(run)).toBe("running");
    h.advance(10 * MINUTE - 1);
    await worker.tick();
    expect(stateOf(run)).toBe("running");
    h.advance(1);
    await worker.tick();
    expect(ended(run).agentResult).toBe("timed-out");
  });

  it("멈춘 에이전트가 사라져도 Paused로 두고, 재개하면 같은 워크트리에서 새 에이전트를 띄운다", async () => {
    const { run, runnerId, worker } = await startOne();
    await pause(run, worker);
    const before = current(run);
    h.runner(runnerId).vanish(worktreeOf(run), "runner rebooted");
    await worker.tick();
    expect(stateOf(run)).toBe("paused");

    expect(requestRunControl(h.db, run.id, "resume", h.now)).toMatchObject({ ok: true });
    await worker.tick();
    const after = current(run);
    expect(after.state).toBe("running");
    expect(after.state === "running" && before.state === "paused" ? after.agentRef : null).not.toBe(
      before.state === "paused" ? before.agentRef : null,
    );
    expect(after.state === "running" ? after.worktree : null).toBe(worktreeOf(run));
    const restartPrompt = agentOf(run, runnerId).resumes[0]?.restartPrompt;
    expect(restartPrompt).toContain(agentOf(run, runnerId).input.brief);
    expect(restartPrompt).toContain(FAKE_AGENT_PROTOCOL);
  });

  it("Paused 중에 취소하면 에이전트를 멈추고 운영자가 취소함으로 끝낸다", async () => {
    const { run, runnerId, worker } = await startOne();
    await pause(run, worker);
    requestRunCancel(h.db, run.id, h.now);
    expect(requestRunControl(h.db, run.id, "resume", h.now)).toEqual({
      ok: false,
      reason: "cancelling",
    });
    await worker.tick();
    expect(ended(run).agentResult).toBe("canceled");
    expect(agentOf(run, runnerId).agentStopped).toBe(true);
  });

  it("Paused 중 러너에 5분 동안 닿지 않으면 Disconnected가 되고, 다시 닿으면 Paused로 돌아간다", async () => {
    const { run, runnerId, worker } = await startOne();
    await pause(run, worker);
    await disconnect(run, runnerId, worker);

    cutSsh(runnerId, false);
    await worker.tick();
    expect(stateOf(run)).toBe("paused");
    expect(agentOf(run, runnerId).paused).toBe(true);
  });

  it("멈춘 런의 러너가 최대 실행 시간보다 오래 꺼져 있어도 런을 끝내지 않는다", async () => {
    const { run, runnerId, worker } = await startOne();
    h.advance(DEFAULT_MAX_RUN_MS - MINUTE);
    await pause(run, worker);
    await disconnect(run, runnerId, worker);
    h.advance(3 * DEFAULT_MAX_RUN_MS);
    await worker.tick();
    expect(stateOf(run)).toBe("disconnected");

    cutSsh(runnerId, false);
    await worker.tick();
    expect(stateOf(run)).toBe("paused");
  });

  it("새 세션 시작 결과를 모르면 요청을 끝내지 않고, 다음 바퀴에 뜬 세션을 이어 받는다", async () => {
    const { run, runnerId, worker } = await startOne();
    await pause(run, worker);
    h.runner(runnerId).vanish(worktreeOf(run));
    h.runner(runnerId).loseNextResumeResponse = true;
    expect(requestRunControl(h.db, run.id, "resume", h.now)).toMatchObject({ ok: true });
    await worker.tick();
    expect(stateOf(run)).toBe("paused");
    expect(getRunControlRequest(h.db, run.id)).toMatchObject({ status: "pending" });

    await worker.tick();
    expect(stateOf(run)).toBe("running");
    expect(getRunControlRequest(h.db, run.id)).toMatchObject({ status: "done" });
    expect(agentOf(run, runnerId).resumes).toHaveLength(2);
  });

  it("결과를 모르는 재개 뒤 worker가 다시 떠도, 취소하면 뜬 세션을 이어 받아 멈추고 끝낸다", async () => {
    const { run, runnerId, worker } = await startOne();
    await pause(run, worker);
    h.runner(runnerId).vanish(worktreeOf(run));
    h.runner(runnerId).loseNextResumeResponse = true;
    expect(requestRunControl(h.db, run.id, "resume", h.now)).toMatchObject({ ok: true });
    await worker.tick();
    requestRunCancel(h.db, run.id, h.now);
    await h.worker().tick();
    expect(ended(run).agentResult).toBe("canceled");
    expect(agentOf(run, runnerId).agentStopped).toBe(true);
    expect(agentOf(run, runnerId).resumes.at(-1)?.startIfGone).toBe(false);
  });

  it("결과를 모르는 재개는 러너가 끊겨 Disconnected를 거쳐도 남아, 다시 닿으면 뜬 세션을 이어 받는다", async () => {
    const { run, runnerId, worker } = await startOne();
    await pause(run, worker);
    h.runner(runnerId).vanish(worktreeOf(run));
    h.runner(runnerId).loseNextResumeResponse = true;
    expect(requestRunControl(h.db, run.id, "resume", h.now)).toMatchObject({ ok: true });
    await worker.tick();
    await disconnect(run, runnerId, worker);
    expect(getRunControlRequest(h.db, run.id)).toMatchObject({ status: "pending" });

    cutSsh(runnerId, false);
    await worker.tick();
    expect(stateOf(run)).toBe("running");
    expect(getRunControlRequest(h.db, run.id)).toMatchObject({ status: "done" });
  });

  it("러너에 닿지 않으면 멈추기가 실패하고 그 이유를 남기며 Running 그대로 둔다", async () => {
    const { run, runnerId, worker } = await startOne();
    cutSsh(runnerId);
    expect(requestRunControl(h.db, run.id, "pause", h.now)).toMatchObject({ ok: true });
    await worker.tick();
    expect(stateOf(run)).toBe("running");
    expect(getRunControlRequest(h.db, run.id)).toMatchObject({
      status: "failed",
      error: "runner-unreachable",
    });
  });

  it("에이전트가 없어 멈추지 못하면 agent-not-running 으로 실패한다", async () => {
    const { run, runnerId, worker } = await startOne();
    h.runner(runnerId).failNextControl = {
      kind: "runner-error",
      code: "agent_not_running",
      message: "gone",
    };
    expect(requestRunControl(h.db, run.id, "pause", h.now)).toMatchObject({ ok: true });
    await worker.tick();
    expect(getRunControlRequest(h.db, run.id)).toMatchObject({
      status: "failed",
      error: "agent-not-running",
    });
  });
});

describe("러너에서 멈춘·막힌 에이전트(0120)", () => {
  function recordsOf(run: StoredRun) {
    const records = getRunWithRecords(h.db, run.id)?.records;
    if (records === undefined) throw new Error(`run ${run.id} has no records`);
    return records;
  }

  it("러너에서 에이전트 세션이 중단되면 '러너에서 멈춤' Paused가 되고 러너 자리를 지키며, 재개하면 같은 세션으로 이어 간다", async () => {
    const { run, runnerId, worker } = await startOne();
    h.advance(MINUTE);
    h.runner(runnerId).interruptOnRunner(worktreeOf(run), h.now);
    await worker.tick();
    expect(stateOf(run)).toBe("paused");
    expect(recordsOf(run).pauseSource).toBe("runner");

    h.assign("ENG-2", projectA);
    await worker.tick();
    expect(listRuns(h.db, { states: ["queued"] })).toHaveLength(1);

    h.advance(MINUTE);
    expect(requestRunControl(h.db, run.id, "resume", h.now)).toMatchObject({ ok: true });
    await worker.tick();
    expect(stateOf(run)).toBe("running");
    expect(recordsOf(run).pauseSource).toBeNull();
    expect(agentOf(run, runnerId).resumes).toHaveLength(1);
  });

  it("재개 뒤에는 그 전에 남은 중단 표시로 다시 멈추지 않는다", async () => {
    const { run, runnerId, worker } = await startOne();
    h.advance(MINUTE);
    h.runner(runnerId).interruptOnRunner(worktreeOf(run), h.now);
    await worker.tick();
    expect(stateOf(run)).toBe("paused");

    h.advance(MINUTE);
    expect(requestRunControl(h.db, run.id, "resume", h.now)).toMatchObject({ ok: true });
    h.runner(runnerId).interruptOnRunner(worktreeOf(run), new Date(h.now.getTime() - MINUTE));
    await worker.tick();
    await worker.tick();
    expect(stateOf(run)).toBe("running");
  });

  it("보고 없이 턴을 끝냈다는 러너 알림은 '보고 없이 멈춤' Paused가 되고 마지막 출력을 남긴다", async () => {
    const { run, runnerId, worker } = await startOne();
    h.advance(MINUTE);
    h.runner(runnerId).stopWithoutReport(worktreeOf(run), {
      at: h.now,
      lastOutput: ["로그인 버튼을 고쳤어요", "❯"],
    });
    await worker.tick();
    expect(stateOf(run)).toBe("paused");
    expect(recordsOf(run)).toMatchObject({
      pauseSource: "unreported",
      lastLog: ["로그인 버튼을 고쳤어요", "❯"],
    });
  });

  it("알림이 없어도 질문·보고 없이 끝난 턴이 10분 이어지면 '보고 없이 멈춤'이 되고 러너 로그 끝을 남긴다", async () => {
    const { run, runnerId, worker } = await startOne();
    h.advance(MINUTE);
    h.runner(runnerId).appendLog(worktreeOf(run), "테스트를 돌렸어요");
    h.runner(runnerId).stopWithoutReport(worktreeOf(run), { at: h.now, notified: false });
    h.advance(9 * MINUTE);
    await worker.tick();
    expect(stateOf(run)).toBe("running");

    h.advance(MINUTE);
    await worker.tick();
    expect(stateOf(run)).toBe("paused");
    expect(recordsOf(run)).toMatchObject({
      pauseSource: "unreported",
      lastLog: ["테스트를 돌렸어요"],
    });
  });

  it("러너에서 사람이 다시 일을 시키면 Running으로 돌아간다", async () => {
    const { run, runnerId, worker } = await startOne();
    h.advance(MINUTE);
    h.runner(runnerId).stopWithoutReport(worktreeOf(run), { at: h.now });
    await worker.tick();
    expect(stateOf(run)).toBe("paused");

    h.advance(MINUTE);
    h.runner(runnerId).continueOnRunner(worktreeOf(run), h.now);
    await worker.tick();
    expect(stateOf(run)).toBe("running");
    expect(recordsOf(run).pauseSource).toBeNull();
  });

  it("러너에서 멈춘 동안에도 최대 실행 시간 시계가 멈춘다", async () => {
    const { run, runnerId, worker } = await startOne();
    h.advance(DEFAULT_MAX_RUN_MS - 10 * MINUTE);
    h.runner(runnerId).interruptOnRunner(worktreeOf(run), h.now);
    await worker.tick();
    expect(stateOf(run)).toBe("paused");

    h.advance(3 * DEFAULT_MAX_RUN_MS);
    await worker.tick();
    expect(stateOf(run)).toBe("paused");

    h.runner(runnerId).continueOnRunner(worktreeOf(run), h.now);
    await worker.tick();
    expect(stateOf(run)).toBe("running");
    h.advance(10 * MINUTE - 1);
    await worker.tick();
    expect(stateOf(run)).toBe("running");
    h.advance(1);
    await worker.tick();
    expect(ended(run).agentResult).toBe("timed-out");
  });

  it("질문이 열려 있으면 보고 없이 멈춘 알림이 와도 Waiting for Input으로 둔다", async () => {
    const { run, runnerId, worker } = await startOne();
    h.advance(MINUTE);
    h.runner(runnerId).ask(worktreeOf(run), { body: "시안이 없어요. 어떻게 할까요?", at: h.now });
    h.runner(runnerId).stopWithoutReport(worktreeOf(run), { at: h.now });
    await worker.tick();
    expect(stateOf(run)).toBe("waiting-for-input");
  });

  it("러너가 끊긴 동안 중단된 에이전트도 다시 닿은 뒤 '러너에서 멈춤'으로 알아챈다", async () => {
    const { run, runnerId, worker } = await startOne();
    h.advance(MINUTE);
    await disconnect(run, runnerId, worker);
    h.runner(runnerId).interruptOnRunner(worktreeOf(run), h.now);
    h.advance(MINUTE);
    cutSsh(runnerId, false);
    await worker.tick();
    await worker.tick();
    expect(stateOf(run)).toBe("paused");
    expect(recordsOf(run).pauseSource).toBe("runner");
  });

  it("끊긴 동안 질문에 답한 런은 다시 닿은 뒤 답하기 전의 멈춤 알림으로 멈추지 않는다", async () => {
    const { run, runnerId, worker } = await startOne();
    h.advance(MINUTE);
    const question = h.runner(runnerId).ask(worktreeOf(run), { body: "어떻게 할까요?", at: h.now });
    h.runner(runnerId).stopWithoutReport(worktreeOf(run), { at: h.now });
    await worker.tick();
    expect(stateOf(run)).toBe("waiting-for-input");

    await disconnect(run, runnerId, worker);
    answerRunQuestion(
      h.db,
      { runId: run.id, questionId: question, answer: "A 로 해 주세요" },
      h.now,
    );
    h.advance(MINUTE);
    cutSsh(runnerId, false);
    await worker.tick();
    await worker.tick();
    expect(stateOf(run)).toBe("running");
  });

  it("답을 보낸 직후 Orca가 끝난 에이전트에게 전하지 못했다고 알리면, 초 단위 시각이 앞서도 '보고 없이 멈춤'이 된다", async () => {
    const { run, runnerId, worker } = await startOne();
    h.advance(MINUTE);
    const question = h.runner(runnerId).ask(worktreeOf(run), { body: "어떻게 할까요?", at: h.now });
    await worker.tick();
    expect(stateOf(run)).toBe("waiting-for-input");

    h.advance(MINUTE + 700);
    answerRunQuestion(h.db, { runId: run.id, questionId: question, answer: "A" }, h.now);
    await worker.tick();
    expect(stateOf(run)).toBe("running");

    h.runner(runnerId).stopWithoutReport(worktreeOf(run), {
      at: new Date(h.now.getTime() - 700),
    });
    await worker.tick();
    expect(stateOf(run)).toBe("paused");
    expect(recordsOf(run).pauseSource).toBe("unreported");
  });

  it("에이전트 상태를 모르면 Running 그대로 둔다", async () => {
    const { run, worker } = await startOne();
    h.advance(30 * MINUTE);
    await worker.tick();
    expect(stateOf(run)).toBe("running");
  });
});
