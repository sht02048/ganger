import {
  toAgentId,
  toPullRequestId,
  toRunnerProjectId,
  toTicketKey,
  toTrackerProjectId,
} from "@ganger/core";
import { assignRun, changeRunState, requestRunCancel, updateRunRecords } from "@ganger/db";
import type { Database } from "@ganger/db";
import { describe, expect, it } from "vitest";
import { nextStepInputOfDetail, runNextStep } from "@ganger/app/run-next-step";
import { loadRunDetail } from "@ganger/app/run-detail/load";
import {
  isProblemRun,
  pickBoardConditions,
  runListViewOf,
  runListViewSearchSchema,
} from "@ganger/app/runs/board";
import type { RunsBoardPage } from "@ganger/app/runs/board";
import { loadBoardRun, loadRunsBoard } from "@ganger/app/runs/board-load";
import {
  connection,
  endedCases,
  labs,
  minutes,
  now,
  seedDatabase,
  startedOn,
} from "../testing/seed";

const DAY = 24 * 60 * 60_000;

function addFinished(
  db: Database,
  key: string,
  end: Date,
  change: {
    agentResult?: "reported-success" | "reported-failure" | "timed-out" | "canceled";
    prState?: "none" | "open" | "merged" | "closed";
    laterPrState?: "merged";
    ci?: "success" | "failure";
    conflict?: boolean;
    workedMinutes?: number;
  } = {},
) {
  const start = new Date(end.getTime() - (change.workedMinutes ?? 10) * 60_000);
  const assigned = assignRun(db, {
    ticket: { connection, key: toTicketKey(key) },
    trackerProject: toTrackerProjectId("tp-web"),
    runnerProject: toRunnerProjectId("github:acme/web"),
    agent: toAgentId("claude"),
    now: new Date(start.getTime() - 60_000),
  });
  if (!assigned.ok) throw new Error(assigned.reason);
  const id = assigned.run.id;
  const started = changeRunState(db, id, { to: "running", started: startedOn(`wt-${key}`) }, start);
  if (!started.ok) throw new Error(JSON.stringify(started.error));
  const prState = change.prState ?? "none";
  const result = changeRunState(
    db,
    id,
    { to: "ended", agentResult: change.agentResult ?? "reported-success", prState },
    end,
  );
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  if (prState !== "none")
    updateRunRecords(db, id, {
      pullRequest: {
        id: toPullRequestId(`pr-${key}`),
        displayId: `#${key}`,
        url: `https://code.example.com/acme/web/pull/${key}`,
        ci: change.ci ?? "success",
        checkedAt: end,
        signals: {
          open: prState === "open",
          headCommit: "abc",
          ciFailed: change.ci === "failure",
          checkTotal: 1,
          failedCount: change.ci === "failure" ? 1 : 0,
          failedChecks: [],
          checksTruncated: false,
          conflict: change.conflict ?? false,
          behindBy: 0,
        },
      },
    });
  if (change.laterPrState !== undefined)
    updateRunRecords(db, id, { laterPrState: { state: change.laterPrState, at: end } });
  return id;
}

const ids = (page: RunsBoardPage) => page.groups.flatMap((g) => g.runs.map((r) => r.id));
const kinds = (page: RunsBoardPage) =>
  page.groups.map((g) => (g.kind === "day" ? (g.relative ?? g.day) : g.kind));

