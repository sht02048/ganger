import { toRunId, toTicketKey } from "@ganger/core";
import { describe, expect, it } from "vitest";
import homeJson from "../../messages/ko/home.json" with { type: "json" };
import type { HomePullRequest, HomeRun } from "@ganger/app/home/model";
import type { MergeView, PrSignalsView } from "@ganger/app/pr-signals-view";
import { renderWithMessages } from "../testing/render";
import { homeMessages } from "./messages";
import { PrTabContent } from "./sheet-pr-tab";
import { initialSheetTab, prTabDot, questionTabDot, sheetTabs, showsPrTab } from "./sheet-tabs";

const unusedMerge = () => Promise.reject(new Error("unused"));

const base = {
  id: toRunId("run-1"),
  ticketId: "ticket-ACME-1",
  ticketKey: toTicketKey("ACME-1"),
  ticketTitle: "결제 재시도",
  trackerProject: "Web",
  workspace: { id: "ws-commerce", name: "Commerce" },
  runner: { name: "runner-1", online: true },
  agent: "claude",
  repo: "acme-web",
  waitMs: 0,
  executionMs: 60_000,
  pullRequest: null,
  cancelling: false,
  control: null,
};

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

function pr(over: Partial<HomePullRequest> = {}): HomePullRequest {
  return {
    displayId: "#42",
    url: "https://code.example.com/acme/web/pull/42",
    signals: clean,
    ci: "success",
    state: "open",
    settledAt: null,
    settledAgoMs: null,
    branch: "acme-1-retry",
    title: null,
    baseBranch: null,
    commitSummary: null,
    merge: null,
    ...over,
  };
}

const mergeable: MergeView = {
  methods: ["squash"],
  defaultMethod: "squash",
  blocked: null,
  noPermission: false,
  headCommit: "head-sha",
};

const failing = pr({
  ci: "failure",
  signals: { ...clean, ciFailed: true, failedCount: 2, failedChecks: ["lint", "e2e (2)"] },
});

function ended(pullRequest: HomePullRequest | null, prState: "none" | "open" = "open"): HomeRun {
  return {
    ...base,
    pullRequest,
    state: "ended",
    agentResult: "reported-success",
    prState: pullRequest === null ? prState : "open",
    prReadError: null,
    summary: "succeeded",
    endedAt: "2026-11-23T00:00:00.000Z",
    endedAgoMs: 60_000,
  };
}

const running: HomeRun = { ...base, state: "running" };
const queued: HomeRun = { ...base, state: "queued", queuedReason: { kind: "behind" } };
const humanCheck: HomeRun = {
  ...base,
  pullRequest: failing,
  state: "waiting-for-input",
  input: { kind: "human-check", questionId: "q-1", body: "확인해 주세요", answered: false },
  waitingMs: 60_000,
};
const paused: HomeRun = {
  ...base,
  pullRequest: failing,
  state: "paused",
  pausedMs: 60_000,
  pauseSource: "operator",
};

describe("탭 목록(GAN-17)", () => {
  it("Queued 런은 「런」 하나, 그 밖에는 「런」·「질문」·「PR」 순서다", () => {
    expect(sheetTabs(queued)).toEqual(["run"]);
    expect(sheetTabs(running)).toEqual(["run", "question", "pr"]);
    expect(sheetTabs(humanCheck)).toEqual(["run", "question", "pr"]);
    expect(sheetTabs(ended(null))).toEqual(["run", "question", "pr"]);
  });

  it("답을 기다리는 질문·Permission 은 answer 점, Human Check 는 check 점, 보내면 점이 없다", () => {
    const waiting = (
      input: Extract<HomeRun, { state: "waiting-for-input" }>["input"],
    ): HomeRun => ({
      ...base,
      state: "waiting-for-input",
      input,
      waitingMs: 0,
    });
    const question = { kind: "question" as const, questionId: "q-1", body: "?", choices: [] };
    const permission = { kind: "permission" as const, promptId: "p-1", detail: "rm" };
    expect(questionTabDot(waiting({ ...question, answered: false }))).toBe("answer");
    expect(questionTabDot(waiting({ ...permission, denied: false }))).toBe("answer");
    expect(questionTabDot(humanCheck)).toBe("check");
    expect(questionTabDot(waiting({ ...question, answered: true }))).toBeNull();
    expect(questionTabDot(waiting({ ...permission, denied: true }))).toBeNull();
    expect(questionTabDot(waiting(null))).toBeNull();
    expect(questionTabDot(running)).toBeNull();
  });
});

