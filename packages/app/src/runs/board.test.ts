import { describe, expect, it } from "vitest";
import {
  DEFAULT_ENDED_DAYS,
  dayGroups,
  endedResultOf,
  isPrCiFailed,
  isProblemRun,
  medianOf,
  queuedOrder,
  runListViewOf,
  runWord,
  summarizeEnded,
} from "./board.js";
import type { BoardRun, WaitingFor } from "./board.js";
import { DEFAULT_STATS_PERIOD_DAYS } from "../stats/model.js";

type OpenRun = Exclude<BoardRun, { state: "ended" }>;

const base = {
  ticketTitle: null,
  trackerProject: "Web",
  branch: null,
  runner: null,
  agent: "claude",
  waitMs: 0,
  executionMs: 0,
  pullRequest: null,
  attention: false,
  runnerId: "a",
  waitingFor: null,
  waitingMs: null,
  handledInput: null,
};

function active(
  id: string,
  state: "running" | "waiting-for-input",
  runnerId = "a",
  waitingFor: WaitingFor | null = null,
): OpenRun {
  return { ...base, id, ticketKey: id, state, cancelling: false, runnerId, waitingFor };
}

function disconnected(id: string, runnerId = "a"): OpenRun {
  return {
    ...base,
    id,
    ticketKey: id,
    state: "disconnected",
    paused: false,
    cancelling: false,
    runnerId,
  };
}

function paused(id: string, runnerId = "a"): OpenRun {
  return {
    ...base,
    id,
    ticketKey: id,
    state: "paused",
    pausedMs: 1,
    cancelling: false,
    runnerId,
  };
}

function queued(id: string, waitMs: number): OpenRun {
  return {
    ...base,
    id,
    ticketKey: id,
    state: "queued",
    queuedReason: { kind: "behind" },
    cancelling: false,
    runnerId: null,
    waitMs,
  };
}

function signals(change: { ciFailed?: boolean; conflict?: boolean | null }) {
  return {
    ciFailed: change.ciFailed ?? false,
    checkTotal: 1,
    failedCount: change.ciFailed === true ? 1 : 0,
    failedChecks: [],
    checksTruncated: false,
    conflict: change.conflict ?? false,
    behindBy: 0,
    checkedAt: "2026-11-22T00:00:00.000Z",
  };
}

type EndedRun = Extract<BoardRun, { state: "ended" }>;

function ended(
  summary: "succeeded" | "failed" | "canceled",
  change: {
    pr?: ReturnType<typeof signals>;
    ci?: "success" | "failure" | "pending";
    prState?: "open" | "merged" | "closed";
    laterPrState?: "merged" | "closed" | null;
    agentResult?: EndedRun["agentResult"];
    endedAt?: string;
    executionMs?: number | null;
    id?: string;
  } = {},
): EndedRun {
  const id = change.id ?? summary;
  return {
    ...base,
    id,
    ticketKey: id,
    state: "ended",
    endedAt: change.endedAt ?? "2026-11-22T00:00:00.000Z",
    endedAgoMs: 0,
    executionMs: change.executionMs === undefined ? 0 : change.executionMs,
    agentResult:
      change.agentResult ??
      (summary === "succeeded"
        ? "reported-success"
        : summary === "canceled"
          ? "canceled"
          : "reported-failure"),
    prState: change.pr === undefined ? "none" : (change.prState ?? "open"),
    laterPrState: change.laterPrState ?? null,
    prReadError: null,
    summary,
    attention: false,
    pullRequest:
      change.pr === undefined
        ? null
        : {
            displayId: "#1",
            url: "https://code.example.com/acme/web/pull/1",
            ci: change.ci ?? (change.pr.ciFailed ? "failure" : "success"),
            signals: change.pr,
            checkedAt: "2026-11-22T00:00:00.000Z",
            checkedAgoMs: 0,
            closedOnHost: false,
          },
  };
}