describe("Runs 한 목록 읽기(GAN-43)", () => {
  it("도는 중 / 기다리는 중 / 끝난 날짜로 묶고 묶음 머리 개수를 센다", () => {
    const { db } = seedDatabase();
    const page = loadRunsBoard(db, undefined, now, { timeZone: "UTC" });
    expect(kinds(page)).toEqual(["live", "queued", "today"]);
    const [live, queued, today] = page.groups;
    expect(live?.runs.map((r) => r.state).sort()).toEqual(
      ["disconnected", "running", "waiting-for-input"].sort(),
    );
    expect(live?.count).toBe(3);
    expect(queued?.runs.every((r) => r.state === "queued")).toBe(true);
    expect(queued?.count).toBe(2);
    expect(today?.count).toBe(endedCases.length);
    expect(page.counts).toEqual({
      all: 3 + 2 + endedCases.length,
      now: 5,
      ended: endedCases.length,
      problem: endedCases.filter((c) => c.summary === "failed").length,
    });
  });

  it("날짜 묶음은 운영자 시간대의 달력일이다", () => {
    const { db } = seedDatabase();
    const lateUtc = addFinished(db, "ACME-LATE", new Date("2026-11-16T20:00:00Z"));
    const older = addFinished(db, "ACME-OLD", new Date("2026-11-14T12:00:00Z"));
    const utc = loadRunsBoard(db, undefined, now, { view: "ended", timeZone: "UTC" });
    expect(kinds(utc)).toEqual(["today", "yesterday", Date.UTC(2026, 10, 14)]);
    expect(utc.groups[1]?.runs.map((r) => r.id)).toEqual([lateUtc]);
    expect(utc.groups[2]?.runs.map((r) => r.id)).toEqual([older]);
    const seoul = loadRunsBoard(db, undefined, now, { view: "ended", timeZone: "Asia/Seoul" });
    expect(kinds(seoul)).toEqual(["today", Date.UTC(2026, 10, 14)]);
    expect(seoul.groups[0]?.runs.map((r) => r.id)).toContain(lateUtc);
    expect(seoul.groups[0]?.count).toBe(endedCases.length + 1);
  });

  it("view 네 값으로 거르고 개수는 거르기와 상관없다", () => {
    const { db } = seedDatabase();
    const all = loadRunsBoard(db, undefined, now);
    expect(all.view).toBe("all");
    const nowView = loadRunsBoard(db, undefined, now, { view: "now" });
    expect(kinds(nowView)).toEqual(["live", "queued"]);
    const ended = loadRunsBoard(db, undefined, now, { view: "ended", timeZone: "UTC" });
    expect(kinds(ended)).toEqual(["today"]);
    const problem = loadRunsBoard(db, undefined, now, { view: "problem" });
    expect(problem.groups.flatMap((g) => g.runs).every(isProblemRun)).toBe(true);
    expect(ids(problem)).toHaveLength(all.counts.problem);
    for (const page of [nowView, ended, problem]) expect(page.counts).toEqual(all.counts);
  });

  it("옛 주소 값 all 은 전체, review 는 문제다", () => {
    expect(runListViewOf(runListViewSearchSchema.parse("all"))).toBe("all");
    expect(runListViewOf(runListViewSearchSchema.parse("review"))).toBe("problem");
    expect(runListViewOf(undefined)).toBe("all");
    for (const view of ["now", "ended", "problem"] as const)
      expect(runListViewOf(runListViewSearchSchema.parse(view))).toBe(view);
    expect(runListViewSearchSchema.safeParse("other").success).toBe(false);
  });

  it("문제는 실패·취소·시간 초과·PR CI 실패이고, 머지된 PR 의 지난 CI 실패와 충돌은 빠진다", () => {
    const { db } = seedDatabase();
    const at = minutes(100);
    const timedOut = addFinished(db, "P-TIME", at, { agentResult: "timed-out" });
    const canceled = addFinished(db, "P-CANCEL", at, { agentResult: "canceled" });
    const ciFailed = addFinished(db, "P-CI", at, { prState: "open", ci: "failure" });
    const mergedCi = addFinished(db, "P-MERGED", at, {
      prState: "open",
      ci: "failure",
      laterPrState: "merged",
    });
    const conflict = addFinished(db, "P-CONFLICT", at, { prState: "open", conflict: true });
    const problem = ids(loadRunsBoard(db, undefined, now, { view: "problem" }));
    expect(problem).toEqual(expect.arrayContaining([timedOut, canceled, ciFailed]));
    expect(problem).not.toContain(mergedCi);
    expect(problem).not.toContain(conflict);
  });

  it("요약 숫자는 기간 안 끝난 런 전체를 잘라 내기 전에 센다", () => {
    const { db } = seedDatabase();
    addFinished(db, "S-1", minutes(90), {
      prState: "open",
      laterPrState: "merged",
      workedMinutes: 5,
    });
    addFinished(db, "S-2", minutes(91), { prState: "merged", workedMinutes: 200 });
    const page = loadRunsBoard(db, undefined, now, { endedLimit: 2, view: "ended" });
    const full = loadRunsBoard(db, undefined, now);
    expect(page.summary).toEqual(full.summary);
    expect(full.summary).toEqual({
      ended: endedCases.length + 2,
      merged: 3,
      problem: endedCases.filter((c) => c.summary === "failed").length,
      medianWorkedMs: 29 * 60_000,
    });
    const cut = loadRunsBoard(db, undefined, now, { endedLimit: 2, view: "problem" });
    expect(cut.summary).toEqual(full.summary);
  });

  it("f=failed 는 Failed 런만 남기고 문제 필터와 따로 겹친다", () => {
    const { db } = seedDatabase();
    addFinished(db, "F-CANCEL", minutes(100), { agentResult: "canceled" });
    addFinished(db, "F-CI", minutes(100), { prState: "open", ci: "failure" });
    const failedOnly = loadRunsBoard(db, undefined, now, { failedOnly: true });
    const failedKeys = endedCases.filter((c) => c.summary === "failed").map((c) => c.key);
    const keys = (page: RunsBoardPage) =>
      page.groups.flatMap((g) => g.runs.map((r) => r.ticketKey)).sort();
    expect(keys(failedOnly)).toEqual([...failedKeys].sort());
    expect(failedOnly.counts.now).toBe(0);
    const both = loadRunsBoard(db, undefined, now, { failedOnly: true, view: "problem" });
    expect(keys(both)).toEqual([...failedKeys].sort());
    expect(both.counts.problem).toBe(failedKeys.length);
    const problemOnly = loadRunsBoard(db, undefined, now, { view: "problem" });
    expect(keys(problemOnly)).toEqual([...failedKeys, "F-CANCEL", "F-CI"].sort());
  });

  it("기간 기본은 7일이고 도는 런은 기간과 상관없이 보인다", () => {
    const { db } = seedDatabase();
    const old = addFinished(db, "ACME-OLD", new Date(now.getTime() - 8 * DAY));
    const page = loadRunsBoard(db, undefined, now);
    expect(page.days).toBe(7);
    expect(ids(page)).not.toContain(old);
    expect(page.counts.now).toBeGreaterThan(0);
    const month = loadRunsBoard(db, undefined, now, { conditions: { days: 30 } });
    expect(ids(month)).toContain(old);
    expect(month.counts.now).toBe(page.counts.now);
  });

  it("오늘은 운영자 시간대의 오늘 끝난 런만이다", () => {
    const { db } = seedDatabase();
    const yesterday = addFinished(db, "ACME-Y", new Date(now.getTime() - DAY));
    const today = addFinished(db, "ACME-T", minutes(119));
    const page = loadRunsBoard(db, undefined, now, { conditions: { days: 1 }, timeZone: "UTC" });
    expect(ids(page)).toContain(today);
    expect(ids(page)).not.toContain(yesterday);
  });

  it("끝난 런은 페이지 크기만큼 읽고 더 있는지 알리며, 날짜 묶음 개수는 그날 전체다", () => {
    const { db } = seedDatabase();
    const page = loadRunsBoard(db, undefined, now, { view: "ended", endedLimit: 2 });
    expect(ids(page)).toHaveLength(2);
    expect(page.shownEnded).toBe(2);
    expect(page.moreEnded).toBe(true);
    expect(page.groups[0]?.count).toBe(endedCases.length);
    expect(page.counts.ended).toBe(endedCases.length);
  });

  it("러너 고르기 목록은 모든 러너다", () => {
    const { db } = seedDatabase();
    const page = loadRunsBoard(db, undefined, now, { conditions: { agent: "codex" } });
    expect(page.groups).toHaveLength(0);
    expect(page.runners).toEqual([
      { id: "runner-a", name: "runner-a" },
      { id: "runner-b", name: "runner-b" },
    ]);
  });

  it("처리할 일은 런 상세와 같은 함수로 정하고, 새 런이 있는 옛 런은 처리할 일이 없다", () => {
    const { db, ids } = seedDatabase();
    const failed = endedCases.find((c) => c.summary === "failed");
    if (failed === undefined) throw new Error("seed");
    const failedId = ids.get(failed.key) ?? "";
    expect(loadBoardRun(db, undefined, failedId, now)?.nextStep).not.toBe("none");
    const again = assignRun(db, {
      ticket: { connection, key: toTicketKey(failed.key) },
      trackerProject: toTrackerProjectId("tp-web"),
      runnerProject: toRunnerProjectId("github:acme/web"),
      agent: toAgentId("claude"),
      now: minutes(115),
    });
    expect(again.ok).toBe(true);
    expect(loadBoardRun(db, undefined, failedId, now)?.nextStep).toBe("none");
  });

  it("모든 런의 처리할 일이 런 상세와 같고, 취소 중인 Disconnected 도 같다", () => {
    const { db, ids } = seedDatabase();
    const disconnected = ids.get("ACME-12");
    if (disconnected === undefined) throw new Error("seed");
    expect(requestRunCancel(db, disconnected, minutes(110)).ok).toBe(true);
    for (const id of ids.values()) {
      const detail = loadRunDetail(db, id, now);
      if (detail.kind !== "found") throw new Error("detail");
      const workspace = detail.run.workspace.id;
      expect(loadBoardRun(db, workspace, id, now)?.nextStep).toBe(
        runNextStep(nextStepInputOfDetail(detail.run)),
      );
    }
    expect(loadBoardRun(db, undefined, disconnected, now)?.nextStep).toBe("none");
  });

  it("이어서 맡길 수 있는지는 목록이 아니라 고른 런 하나를 읽을 때 정한다", () => {
    const { db, ids } = seedDatabase();
    const failed = endedCases.find((c) => c.summary === "failed");
    if (failed === undefined) throw new Error("seed");
    const id = ids.get(failed.key) ?? "";
    const row = loadRunsBoard(db, undefined, now)
      .groups.flatMap((g) => g.runs)
      .find((r) => r.id === id);
    expect(row?.canContinue).toBe(false);
    expect(loadBoardRun(db, undefined, id, now)?.canContinue).toBe(true);
  });

  it("조건은 URL 값 그대로 칩이 되고 오늘(1)도 받는다", () => {
    expect(
      pickBoardConditions({ runner: "r", project: undefined, agent: "claude", days: 1 }),
    ).toEqual({ runner: "r", agent: "claude", days: 1 });
    const { db } = seedDatabase();
    const page = loadRunsBoard(db, undefined, now, {
      conditions: { runner: "runner-a", days: 14 },
    });
    expect(page.conditions).toEqual([
      { key: "runner", name: "runner-a" },
      { key: "days", days: 14 },
    ]);
  });

  it("목록 밖의 런도 sel 로 읽고, 다른 Workspace 의 런은 읽지 않는다", () => {
    const { db } = seedDatabase();
    const old = addFinished(db, "ACME-OLD", new Date(now.getTime() - 40 * DAY));
    expect(loadBoardRun(db, undefined, old, now)?.ticketKey).toBe("ACME-OLD");
    expect(loadBoardRun(db, labs, old, now)).toBeNull();
    expect(loadBoardRun(db, undefined, "none", now)).toBeNull();
  });
});