describe("처음 열리는 탭(티켓 0199, GAN-17)", () => {
  it("answer 모드면 「질문」, summary 모드면 「런」이다", () => {
    expect(initialSheetTab(humanCheck, "answer")).toBe("question");
    expect(initialSheetTab(humanCheck, "summary")).toBe("run");
    expect(initialSheetTab(paused, "summary")).toBe("run");
    expect(initialSheetTab(ended(failing), "answer")).toBe("question");
  });

  it("끝난 런의 PR 에 CI 실패나 충돌이 있으면 「PR」이다", () => {
    expect(initialSheetTab(ended(failing), "summary")).toBe("pr");
    expect(initialSheetTab(ended(pr({ signals: { ...clean, conflict: true } })), "summary")).toBe(
      "pr",
    );
  });

  it("그 밖에는 「런」이다", () => {
    expect(initialSheetTab(ended(pr()), "summary")).toBe("run");
    expect(initialSheetTab(ended(pr({ signals: { ...clean, behindBy: 3 } })), "summary")).toBe(
      "run",
    );
    expect(initialSheetTab(ended(null), "summary")).toBe("run");
    expect(initialSheetTab({ ...running, pullRequest: failing }, "summary")).toBe("run");
    expect(initialSheetTab(ended(pr({ ...failing, state: "merged" })), "summary")).toBe("run");
  });
});

describe("「PR」 탭 보이기와 점(티켓 0199)", () => {
  it("Queued 런은 「PR」 탭을 숨긴다", () => {
    expect(showsPrTab(queued)).toBe(false);
    expect(showsPrTab(running)).toBe(true);
    expect(showsPrTab(ended(null))).toBe(true);
  });

  it("CI 실패·충돌은 problem, 문제 없으면 clear, 도는 중·뒤처짐은 waiting, 머지는 merged, 닫힘은 closed 점이다", () => {
    expect(prTabDot(failing)).toEqual({ state: "problem", reason: "problem" });
    expect(prTabDot(pr({ signals: { ...clean, conflict: true, behindBy: 2 } }))).toEqual({
      state: "problem",
      reason: "problem",
    });
    expect(prTabDot(pr())).toEqual({ state: "clear", reason: "ok" });
    expect(prTabDot(pr({ ci: "pending" }))).toEqual({ state: "waiting", reason: "pending" });
    expect(prTabDot(pr({ signals: { ...clean, behindBy: 3 } }))).toEqual({
      state: "waiting",
      reason: "behind",
    });
    expect(prTabDot(pr({ state: "merged", signals: null }))).toEqual({
      state: "merged",
      reason: "merged",
    });
    expect(prTabDot(pr({ state: "closed", signals: null }))).toEqual({
      state: "closed",
      reason: "closed",
    });
  });

  it("다시 읽지 않아 신호가 없는 PR 은 저장된 CI 실패로 빨간 점을 달거나 「PR」 탭으로 열지 않는다", () => {
    const hidden = pr({ ci: "failure", signals: null });
    expect(prTabDot(hidden)).toBeNull();
    expect(initialSheetTab(ended(hidden), "summary")).toBe("run");
    expect(prTab(ended(hidden))).not.toContain('data-pr-status="problem"');
  });

  it("신호를 읽지 못해 판단할 수 없으면 점을 두지 않는다", () => {
    expect(prTabDot(pr({ signals: null }))).toBeNull();
    expect(prTabDot(pr({ ci: "unknown", signals: { ...clean, conflict: null } }))).toBeNull();
  });
});

