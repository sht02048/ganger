import { toRunId, toRunnerId, toTicketKey } from "@ganger/core";
import type { RunId } from "@ganger/core";
import { toWorkspaceId } from "@ganger/db";
import type { StoredNotificationEvent } from "@ganger/db";
import { describe, expect, it } from "vitest";
import type { HomePage, HomeRun, InputWait } from "../home/model.js";
import type { NotificationContent } from "../notifications/content.js";
import { toV1NotificationOverview } from "./notification-overview.js";
import type { NotificationOverviewInput } from "./notification-overview.js";

const now = new Date(Date.UTC(2026, 11, 5, 6, 0));
const MINUTE = 60_000;

const base = {
  ticketId: "ticket",
  ticketTitle: "결제 재시도 간격 조정",
  trackerProject: "Web",
  workspace: { id: "ws-1", name: "Payments" },
  runner: { name: "acme-runner", online: true },
  agent: "claude",
  repo: "acme-web",
  waitMs: 0,
  executionMs: null,
  pullRequest: null,
  cancelling: false,
  control: null,
};

function common(id: string) {
  return { ...base, id: toRunId(id), ticketKey: toTicketKey(id.toUpperCase()) };
}

function waiting(id: string, input: InputWait | null, waitingMinutes: number): HomeRun {
  return {
    ...common(id),
    state: "waiting-for-input",
    input,
    waitingMs: waitingMinutes * MINUTE,
  };
}

function disconnected(id: string, minutesAgo: number): HomeRun {
  return { ...common(id), state: "disconnected", unreachableMs: minutesAgo * MINUTE };
}