describe("기다리는 런 차례", () => {
  it("오래 기다린 순이고 취소 중은 맨 아래다", () => {
    const cancelling = { ...queued("c", 99), cancelling: true };
    const list = queuedOrder([
      queued("new", 1),
      active("r", "running"),
      cancelling,
      queued("old", 9),
    ]);
    expect(list.map((r) => r.id)).toEqual(["old", "new", "c"]);
  });
});

describe("상태 한 마디", () => {
  it("끝나지 않은 런의 결과 자리 낱말을 고른다", () => {
    expect(runWord(active("r", "running"))).toBe("running");
    expect(runWord(active("q", "waiting-for-input", "a", "question"))).toBe("question");
    expect(runWord(active("p", "waiting-for-input", "a", "permission"))).toBe("permission");
    expect(runWord(active("h", "waiting-for-input", "a", "human-check"))).toBe("human-check");
    expect(runWord(active("u", "waiting-for-input"))).toBe("question");
    expect(runWord(paused("p"))).toBe("paused");
    expect(runWord(disconnected("d"))).toBe("disconnected");
    expect(runWord(queued("q", 1))).toBe("queued");
    expect(runWord({ ...active("c", "running"), cancelling: true })).toBe("cancelling");
  });

  it("끝난 런의 기본 기간은 Stats와 같은 14일이다(GAN-140)", () => {
    expect(DEFAULT_ENDED_DAYS).toBe(DEFAULT_STATS_PERIOD_DAYS);
    expect(DEFAULT_ENDED_DAYS).toBe(14);
  });
});

describe("문제 판정(GAN-43)", () => {
  it("Failed(시간 초과 포함)·Canceled·PR CI 실패는 문제다", () => {
    expect(isProblemRun(ended("failed"))).toBe(true);
    expect(isProblemRun(ended("failed", { agentResult: "timed-out" }))).toBe(true);
    expect(isProblemRun(ended("canceled"))).toBe(true);
    const ciFailed = ended("succeeded", { pr: signals({ ciFailed: true }) });
    expect(isPrCiFailed(ciFailed)).toBe(true);
    expect(isProblemRun(ciFailed)).toBe(true);
  });

  it("머지된 PR 의 지난 CI 실패와 충돌은 문제가 아니다", () => {
    const merged = ended("succeeded", { pr: signals({ ciFailed: true }), laterPrState: "merged" });
    expect(isProblemRun(merged)).toBe(false);
    const mergedAtEnd = ended("succeeded", {
      pr: signals({ ciFailed: true }),
      prState: "merged",
    });
    expect(isProblemRun(mergedAtEnd)).toBe(false);
    expect(isProblemRun(ended("succeeded", { pr: signals({ conflict: true }) }))).toBe(false);
    expect(isProblemRun(ended("succeeded"))).toBe(false);
    expect(isProblemRun(active("r", "running"))).toBe(false);
  });

  it("CI 신호가 없어도 CI 값이 실패면 문제다", () => {
    const run = ended("succeeded", { pr: signals({}), ci: "failure" });
    expect(isPrCiFailed(run)).toBe(true);
  });
});

describe("끝난 런 결과(GAN-43)", () => {
  it("성공한 런은 PR 상태, 실패·취소는 에이전트 결과다", () => {
    expect(endedResultOf(ended("succeeded"))).toEqual({ kind: "no-pr" });
    expect(endedResultOf(ended("succeeded", { pr: signals({}) }))).toEqual({
      kind: "pr",
      pr: "#1",
      result: "open",
    });
    expect(endedResultOf(ended("succeeded", { pr: signals({}), laterPrState: "merged" }))).toEqual({
      kind: "pr",
      pr: "#1",
      result: "merged",
    });
    expect(endedResultOf(ended("succeeded", { pr: signals({ ciFailed: true }) }))).toEqual({
      kind: "pr",
      pr: "#1",
      result: "ci-failed",
    });
    expect(endedResultOf(ended("failed", { agentResult: "timed-out" }))).toEqual({
      kind: "agent",
      agentResult: "timed-out",
    });
    expect(endedResultOf(ended("canceled", { pr: signals({}) }))).toEqual({
      kind: "agent",
      agentResult: "canceled",
    });
  });
});

