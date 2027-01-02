import { toTicketKey } from "@ganger/core";
import type { MergeBlock } from "@ganger/core";
import { describe, expect, it } from "vitest";
import { prCheckGroupsOf, prStatusOf, prTitleWithoutKey } from "./pr-signals-view.js";
import type { MergeView, PrSignalsView, PrStatusInput } from "./pr-signals-view.js";

const clean: PrSignalsView = {
  ciFailed: false,
  checkTotal: 4,
  failedCount: 0,
  failedChecks: [],
  checksTruncated: false,
  conflict: false,
  behindBy: 0,
  checkedAt: "2026-11-23T00:00:00.000Z",
};
const failed = { ...clean, ciFailed: true, failedCount: 2, failedChecks: ["lint", "e2e"] };

function merge(blocked: MergeBlock | null): MergeView {
  return {
    methods: ["squash"],
    defaultMethod: "squash",
    blocked,
    noPermission: false,
    headCommit: "abc",
  };
}

function pr(over: Partial<PrStatusInput> = {}): PrStatusInput {
  return {
    state: "open",
    settledAt: null,
    settledAgoMs: null,
    ci: "success",
    signals: clean,
    merge: merge(null),
    ...over,
  };
}

const running = {
  items: [
    { name: "build", state: "pass" as const, url: null },
    { name: "e2e", state: "pending" as const, url: null },
    { name: "lint", state: "fail" as const, url: null },
    { name: "docs", state: "pending" as const, url: null },
  ],
  total: 7,
};

describe("PR 상태 한 줄(MIN-231)", () => {
  it("충돌과 CI 실패가 함께면 충돌을 말하고 CI 실패 수를 덧붙인다", () => {
    expect(prStatusOf(pr({ signals: { ...failed, conflict: true } }))).toEqual({
      kind: "conflict",
      ciFailed: true,
      failedCount: 2,
    });
    expect(prStatusOf(pr({ merge: merge("conflict") })).kind).toBe("conflict");
  });

  it.each(["behind", "draft", "rules", null] as const)(
    "CI 실패는 %s 보다 먼저이고 실패한 검사 이름을 준다",
    (blocked) => {
      expect(prStatusOf(pr({ ci: "failure", signals: failed, merge: merge(blocked) }))).toEqual({
        kind: "ci-failed",
        failedCount: 2,
        atLeast: false,
        names: ["lint", "e2e"],
      });
    },
  );

  it.each(["behind", "draft"] as const)("%s 는 CI 도는 중보다 먼저다", (blocked) => {
    expect(prStatusOf(pr({ ci: "pending", merge: merge(blocked) }))).toEqual({ kind: blocked });
  });

  it("보호 규칙이 막은 채 CI 가 돌면 도는 중을 말하고, CI 가 끝났으면 규칙을 말한다", () => {
    expect(prStatusOf(pr({ ci: "pending", checks: running, merge: merge("rules") }))).toEqual({
      kind: "ci-pending",
      pendingCount: 2,
      atLeast: false,
      effect: "blocks",
    });
    expect(prStatusOf(pr({ merge: merge("rules") }))).toEqual({ kind: "rules" });
  });

  it("막지 않는 CI 가 돌면 머지를 막지 않는다고 알린다", () => {
    expect(prStatusOf(pr({ ci: "pending" }))).toEqual({
      kind: "ci-pending",
      pendingCount: 0,
      atLeast: false,
      effect: "free",
    });
  });

  it.each([
    ["충돌 여부", { signals: { ...clean, conflict: null } }],
    ["머지 정보", { merge: null }],
    ["PR 정보", { signals: null, merge: null }],
  ])("%s를 모르면 도는 CI 가 머지를 막는지 말하지 않는다", (_, over) => {
    expect(prStatusOf(pr({ ci: "pending", ...over }))).toMatchObject({
      kind: "ci-pending",
      effect: "unknown",
    });
  });

  it("검사를 다 받지 못했으면 도는 수가 그 이상일 수 있다고 알린다", () => {
    const signals = { ...clean, checksTruncated: true };
    expect(prStatusOf(pr({ ci: "pending", checks: running, signals }))).toMatchObject({
      pendingCount: 2,
      atLeast: true,
    });
  });

  it("막는 것이 없으면 머지할 수 있고, 머지 정보나 충돌을 모르면 모른다고 한다", () => {
    expect(prStatusOf(pr())).toEqual({
      kind: "ready",
      ci: "passed",
      checkTotal: 4,
      conflictFree: true,
    });
    expect(prStatusOf(pr({ merge: null })).kind).toBe("unknown");
    expect(prStatusOf(pr({ signals: { ...clean, conflict: null } })).kind).toBe("unknown");
  });

  it("base 가 뒤처졌어도 레포가 요구하지 않으면 머지할 수 있다", () => {
    expect(prStatusOf(pr({ signals: { ...clean, behindBy: 9 } })).kind).toBe("ready");
  });

  it("머지·닫힘은 다른 신호보다 먼저다", () => {
    const at = "2026-11-23T00:00:00.000Z";
    expect(
      prStatusOf(pr({ state: "merged", settledAt: at, settledAgoMs: 5, ci: "failure" })),
    ).toEqual({ kind: "merged", at, agoMs: 5 });
    expect(prStatusOf(pr({ state: "closed" }))).toEqual({ kind: "closed" });
  });
});

describe("검사 목록 나누기(MIN-231)", () => {
  it("실패, 도는 중 순서로 위에 두고 통과와 받지 못한 수를 가른다", () => {
    const groups = prCheckGroupsOf(pr({ checks: running }));
    expect(groups?.unsettled.map((check) => check.name)).toEqual(["lint", "e2e", "docs"]);
    expect(groups?.passed.map((check) => check.name)).toEqual(["build"]);
    expect(groups).toMatchObject({ total: 7, hidden: 3 });
  });

  it.each(["merged", "closed"] as const)(
    "%s PR 에 남은 도는 중 검사는 다시 읽지 않으므로 결과를 모르는 것으로 둔다",
    (state) => {
      const groups = prCheckGroupsOf(pr({ state, checks: running }));
      expect(groups?.unsettled.map((check) => [check.name, check.state])).toEqual([
        ["lint", "fail"],
        ["e2e", "unknown"],
        ["docs", "unknown"],
      ]);
    },
  );

  it("검사 목록이 없는 이전 기록은 실패 이름만 링크 없이 준다", () => {
    expect(prCheckGroupsOf(pr({ signals: failed }))).toEqual({
      unsettled: [
        { name: "lint", state: "fail", url: null },
        { name: "e2e", state: "fail", url: null },
      ],
      passed: [],
      total: 4,
      hidden: 0,
    });
    expect(prCheckGroupsOf(pr({ signals: null }))).toBeNull();
  });
});

describe("PR 제목의 티켓 키 접두어(MIN-231)", () => {
  const key = toTicketKey("ACME-12");

  it.each([
    ["[ACME-12] fix: 로그인", "fix: 로그인"],
    ["[acme-12]fix", "fix"],
    ["[ACME-123] 다른 티켓", "[ACME-123] 다른 티켓"],
    ["fix [ACME-12]", "fix [ACME-12]"],
    ["[ACME-12]", "[ACME-12]"],
  ])("%s → %s", (title, shown) => {
    expect(prTitleWithoutKey(title, key)).toBe(shown);
  });
});
