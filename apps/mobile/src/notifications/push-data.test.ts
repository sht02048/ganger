import type { AppNotificationRecord } from "@ganger/api";
import { describe, expect, it } from "vitest";

import type { DashboardRun } from "../dashboard/model";
import { openedTabFor } from "../runs/sheet-tab";
import {
  RETIRED_ACTION_CATEGORIES,
  destinationOf,
  notificationsToDismiss,
  parseBackgroundPush,
  pushOpenOf,
  toGroups,
  toPreferences,
} from "./push-data";

const record = (target: AppNotificationRecord["target"]): AppNotificationRecord => ({
  id: 7,
  seq: 7,
  kind: "question",
  target,
  subject: "제목",
  detail: null,
  createdAt: "2026-11-23T00:00:00.000Z",
  resolvedAt: null,
});

const base = {
  id: "run-1",
  ticketId: "ticket-1",
  ticketKey: "ACME-1",
  ticketTitle: "결제 재시도",
  trackerProject: "ACME",
  workspace: { id: "ws", name: "Payments" },
  runner: { name: "acme-runner", online: true },
  agent: "claude",
  waitMs: 0,
  executionMs: null,
  pullRequest: null,
  cancelling: false,
  control: null,
};

function waiting(input: Extract<DashboardRun, { state: "waiting-for-input" }>["input"]) {
  const todoTag = input?.kind === "question" ? "question" : (input?.kind ?? null);
  return {
    ...base,
    state: "waiting-for-input",
    waitingMs: null,
    todoTag: todoTag === "unknown" ? "waiting-for-input" : todoTag,
    input,
  } satisfies DashboardRun;
}

type PrProblem = NonNullable<DashboardRun["pullRequest"]>["problems"][number];

function ended(problems: PrProblem[]): DashboardRun {
  return {
    ...base,
    state: "ended",
    todoTag: "failed",
    summary: "failed",
    agentResult: "reported-failure",
    prState: "open",
    prReadError: null,
    endedAt: "2026-11-23T00:00:00.000Z",
    endedAgoMs: 60_000,
    pullRequest: {
      displayId: "#7",
      url: "https://example.com/pull/7",
      problems,
    },
  };
}

describe("알림 눌러서 열기(M16, M22)", () => {
  it("본문을 누르면 그 런을 열고, 옛 「답하기」 버튼 id도 본문과 같게 다룬다", () => {
    const body = pushOpenOf({ device: "d", eventId: 7 });
    expect(body).toEqual({ kind: "event", device: "d", eventId: 7 });
    expect(
      destinationOf(record({ kind: "run", runId: "run-1", workspaceId: "w", ticketKey: "ACME-1" })),
    ).toEqual({ screen: "dashboard", todoOnly: false, run: { id: "run-1" } });
  });

  it("질문·Human Check·Permission 을 기다리는 런은 「질문」 탭으로 연다", () => {
    expect(
      openedTabFor(
        waiting({
          kind: "question",
          questionId: "q",
          body: "?",
          summary: "?",
          choices: [],
          answered: false,
        }),
      ),
    ).toBe("question");
    expect(
      openedTabFor(
        waiting({ kind: "human-check", questionId: "q", body: "확인", answered: false }),
      ),
    ).toBe("question");
    expect(
      openedTabFor(
        waiting({ kind: "permission", promptId: "p", detail: "pnpm test", denied: false }),
      ),
    ).toBe("question");
  });

  it("그사이 답했거나 끝난 런은 「런」, PR 문제로 끝난 런은 「PR」 탭으로 연다", () => {
    expect(
      openedTabFor(waiting({ kind: "human-check", questionId: "q", body: "확인", answered: true })),
    ).toBe("run");
    expect(
      openedTabFor(waiting({ kind: "permission", promptId: "p", detail: "x", denied: true })),
    ).toBe("run");
    expect(openedTabFor(ended([]))).toBe("run");
    expect(openedTabFor(ended([{ kind: "behind", commits: 3 }]))).toBe("run");
    expect(openedTabFor(ended([{ kind: "ci-failed" }]))).toBe("pr");
    expect(openedTabFor(ended([{ kind: "conflict" }]))).toBe("pr");
    const merged = ended([{ kind: "ci-failed" }]);
    if (merged.state !== "ended") throw new Error("끝난 런이 아니다");
    expect(openedTabFor({ ...merged, prState: "merged" })).toBe("run");
    const disconnected = {
      ...base,
      state: "disconnected",
      todoTag: "disconnected",
      unreachableMs: null,
    } satisfies DashboardRun;
    expect(openedTabFor(disconnected)).toBe("run");
  });

  it("알림 카테고리에 「답하기」·「확인하기」 액션을 두지 않고 옛 카테고리를 지운다", () => {
    expect(RETIRED_ACTION_CATEGORIES).toEqual(["question", "human-check"]);
  });

  it("묶음은 처리할 일로, 러너 사건은 Runners 로, 못 읽은 사건은 Dashboard 로 간다", () => {
    expect(pushOpenOf({ device: "d", bundleId: "bundle-1" })).toEqual({
      kind: "todo",
      device: "d",
    });
    expect(destinationOf(record({ kind: "runner", runnerId: "r" }))).toEqual({
      screen: "runners",
    });
    expect(destinationOf(null)).toEqual({ screen: "dashboard", todoOnly: false, run: null });
  });

  it("모르는 모양과 지우기 푸시는 열지 않는다", () => {
    expect(pushOpenOf({ device: "d", eventId: "7" })).toBeNull();
    expect(pushOpenOf({ device: "d", clear: ["event-1"] })).toBeNull();
  });
});

describe("조용한 푸시로 지우기(M33)", () => {
  it("백그라운드 페이로드의 dataString 을 읽는다", () => {
    expect(
      parseBackgroundPush({
        data: { dataString: JSON.stringify({ device: "d", clear: ["event-1"] }) },
      }),
    ).toEqual({ device: "d", clear: ["event-1"] });
    expect(parseBackgroundPush({ data: { dataString: "{" } })).toBeNull();
    expect(parseBackgroundPush(null)).toBeNull();
  });

  it("이 기기의 지울 사건과 묶음만 고르고 다른 서버의 같은 번호는 남긴다", () => {
    expect(
      notificationsToDismiss(
        [
          { identifier: "a", data: { device: "d", eventId: 1 } },
          { identifier: "b", data: { device: "d", eventId: 2 } },
          { identifier: "c", data: { device: "d", bundleId: "bundle-3" } },
          { identifier: "d", data: { other: true } },
          { identifier: "e", data: { device: "other-server", eventId: 1 } },
        ],
        { device: "d", clear: ["event-1", "bundle-3"] },
      ),
    ).toEqual(["a", "c"]);
  });
});

describe("종류별 켜기 이름", () => {
  it("앱의 humanCheck 와 서버의 humanCheckRequest 를 오간다", () => {
    const groups = {
      question: true,
      permission: false,
      humanCheckRequest: false,
      failedDisconnected: true,
      runnerIssue: true,
    };
    const preferences = toPreferences(true, groups);
    expect(preferences.kinds.humanCheck).toBe(false);
    expect(toGroups(preferences)).toEqual(groups);
  });
});