describe("요약 숫자(GAN-43)", () => {
  it("일한 시간 중앙값은 가운데 값, 짝수면 가운데 둘의 평균이고 없으면 null 이다", () => {
    expect(medianOf([5, 1, 3])).toBe(3);
    expect(medianOf([4, 1, 3, 10])).toBe(4);
    expect(medianOf([])).toBeNull();
  });

  it("끝남·머지·문제 수와 일한 시간 중앙값을 센다", () => {
    const summary = summarizeEnded([
      ended("succeeded", { id: "m", pr: signals({}), laterPrState: "merged", executionMs: 60_000 }),
      ended("succeeded", { id: "o", pr: signals({}), executionMs: 180_000 }),
      ended("failed", { id: "f", executionMs: 120_000 }),
      ended("canceled", { id: "c", executionMs: null }),
      ended("succeeded", { id: "ci", pr: signals({ ciFailed: true }), executionMs: null }),
    ]);
    expect(summary).toEqual({
      ended: 5,
      merged: 1,
      problem: 3,
      problemKinds: { failed: 1, needsCheck: 0, canceled: 1, ciFailed: 1 },
      medianWorkedMs: 120_000,
    });
  });
});

describe("날짜 묶음(GAN-43)", () => {
  const now = new Date("2026-11-22T10:00:00.000Z");
  const at = (iso: string, id: string) => ended("succeeded", { endedAt: iso, id });

  it("운영자 시간대의 달력일로 오늘·어제·날짜 순으로 나누고 묶음 개수는 잘라 내기 전 수다", () => {
    const runs = [
      at("2026-11-22T09:00:00.000Z", "today"),
      at("2026-11-21T16:00:00.000Z", "seoul-today"),
      at("2026-11-21T10:00:00.000Z", "yesterday"),
      at("2026-11-19T10:00:00.000Z", "older"),
    ];
    const seoul = dayGroups(runs.slice(0, 3), runs, now, "Asia/Seoul");
    expect(seoul.map((g) => (g.kind === "day" ? g.relative : g.kind))).toEqual([
      "today",
      "yesterday",
    ]);
    expect(seoul.map((g) => g.runs.map((r) => r.id))).toEqual([
      ["today", "seoul-today"],
      ["yesterday"],
    ]);
    expect(seoul.map((g) => g.count)).toEqual([2, 1]);

    const utc = dayGroups(runs, runs, now, "UTC");
    expect(utc.map((g) => g.runs.map((r) => r.id))).toEqual([
      ["today"],
      ["seoul-today", "yesterday"],
      ["older"],
    ]);
    const older = utc[2];
    expect(older?.kind === "day" ? [older.relative, older.day] : null).toEqual([
      null,
      Date.UTC(2026, 10, 19),
    ]);
  });

  it("보이는 줄이 있는 날만 묶음이 되고 개수는 그날의 모든 런이다", () => {
    const runs = [at("2026-11-22T09:00:00.000Z", "a"), at("2026-11-22T08:00:00.000Z", "b")];
    const [group] = dayGroups(runs.slice(0, 1), runs, now, "UTC");
    expect(group?.runs).toHaveLength(1);
    expect(group?.count).toBe(2);
  });
});

describe("필터 주소 값(GAN-43)", () => {
  it("네 값은 그대로, 없으면 전체, 옛 review 는 문제다", () => {
    expect(runListViewOf(undefined)).toBe("all");
    for (const view of ["all", "now", "ended", "problem"] as const)
      expect(runListViewOf(view)).toBe(view);
    expect(runListViewOf("review")).toBe("problem");
  });
});