function prTab(run: HomeRun): string {
  return renderWithMessages(
    <PrTabContent run={run} onMerge={unusedMerge} onLoadCommits={unusedMerge} />,
    homeMessages,
  );
}

const p = homeJson.sheet.pr;

describe("「PR」 탭 카드(MIN-231)", () => {
  const count = (text: string, n: number) => text.replace("{count}", String(n));

  it("통과한 PR 은 충돌 없음과 CI 통과 수를 보이고 PR 링크와 브랜치를 둔다", () => {
    const html = prTab(ended(pr({ merge: mergeable })));
    expect(html).toContain(p.status.ready);
    expect(html).toContain(`${count(p.status.ciPassedCount, 4)} · ${p.status.noConflict}`);
    expect(html).toContain('href="https://code.example.com/acme/web/pull/42"');
    expect(html).toContain('target="_blank"');
    expect(html).toContain("acme-1-retry");
  });

  it("CI 가 실패하면 둘째 줄에 실패한 검사 이름을 보인다", () => {
    const html = prTab(ended(failing));
    expect(html).toContain(count(p.status.ciFailedCount, 2));
    expect(html).toContain(
      new Intl.ListFormat("ko", { type: "conjunction" }).format(["lint", "e2e (2)"]),
    );
  });

  it("base 가 뒤처졌어도 막지 않으면 상태 줄이 아니라 회색 메타로만 보인다", () => {
    const html = prTab({
      ...running,
      pullRequest: pr({ merge: mergeable, signals: { ...clean, behindBy: 3 } }),
    });
    expect(html).toContain(p.status.ready);
    expect(html).toContain(count(p.behind, 3));
    expect(html).not.toContain(p.status.behind);
  });

  it("충돌은 base 이름과 함께, CI 도 실패했으면 그 수를 덧붙인다", () => {
    const signals = { ...clean, conflict: true, ciFailed: true, failedCount: 3 };
    const html = prTab({ ...running, pullRequest: pr({ baseBranch: "main", signals }) });
    expect(html).toContain(p.status.conflict);
    expect(html).toContain(
      `${p.status.conflictDetail.replace("{base}", "main")} · ${count(p.status.conflictCiFailedCount, 3)}`,
    );
    expect(html).not.toContain(p.noConflict);
  });

  it("제목에서 티켓 키 접두어를 뗀다", () => {
    const html = prTab(ended(pr({ title: "[ACME-1] 결제 재시도" })));
    expect(html).toContain("결제 재시도");
    expect(html).not.toContain("[ACME-1]");
  });

  it("머지된 PR 은 머지했어요와 시각만, 닫힌 PR 은 닫혔어요만 보이고 하위 탭은 남는다", () => {
    const merged = prTab(
      ended(
        pr({
          state: "merged",
          signals: null,
          settledAt: "2026-11-23T00:00:00.000Z",
          settledAgoMs: 3 * 60 * 60 * 1000,
        }),
      ),
    );
    expect(merged).toContain(p.status.merged);
    expect(merged).toContain("3시간 전");
    expect(merged).not.toContain(p.noConflict);
    expect(merged).toContain(p.tabs.checks);
    expect(prTab(ended(pr({ state: "closed", signals: null })))).toContain(p.status.closed);
  });

  it("PR 이 없으면 진행 중에는 아직 없다고, 끝난 런에는 만들지 않고 끝났다고 알린다", () => {
    const live = prTab(running);
    expect(live).toContain(p.none);
    expect(live).toContain(p.noneYet);
    const done = prTab(ended(null, "none"));
    expect(done).toContain(p.noneEnded);
    expect(done).not.toContain(p.none);
  });
});
