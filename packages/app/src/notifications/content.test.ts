import { toRunId, toRunnerId, toRunnerKind, toTicketKey } from "@ganger/core";
import type { AgentResult, RunId } from "@ganger/core";
import type { StoredRunner } from "@ganger/db";
import { describe, expect, it } from "vitest";
import type { HomePage, HomePullRequest, HomeRun, InputWait } from "../home/model.js";
import { notificationCauses } from "./causes.js";
import {
  NOTIFICATION_BODY_MAX,
  clampNotificationBody,
  formatNotificationClock,
} from "./content.js";

const now = new Date(Date.UTC(2026, 10, 30, 6, 0));
const timeZone = "Asia/Seoul";
const minutes = (value: number) => new Date(now.getTime() + value * 60_000);

const base = {
  id: toRunId("run-1"),
  ticketId: "ticket",
  ticketKey: toTicketKey("DEE-94"),
  ticketTitle: "결제 재시도 고치기",
  trackerProject: "Web",
  workspace: { id: "ws-1", name: "Acme" },
  runner: { name: "mac-mini", online: true },
  agent: "claude",
  repo: "acme-web",
  waitMs: 0,
  executionMs: null,
  pullRequest: null,
  cancelling: false,
  control: null,
};

const pullRequest: HomePullRequest = {
  displayId: "#57",
  url: "https://github.com/acme/web/pull/57",
  signals: null,
  ci: "unknown",
  state: "open",
  settledAt: null,
  settledAgoMs: null,
  branch: null,
  title: null,
  baseBranch: null,
  commitSummary: null,
  merge: null,
};

function waiting(input: InputWait, overrides: Partial<HomeRun> = {}): HomeRun {
  return { ...base, ...overrides, state: "waiting-for-input", input, waitingMs: 0 };
}

function failed(agentResult: AgentResult): HomeRun {
  return {
    ...base,
    state: "ended",
    agentResult,
    prState: "none",
    prReadError: null,
    summary: "failed",
    endedAt: now.toISOString(),
    endedAgoMs: 0,
  };
}

function page(runs: HomeRun[]): HomePage {
  return {
    workspace: { kind: "all" },
    attention: runs.map((run) => ({ kind: "run", run })),
    running: [],
    queued: [],
    runners: { list: [] },
    doneToday: { recent: [], total: 0 },
    endedRecently: [],
  };
}

function contentsOf(
  runs: HomeRun[],
  runners: StoredRunner[] = [],
  reports: Record<string, string> = {},
) {
  return notificationCauses(page(runs), runners, now, {
    timeZone,
    reportOf: (runId: RunId) => reports[runId] ?? null,
  }).map((cause) => cause.content);
}

function runner(overrides: Partial<StoredRunner>): StoredRunner {
  return {
    id: toRunnerId("runner-1"),
    kind: toRunnerKind("fake"),
    name: "mac-mini",
    config: {},
    capacity: 1,
    online: true,
    assignmentBlocked: false,
    prerequisites: null,
    mailbox: null,
    checkedAt: minutes(-1),
    checkError: null,
    offlineSince: null,
    providerUsage: null,
    load: null,
    ghAccounts: null,
    teamRunner: null,
    projects: [],
    ...overrides,
  };
}

