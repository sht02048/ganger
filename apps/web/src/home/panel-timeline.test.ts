import {
  toPermissionRequestId,
  toPullRequestId,
  toQuestionId,
  toRunId,
  toTicketKey,
  toTrackerStateId,
} from "@ganger/core";
import type { RunId } from "@ganger/core";
import {
  answerRunQuestion,
  denyPermissionWait,
  recordPermissionWaits,
  recordRunQuestions,
  recordRunRelations,
  skipBlockerWait,
  updateRunRecords,
} from "@ganger/db";
import type { Database } from "@ganger/db";
import { describe, expect, it } from "vitest";
import { loadRunPanelTimeline } from "@ganger/app/home/panel-timeline";
import { splitReport } from "@ganger/app/home/report-split";
import type { PanelTimeline } from "@ganger/app/home/panel-timeline";
import { minutes, now, seedDatabase } from "../testing/seed";
import { assign, startedOn, walk } from "../run-detail/testing";

function timeline(db: Database, id: RunId): PanelTimeline {
  const loaded = loadRunPanelTimeline(db, id, now);
  if (loaded === null) throw new Error(`run ${id} not found`);
  return loaded;
}

function waitOn(db: Database, id: RunId, keys: ReadonlyArray<string>) {
  recordRunRelations(
    db,
    id,
    {
      priority: "none",
      blockers: keys.map((key) => ({
        key: toTicketKey(key),
        title: `${key} 제목`,
        state: { id: toTrackerStateId("started"), name: "In Progress", category: "started" },
      })),
      inCycle: new Set(),
    },
    minutes(50),
  );
}