function failed(id: string, minutesAgo: number): HomeRun {
  return {
    ...common(id),
    state: "ended",
    summary: "failed",
    agentResult: "reported-failure",
    prState: "none",
    prReadError: null,
    endedAt: new Date(now.getTime() - minutesAgo * MINUTE).toISOString(),
    endedAgoMs: minutesAgo * MINUTE,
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

function runEvent(
  id: number,
  runId: string,
  resolvedMinutesAgo: number | null,
): StoredNotificationEvent {
  return {
    id,
    seq: id,
    kind: "question",
    cause: `question:${runId}:q`,
    target: {
      kind: "run",
      runId: toRunId(runId),
      workspaceId: toWorkspaceId("ws-1"),
      ticketKey: toTicketKey(runId.toUpperCase()),
    },
    subject: runId.toUpperCase(),
    detail: null,
    createdAt: new Date(now.getTime() - 90 * MINUTE),
    resolvedAt:
      resolvedMinutesAgo === null ? null : new Date(now.getTime() - resolvedMinutesAgo * MINUTE),
  };
}

function runnerEvent(id: number, runner: string, minutesAgo: number): StoredNotificationEvent {
  return {
    id,
    seq: id,
    kind: "runner-offline",
    cause: `runner-offline:${runner}`,
    target: { kind: "runner", runnerId: toRunnerId(runner) },
    subject: runner,
    detail: null,
    createdAt: new Date(now.getTime() - minutesAgo * MINUTE),
    resolvedAt: null,
  };
}

function overview(input: Partial<NotificationOverviewInput>) {
  return toV1NotificationOverview({
    page: page([]),
    reportOf: () => null,
    openEvents: [],
    contents: new Map<string, NotificationContent>(),
    resolvedEvents: [],
    ticketTitleOf: () => null,
    ...input,
  });
}

const question: InputWait = {
  kind: "question",
  questionId: "q-1",
  body: "같은 이벤트 ID가 두 번 오면 무시할까요?",
  choices: ["무시", "다시 처리"],
  answered: false,
};

describe("v1 알림 모아보기", () => {
  it("처리할 일은 Dashboard 처리할 일 런을 모두 세고 최신순으로 종류와 한 줄을 싣는다", () => {
    const runs = [
      failed("acme-119", 120),
      disconnected("acme-127", 18),
      waiting("acme-138", question, 12),
      waiting("acme-142", { kind: "human-check", questionId: "hc", body: "", answered: false }, 6),
      waiting(
        "acme-131",
        { kind: "permission", promptId: "p", detail: "pnpm db:migrate", denied: false },
        3,
      ),
    ];
    const reports: Record<string, string> = { "acme-119": "# 큐를 나누지 못했어요\n자세히" };
    const result = overview({
      page: page(runs),
      reportOf: (runId: RunId) => reports[runId] ?? null,
    });

    expect(result.todoCount).toBe(5);
    expect(result.todo.map(({ kind, line, run }) => [run.ticketKey, kind, line])).toEqual([
      ["ACME-131", "permission", "pnpm db:migrate"],
      ["ACME-142", "human-check", "에이전트가 확인을 기다려요"],
      ["ACME-138", "question", "같은 이벤트 ID가 두 번 오면 무시할까요?"],
      ["ACME-127", "disconnected", "acme-runner 러너에 닿지 않아요. 다시 닿으면 이어 가요."],
      ["ACME-119", "failed", "에이전트가 실패를 보고했어요 · 큐를 나누지 못했어요"],
    ]);
    expect(result.todo[0]?.run).toMatchObject({
      state: "waiting-for-input",
      todoTag: "permission",
    });
  });

  it("입력을 모르는 기다림은 기본 문장을 싣는다", () => {
    const result = overview({ page: page([waiting("acme-2", null, 2)]) });
    expect(result.todoCount).toBe(1);
    expect(result.todo.map(({ kind, line }) => [kind, line])).toEqual([
      ["waiting-for-input", "에이전트가 입력을 기다려요"],
    ]);
  });

  it("답했거나 거절해 전달만 남은 런은 처리할 일 수와 목록에서 뺀다(GAN-68)", () => {
    const result = overview({
      page: page([
        waiting("acme-1", { ...question, answered: true }, 1),
        waiting("acme-2", { kind: "human-check", questionId: "hc", body: "", answered: true }, 2),
        waiting("acme-3", { kind: "permission", promptId: "p", detail: "rm", denied: true }, 3),
        waiting("acme-4", question, 4),
      ]),
    });
    expect(result.todoCount).toBe(1);
    expect(result.todo.map(({ run }) => run.ticketKey)).toEqual(["ACME-4"]);
  });

  it("러너에는 열린 러너 알림 사건만 최신순으로 내용과 함께 싣는다", () => {
    const content = { ticketTitle: null, body: "Offline이에요. 러너를 확인해 주세요." };
    const result = overview({
      openEvents: [
        runEvent(1, "acme-1", null),
        runnerEvent(2, "studio", 30),
        runnerEvent(3, "mini", 5),
      ],
      contents: new Map([
        ["runner-offline:studio", content],
        ["runner-offline:mini", content],
      ]),
    });
    expect(result.runners.map((event) => [event.subject, event.body])).toEqual([
      ["mini", content.body],
      ["studio", content.body],
    ]);
  });

  it("지난 알림은 해결된 사건에서 본문 없이 티켓 제목과 두 시각을 싣는다", () => {
    const result = overview({
      resolvedEvents: [runEvent(4, "acme-120", 60), runEvent(5, "acme-9", null)],
      ticketTitleOf: (runId) => (runId === "acme-120" ? "정산 리포트 시간대 수정" : null),
    });
    expect(result.history).toEqual([
      {
        id: 4,
        kind: "question",
        target: { kind: "run", runId: "acme-120", workspaceId: "ws-1", ticketKey: "ACME-120" },
        subject: "ACME-120",
        title: "정산 리포트 시간대 수정",
        createdAt: new Date(now.getTime() - 90 * MINUTE).toISOString(),
        resolvedAt: new Date(now.getTime() - 60 * MINUTE).toISOString(),
      },
    ]);
    expect(Object.keys(result.history[0] ?? {})).not.toContain("body");
  });
});