describe("런 알림 내용", () => {
  it("Question은 질문 문장 다음 줄에 번호 붙인 선택지를 싣고 티켓 제목을 부제로 둔다", () => {
    const question: InputWait = {
      kind: "question",
      questionId: "q-1",
      body: "  어느 브랜치에 올릴까요?  ",
      choices: ["main", " develop ", ""],
      answered: false,
    };
    expect(contentsOf([waiting(question)])).toEqual([
      { ticketTitle: "결제 재시도 고치기", body: "어느 브랜치에 올릴까요?\n1) main 2) develop" },
    ]);
  });

  it("선택지가 없는 Question은 질문 문장만 싣는다", () => {
    const question: InputWait = {
      kind: "question",
      questionId: "q-1",
      body: "테스트 계정이 필요해요",
      choices: [],
      answered: false,
    };
    expect(contentsOf([waiting(question)])[0]?.body).toBe("테스트 계정이 필요해요");
  });

  it("티켓 제목이 없거나 비었으면 부제를 두지 않는다", () => {
    const question: InputWait = {
      kind: "question",
      questionId: "q-1",
      body: "계속할까요?",
      choices: [],
      answered: false,
    };
    expect(
      contentsOf([
        waiting(question, { ticketTitle: null }),
        waiting(question, { id: toRunId("run-2"), ticketTitle: "  " }),
      ]).map((content) => content.ticketTitle),
    ).toEqual([null, null]);
  });

  it("Permission은 허용을 기다리는 명령 설명을, 비었으면 기본 문장을 싣는다", () => {
    expect(
      contentsOf([
        waiting({
          kind: "permission",
          promptId: "p-1",
          detail: "Bash: rm -rf dist",
          denied: false,
        }),
        waiting(
          { kind: "permission", promptId: "p-2", detail: " ", denied: false },
          { id: toRunId("run-2") },
        ),
      ]).map((content) => content.body),
    ).toEqual(["Bash: rm -rf dist", "에이전트가 허용을 기다려요"]);
  });

  it("Human Check는 PR 번호를 앞에 붙이고, PR이 없으면 확인할 내용만 싣는다", () => {
    const check: InputWait = {
      kind: "human-check",
      questionId: "h-1",
      body: "로그인 화면을 확인해 주세요",
      answered: false,
    };
    expect(
      contentsOf([
        waiting(check, { pullRequest }),
        waiting(check, { id: toRunId("run-2") }),
        waiting({ ...check, body: "" }, { id: toRunId("run-3"), pullRequest }),
      ]).map((content) => content.body),
    ).toEqual([
      "PR #57 · 로그인 화면을 확인해 주세요",
      "로그인 화면을 확인해 주세요",
      "PR #57 · 에이전트가 확인을 기다려요",
    ]);
  });

  it("Failed는 멈춘 이유를 싣고, 실패 보고가 있으면 보고 첫 줄을 이어 붙인다", () => {
    expect(contentsOf([failed("timed-out")])[0]?.body).toBe("최대 실행 시간을 넘겼어요");
    expect(
      contentsOf([failed("reported-failure")], [], {
        "run-1": "\n## 빌드가 깨졌어요\n자세한 내용",
      })[0]?.body,
    ).toBe("에이전트가 실패를 보고했어요 · 빌드가 깨졌어요");
    expect(contentsOf([failed("reported-failure")])[0]?.body).toBe("에이전트가 실패를 보고했어요");
  });

  it("Failed 이유는 Stats 실패 이유와 같은 말을 쓴다", () => {
    expect(
      (["ended-without-report", "stopped-waiting-for-input", "could-not-start"] as const).map(
        (result) => contentsOf([failed(result)])[0]?.body,
      ),
    ).toEqual(["에이전트가 중간에 멈췄어요", "입력을 기다리다 멈췄어요", "런을 시작하지 못했어요"]);
  });

  it("Failed 이유가 될 에이전트 결과가 아니면 기본 문장을 싣는다", () => {
    expect(contentsOf([failed("reported-success")])[0]?.body).toBe("런이 멈췄어요");
  });

  it("Disconnected는 러너 이름과 다시 닿으면 이어 간다는 말을 싣는다", () => {
    const disconnected = (runnerName: { name: string; online: boolean } | null): HomeRun => ({
      ...base,
      runner: runnerName,
      state: "disconnected",
      unreachableMs: 60_000,
    });
    expect(
      contentsOf([
        disconnected({ name: "mac-mini", online: false }),
        { ...disconnected(null), id: toRunId("run-2") },
      ]).map((content) => content.body),
    ).toEqual([
      "mac-mini 러너에 닿지 않아요. 다시 닿으면 이어 가요.",
      "러너에 닿지 않아요. 다시 닿으면 이어 가요.",
    ]);
  });

  it("긴 본문은 300자에서 말줄임표로 자른다", () => {
    const long = "가".repeat(NOTIFICATION_BODY_MAX + 50);
    const body = contentsOf([
      waiting({ kind: "permission", promptId: "p-1", detail: long, denied: false }),
    ])[0]?.body;
    expect(Array.from(body ?? "")).toHaveLength(NOTIFICATION_BODY_MAX);
    expect(body?.endsWith("…")).toBe(true);
  });
});

describe("본문 자르기", () => {
  it("300자까지는 그대로 두고 앞뒤 공백만 지운다", () => {
    const exact = "a".repeat(NOTIFICATION_BODY_MAX);
    expect(clampNotificationBody(` ${exact} `)).toBe(exact);
  });

  it("이모지를 반으로 자르지 않는다", () => {
    const body = clampNotificationBody("😀".repeat(NOTIFICATION_BODY_MAX + 1));
    expect(Array.from(body)).toEqual([...Array<string>(NOTIFICATION_BODY_MAX - 1).fill("😀"), "…"]);
  });
});

describe("러너 알림 내용", () => {
  it("Offline은 Offline이 된 시각을, GitHub 인증은 다시 인증하라는 말을, 사용량 한도는 풀리는 시각을 싣는다", () => {
    const contents = contentsOf(
      [],
      [
        runner({ id: toRunnerId("off"), online: false, offlineSince: minutes(-30) }),
        runner({ id: toRunnerId("off-unknown"), online: false }),
        runner({ id: toRunnerId("auth"), assignmentBlocked: true }),
        runner({
          id: toRunnerId("limit"),
          providerUsage: {
            readAt: minutes(-1),
            reading: {
              kind: "read",
              providers: [
                {
                  provider: "claude",
                  status: "ok",
                  windows: [{ kind: "session", usedPercent: 100, resetsAt: minutes(90) }],
                },
                {
                  provider: "codex",
                  status: "ok",
                  windows: [{ kind: "weekly", usedPercent: 100, resetsAt: minutes(60 * 24 * 2) }],
                },
              ],
            },
          },
        }),
      ],
    );
    expect(contents).toEqual([
      { ticketTitle: null, body: "14:30부터 Offline이에요. 러너를 확인해 주세요." },
      { ticketTitle: null, body: "Offline이에요. 러너를 확인해 주세요." },
      { ticketTitle: null, body: "GitHub 인증을 다시 해야 해요. 그동안 새 런을 맡기지 않아요." },
      { ticketTitle: null, body: "Claude 사용량 한도에 닿았어요. 16:30에 풀려요." },
      { ticketTitle: null, body: "Codex 사용량 한도에 닿았어요. 12월 2일 15:00에 풀려요." },
    ]);
  });

  it("시각은 운영자 시간대로 읽고, 오늘이 아니면 날짜를 붙인다", () => {
    expect(formatNotificationClock(minutes(5), now, "UTC")).toBe("06:05");
    expect(formatNotificationClock(minutes(5), now, timeZone)).toBe("15:05");
    expect(formatNotificationClock(minutes(-60 * 16), now, timeZone)).toBe("11월 29일 23:00");
  });
});