describe("loadRunPanelTimeline(GAN-44)", () => {
  it("모르는 런이면 null 이다", () => {
    const { db } = seedDatabase();
    expect(loadRunPanelTimeline(db, toRunId("run-missing"), now)).toBeNull();
  });

  it("맡김·시작·질문·답·Permission·거절·PR 열림·끝남·머지를 시각 순서로 담는다", () => {
    const { db } = seedDatabase();
    const id = assign(db, "ACME-40", 50);
    waitOn(db, id, ["ACME-38", "ACME-39"]);
    walk(db, id, 50, [startedOn("ACME-40"), { to: "waiting-for-input" }, { to: "running" }]);
    recordRunQuestions(db, id, [
      {
        id: toQuestionId("q-1"),
        kind: "question",
        body: "재시도 간격을 바꿀까요?\n\n지금은 1초예요.",
        options: ["지수 백오프", "30초 고정"],
        askedAt: minutes(52),
      },
    ]);
    answerRunQuestion(
      db,
      { runId: id, questionId: toQuestionId("q-1"), answer: "지수 백오프", kind: "question" },
      minutes(53),
    );
    recordPermissionWaits(db, id, [
      { id: toPermissionRequestId("p-1"), detail: "git push --force", requestedAt: minutes(54) },
    ]);
    denyPermissionWait(
      db,
      { runId: id, permissionId: toPermissionRequestId("p-1"), reason: "force push 는 안 돼요" },
      minutes(55),
    );
    walk(db, id, 55, [
      {
        to: "ended",
        agentResult: "reported-success",
        prState: "open",
        reportBody: "재시도 간격을 지수 백오프로 바꿨어요. 남은 일은 문서 갱신이에요.",
      },
    ]);
    updateRunRecords(db, id, {
      pullRequest: {
        id: toPullRequestId("pr-40"),
        displayId: "#40",
        url: "https://example.com/acme/web/pull/40",
        ci: "success",
        checkedAt: minutes(57),
        openedAt: minutes(55),
        mergedAt: minutes(60),
      },
    });

    const loaded = timeline(db, id);
    expect(loaded.now).toBe(now.toISOString());
    expect(loaded.events).toEqual([
      { kind: "assigned", blockers: ["ACME-38", "ACME-39"], at: minutes(50).toISOString() },
      {
        kind: "started",
        runner: "runner-a",
        agent: "claude",
        waitMs: 60_000,
        branch: "acme/acme-40",
        at: minutes(51).toISOString(),
      },
      {
        kind: "question",
        title: "재시도 간격을 바꿀까요?",
        body: "재시도 간격을 바꿀까요?\n\n지금은 1초예요.",
        at: minutes(52).toISOString(),
      },
      { kind: "answer", text: "지수 백오프", at: minutes(53).toISOString() },
      { kind: "permission", detail: "git push --force", at: minutes(54).toISOString() },
      { kind: "denied", reason: "force push 는 안 돼요", at: minutes(55).toISOString() },
      { kind: "pr-opened", displayId: "#40", at: minutes(55).toISOString() },
      {
        kind: "ended",
        agentResult: "reported-success",
        outcome: "succeeded",
        report: "재시도 간격을 지수 백오프로 바꿨어요. 남은 일은 문서 갱신이에요.",
        at: minutes(56).toISOString(),
      },
      { kind: "merged", displayId: "#40", at: minutes(60).toISOString() },
    ]);
    const times = loaded.events.map((event) => Date.parse(event.at));
    expect(times).toEqual(times.toSorted((a, b) => a - b));
  });

  it("PR 열림·머지 시각이 비면 그 사건이 없다", () => {
    const { db } = seedDatabase();
    const id = assign(db, "ACME-41", 50);
    walk(db, id, 50, [
      startedOn("ACME-41"),
      { to: "ended", agentResult: "reported-success", prState: "open" },
    ]);
    updateRunRecords(db, id, {
      pullRequest: {
        id: toPullRequestId("pr-41"),
        displayId: "#41",
        url: "https://example.com/acme/web/pull/41",
        ci: "success",
        checkedAt: minutes(52),
      },
      laterPrState: { state: "merged", at: minutes(70) },
    });
    const kinds = timeline(db, id).events.map((event) => event.kind);
    expect(kinds).toEqual(["assigned", "started", "ended"]);
  });

  it("멈춤과 재개를 시각 순서로 담는다(GAN-122)", () => {
    const { db } = seedDatabase();
    const id = assign(db, "ACME-42", 50);
    walk(db, id, 50, [
      startedOn("ACME-42"),
      { to: "paused", source: "runner" },
      { to: "running" },
      { to: "paused", source: "unreported" },
    ]);
    const events = timeline(db, id).events;
    expect(events.map((event) => event.kind)).toEqual([
      "assigned",
      "started",
      "paused",
      "unpaused",
      "paused",
    ]);
    expect(events[2]?.at).toBe(minutes(52).toISOString());
  });

  it("실패로 끝난 런은 끝남 사건에 실패 결과와 보고 본문을 붙이고, 선행 티켓이 없으면 맡김에 키가 없다", () => {
    const { db } = seedDatabase();
    const id = assign(db, "ACME-42", 50);
    walk(db, id, 50, [
      startedOn("ACME-42"),
      {
        to: "ended",
        agentResult: "reported-failure",
        prState: "none",
        reportBody: "테스트 하나를 고치지 못했어요.",
      },
    ]);
    const events = timeline(db, id).events;
    expect(events[0]).toEqual({ kind: "assigned", blockers: [], at: minutes(50).toISOString() });
    expect(events.at(-1)).toEqual({
      kind: "ended",
      agentResult: "reported-failure",
      outcome: "failed",
      report: "테스트 하나를 고치지 못했어요.",
      at: minutes(52).toISOString(),
    });
  });

  it("기다림을 건너뛴 런은 맡김에 선행 티켓 키가 없고, Queued 런은 끝나지 않은 선행 티켓만 담는다", () => {
    const { db } = seedDatabase();
    const skipped = assign(db, "ACME-44", 50);
    waitOn(db, skipped, ["ACME-38"]);
    expect(skipBlockerWait(db, skipped, minutes(51))).toMatchObject({ ok: true });
    expect(timeline(db, skipped).events[0]).toEqual({
      kind: "assigned",
      blockers: [],
      at: minutes(50).toISOString(),
    });

    const queued = assign(db, "ACME-45", 50);
    recordRunRelations(
      db,
      queued,
      {
        priority: "none",
        blockers: [
          {
            key: toTicketKey("ACME-38"),
            title: "끝난 선행",
            state: { id: toTrackerStateId("done"), name: "Done", category: "completed" },
          },
          {
            key: toTicketKey("ACME-39"),
            title: "도는 선행",
            state: { id: toTrackerStateId("started"), name: "In Progress", category: "started" },
          },
        ],
        inCycle: new Set(),
      },
      minutes(50),
    );
    expect(timeline(db, queued).events[0]).toMatchObject({
      kind: "assigned",
      blockers: ["ACME-39"],
    });
  });

  it("Human Check 사건 제목은 요청 첫 줄이다", () => {
    const { db } = seedDatabase();
    const id = assign(db, "ACME-43", 50);
    walk(db, id, 50, [startedOn("ACME-43"), { to: "waiting-for-input" }]);
    recordRunQuestions(db, id, [
      {
        id: toQuestionId("hc-1"),
        kind: "human-check",
        body: "PR #43 머지를 확인해 주세요\n\nCheck: 저장 버튼\n\nRisk: 되돌리기 쉬워요",
        options: [],
        askedAt: minutes(53),
      },
    ]);
    expect(timeline(db, id).events.at(-1)).toMatchObject({
      kind: "human-check",
      title: "PR #43 머지를 확인해 주세요",
    });
  });
});

describe("splitReport(GAN-44)", () => {
  it("「남은 일」로 시작하는 문장이 있을 때만 그 뒤를 남은 일로 나눈다", () => {
    expect(splitReport("고쳤어요. 남은 일은 문서 갱신이에요.")).toEqual({
      done: "고쳤어요.",
      left: "문서 갱신이에요.",
    });
    expect(splitReport("고쳤어요.\n\n남은 일: 문서 갱신")).toEqual({
      done: "고쳤어요.",
      left: "문서 갱신",
    });
    expect(splitReport("고쳤어요. 남은 일은 없어요.")).toEqual({
      done: "고쳤어요.",
      left: "남은 일은 없어요.",
    });
    expect(splitReport("고쳤어요. 이 남은 일은 그대로예요.")).toEqual({
      done: "고쳤어요. 이 남은 일은 그대로예요.",
      left: null,
    });
    expect(splitReport("남은 일은 문서 갱신이에요.")).toEqual({
      done: "남은 일은 문서 갱신이에요.",
      left: null,
    });
  });
});
