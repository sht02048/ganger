import { describe, expect, it } from "vitest";

import {
  appDashboardRunSchema,
  appErrorSchema,
  appInputHistoryResponseSchema,
  appNotificationOverviewResponseSchema,
  appNotificationRecordSchema,
  appRunDetailSchema,
  appRunnerSchema,
} from "./app-schemas.js";
import { CONTRACT_VERSION } from "./contract.js";
import { dashboardRunSchema, runBaseSchema } from "./dashboard.js";
import { notificationOverviewResponseSchema } from "./notifications.js";
import { runnerSchema } from "./runners.js";
import { inputHistoryResponseSchema, runDetailSchema, v1RunInputHistoryPath } from "./runs.js";

const base = {
  id: "run-1",
  ticketId: "ticket-1",
  ticketKey: "ACME-1",
  ticketTitle: "제목",
  trackerProject: "ACME",
  workspace: { id: "ws", name: "Payments" },
  runner: null,
  agent: "claude",
  repo: "acme-web",
  waitMs: 0,
  executionMs: null,
  pullRequest: null,
  cancelling: false,
  control: null,
  todoTag: null,
};

const detail = {
  id: "run-1",
  ticketKey: "ACME-1",
  ticketTitle: "제목",
  workspace: { id: "ws", name: "Payments" },
  runner: null,
  agent: "claude",
  state: "running",
  nextStep: "none",
  cancelling: false,
  pausedSince: null,
  summary: { outcome: null, agentResult: null, report: null, startError: null },
  pullRequest: null,
  prReadError: null,
  prReadDiagnosis: null,
  input: null,
  nextActions: { retry: "not-offered", continue: "not-offered" },
};

const runner = {
  id: "r",
  name: "runner",
  cause: null,
  offlineMs: null,
  used: 0,
  capacity: 1,
  usage: null,
  limits: [],
  ghAccounts: null,
};

const mergedPr = {
  displayId: "#7",
  url: "https://example.com/acme/pay/pull/7",
  ci: "success",
  problems: [],
  state: "merged",
  stateSince: { at: "2026-11-25T00:00:00.000Z", agoMs: 60_000 },
  merge: null,
};

const openPr = {
  ...mergedPr,
  state: "open",
  stateSince: null,
  merge: {
    methods: ["squash", "merge"],
    defaultMethod: "squash",
    blocked: "conflict",
    noPermission: false,
    headCommit: "abc123",
  },
};

describe("앱의 응답 검사", () => {
  it("아는 값은 서버 스키마와 같게 읽는다", () => {
    const run = { ...base, state: "queued", queuedReason: { kind: "starting" } };
    expect(appDashboardRunSchema.parse(run)).toEqual(dashboardRunSchema.parse(run));
    expect(appRunDetailSchema.parse(detail)).toEqual(runDetailSchema.parse(detail));
  });

  it("레포가 있는 런과 레포가 없는 예전 서버의 런을 모두 읽는다(GAN-73)", () => {
    const run = { ...base, state: "running" };
    expect(appDashboardRunSchema.parse(run)).toMatchObject({ repo: "acme-web" });
    const { repo: _repo, ...olderServer } = run;
    expect(appDashboardRunSchema.parse(olderServer)).not.toHaveProperty("repo");
  });

  it("모르는 필드를 버린다", () => {
    const parsed = appDashboardRunSchema.parse({ ...base, state: "running", future: 1 });
    expect(parsed).not.toHaveProperty("future");
  });

  it("모르는 런 상태를 unknown으로 읽는다", () => {
    expect(appDashboardRunSchema.parse({ ...base, state: "archived" }).state).toBe("unknown");
  });

  it("아는 상태인데 필요한 필드가 없으면 unknown으로 숨기지 않고 실패한다", () => {
    expect(appDashboardRunSchema.safeParse({ ...base, state: "queued" }).success).toBe(false);
  });

  it("런 안의 모르는 종류와 enum을 unknown으로 읽는다", () => {
    const run = appDashboardRunSchema.parse({
      ...base,
      todoTag: "future-tag",
      state: "queued",
      queuedReason: { kind: "future-reason" },
      pullRequest: { displayId: "#1", url: "u", problems: [{ kind: "future-problem" }] },
    });
    expect(run.todoTag).toBe("unknown");
    expect(run.pullRequest?.problems).toEqual([{ kind: "unknown" }]);
    expect(run).toMatchObject({ queuedReason: { kind: "unknown" } });
  });

  it("모르는 제어 값은 unknown으로 읽고 잘못된 제어는 숨기지 않고 실패한다", () => {
    const run = appDashboardRunSchema.parse({
      ...base,
      state: "running",
      control: { control: "restart", status: "future" },
    });
    expect(run.control).toEqual({ control: "unknown", status: "unknown" });
    expect(
      appDashboardRunSchema.safeParse({ ...base, state: "running", control: { status: "pending" } })
        .success,
    ).toBe(false);
  });

  it("런 상세의 모르는 값을 unknown으로 읽는다", () => {
    const parsed = appRunDetailSchema.parse({
      ...detail,
      state: "archived",
      nextStep: "future-step",
      input: { kind: "future-input" },
      nextActions: { retry: "future-offer", continue: "future-offer" },
    });
    expect(parsed).toMatchObject({
      state: "unknown",
      nextStep: "unknown",
      input: { kind: "unknown" },
      nextActions: { retry: "unknown", continue: "unknown" },
    });
  });

  it("러너의 모르는 원인·사용량 종류를 unknown으로 읽는다", () => {
    const parsed = appRunnerSchema.parse({
      ...runner,
      cause: "future-cause",
      usage: { kind: "future-usage" },
      limits: [{ provider: "claude", window: "future-window", resetsInMs: null }],
    });
    expect(parsed).toMatchObject({
      cause: "unknown",
      usage: { kind: "unknown" },
      limits: [{ window: "unknown" }],
    });
  });

  it("PR 상태·읽기 실패·진단과 러너 gh 계정을 서버 스키마와 같게 읽는다", () => {
    const withPr = {
      ...detail,
      state: "ended",
      pullRequest: mergedPr,
      prReadError: "no-access",
      prReadDiagnosis: {
        kind: "different",
        runner: "acme-runner",
        runnerLogin: "acme-dev",
        server: { kind: "gh", logins: ["acme-bot"] },
      },
    };
    expect(appRunDetailSchema.parse(withPr)).toEqual(runDetailSchema.parse(withPr));
    const withGh = {
      ...runner,
      ghAccounts: {
        kind: "logged-in",
        readAt: "2026-11-25T00:00:00.000Z",
        agoMs: 0,
        accounts: [{ host: "github.com", login: "acme-dev", active: true, expired: true }],
      },
    };
    expect(appRunnerSchema.parse(withGh)).toEqual(runnerSchema.parse(withGh));
  });

  it("계약 1 서버의 응답은 새 필드 없이 읽고 비어 있다고 본다", () => {
    const { prReadError: _error, prReadDiagnosis: _diagnosis, ...contractOne } = detail;
    const { state: _state, stateSince: _since, merge: _merge, ...contractOnePr } = mergedPr;
    const parsed = appRunDetailSchema.parse({ ...contractOne, pullRequest: contractOnePr });
    expect(parsed).toMatchObject({
      prReadError: null,
      prReadDiagnosis: null,
      pullRequest: { state: null, stateSince: null, merge: null },
    });
    const { ghAccounts: _gh, ...contractOneRunner } = runner;
    expect(appRunnerSchema.parse(contractOneRunner).ghAccounts).toBeUndefined();
    expect(runDetailSchema.safeParse(contractOne).success).toBe(false);
  });

  it("PR 상태·진단·gh 계정의 모르는 값을 unknown으로 읽는다", () => {
    const parsed = appRunDetailSchema.parse({
      ...detail,
      pullRequest: { ...mergedPr, state: "future-state" },
      prReadError: "future-error",
      prReadDiagnosis: { kind: "future-diagnosis" },
    });
    expect(parsed).toMatchObject({
      pullRequest: { state: "unknown" },
      prReadError: "unknown",
      prReadDiagnosis: { kind: "unknown" },
    });
    const diagnosed = appRunDetailSchema.parse({
      ...detail,
      prReadDiagnosis: { kind: "runner-unknown", runner: "r", server: { kind: "future-reader" } },
    });
    expect(diagnosed.prReadDiagnosis).toEqual({
      kind: "runner-unknown",
      runner: "r",
      server: { kind: "unknown" },
    });
    expect(appRunnerSchema.parse({ ...runner, ghAccounts: { kind: "future" } }).ghAccounts).toEqual(
      {
        kind: "unknown",
      },
    );
  });

  it("끝난 런의 To do 에서 빠진 까닭을 서버 스키마와 같게 읽고, 계약 3 서버는 칸이 없다고 본다(0235)", () => {
    const ended = {
      ...base,
      state: "ended",
      summary: "failed",
      agentResult: "timed-out",
      prState: "open",
      prReadError: null,
      todoCleared: "pr-merged",
      endedAt: "2026-11-25T00:00:00.000Z",
      endedAgoMs: 60_000,
    };
    expect(appDashboardRunSchema.parse(ended)).toEqual(dashboardRunSchema.parse(ended));
    expect(appDashboardRunSchema.parse({ ...ended, todoCleared: "future" })).toMatchObject({
      todoCleared: "unknown",
    });
    const { todoCleared: _cleared, ...contractThree } = ended;
    expect(appDashboardRunSchema.parse(contractThree)).not.toHaveProperty("todoCleared");
    expect(dashboardRunSchema.safeParse(contractThree).success).toBe(false);
  });

  it("Status·Effect·Undo·checkItems가 없는 옛 Human Check 구조를 그대로 읽는다", () => {
    const structure = {
      headline: "확인해 주세요",
      rest: [],
      checks: ["화면"],
      risk: ["되돌리기 쉬워요"],
      refs: [{ text: "AGENTS.md", href: null }],
    };
    const input = {
      kind: "human-check",
      questionId: "q",
      body: "본문",
      answered: false,
      structure,
    };
    const old = { ...detail, state: "waiting-for-input", input };
    expect(appRunDetailSchema.parse(old).input).toEqual(input);
    expect(runDetailSchema.parse(old).input).toEqual(input);
  });

  it("Human Check 구조의 새 칸을 서버 스키마와 같게 읽는다", () => {
    const structure = {
      headline: "PR #12 설정 화면 확인",
      rest: [],
      checks: ["설정 화면 캡처 (PR 본문)"],
      risk: ["옛 기록을 옮겨요", "revert"],
      refs: [],
      status: ["판정 통과", "head 1a2b3c4"],
      effect: ["옛 기록을 옮겨요"],
      undo: ["revert"],
      checkItems: [{ text: "설정 화면 캡처", note: "PR 본문" }],
    };
    const input = {
      kind: "human-check",
      questionId: "q",
      body: "본문",
      answered: false,
      structure,
    };
    const withNew = { ...detail, state: "waiting-for-input", input };
    expect(appRunDetailSchema.parse(withNew)).toEqual(runDetailSchema.parse(withNew));
    expect(appRunDetailSchema.parse(withNew).input).toEqual(input);
  });

  it("열린 PR 의 머지 정보를 서버 스키마와 같게 읽는다", () => {
    const withMerge = { ...detail, pullRequest: openPr };
    expect(appRunDetailSchema.parse(withMerge)).toEqual(runDetailSchema.parse(withMerge));
  });

  it("계약 2 서버의 응답은 머지 정보 없이 읽고 머지 버튼이 없다고 본다", () => {
    const { merge: _merge, ...contractTwoPr } = openPr;
    const parsed = appRunDetailSchema.parse({ ...detail, pullRequest: contractTwoPr });
    expect(parsed.pullRequest?.merge).toBeNull();
    expect(runDetailSchema.safeParse({ ...detail, pullRequest: contractTwoPr }).success).toBe(
      false,
    );
  });

  it("모르는 머지 방식은 빼고, 레포 기본이 빠지면 남은 첫 방식을 고른다", () => {
    const parsed = appRunDetailSchema.parse({
      ...detail,
      pullRequest: {
        ...openPr,
        merge: {
          ...openPr.merge,
          methods: ["fast-forward", "merge"],
          defaultMethod: "fast-forward",
          blocked: "future-block",
        },
      },
    });
    expect(parsed.pullRequest?.merge).toEqual({
      methods: ["merge"],
      defaultMethod: "merge",
      blocked: "unknown",
      noPermission: false,
      headCommit: "abc123",
    });
  });

  it("아는 머지 방식이 하나도 없으면 머지 정보를 비운다", () => {
    const parsed = appRunDetailSchema.parse({
      ...detail,
      pullRequest: {
        ...openPr,
        merge: { ...openPr.merge, methods: ["fast-forward"], defaultMethod: "fast-forward" },
      },
    });
    expect(parsed.pullRequest?.merge).toBeNull();
  });

  it("거절에 실린 GitHub 이유 문장을 읽고, 없으면 비운다", () => {
    const meta = { serverVersion: "0.7.0", contractVersion: 3 };
    expect(
      appErrorSchema.parse({ meta, error: { reason: "blocked", message: "Review required" } })
        .error,
    ).toEqual({ reason: "blocked", message: "Review required" });
    expect(appErrorSchema.parse({ meta, error: { reason: "head-changed" } }).error).toEqual({
      reason: "head-changed",
      message: null,
    });
  });

  it("모르는 알림 대상과 거절 이유를 unknown으로 읽는다", () => {
    const record = appNotificationRecordSchema.parse({
      id: 1,
      seq: 1,
      kind: "future-kind",
      target: { kind: "future-target" },
      subject: "제목",
      detail: null,
      createdAt: "2026-11-23T00:00:00.000Z",
      resolvedAt: null,
    });
    expect(record.target.kind).toBe("unknown");
    expect(record.ticketTitle).toBeUndefined();
    expect(record.body).toBeUndefined();
    const refusal = appErrorSchema.parse({
      meta: { serverVersion: "0.5.0", contractVersion: 2 },
      error: { reason: "future-reason" },
    });
    expect(refusal.error.reason).toBe("unknown");
  });
});

describe("런 입력 기록(GAN-36)", () => {
  const handled = { handledAt: "2026-12-01T00:09:00.000Z", handledAgoMs: 60_000 };
  const items = [
    {
      kind: "question",
      id: "q-2",
      title: "라벨을 바꿀까요?",
      choices: ["바꾸기", "그대로"],
      picked: null,
      written: "runs-on 만 맞춰 주세요",
      note: null,
      ...handled,
    },
    {
      kind: "permission",
      id: "p-1",
      detail: "rm -rf .turbo",
      outcome: "denied",
      denyReason: "캐시는 지우지 말아 주세요",
      ...handled,
    },
    {
      kind: "human-check",
      id: "hc-1",
      title: "미리보기를 확인해 주세요",
      body: "미리보기를 확인해 주세요",
      decision: "changes-requested",
      answer: "고쳐 주세요",
      note: "로그인 버튼이 안 보여요",
      ...handled,
    },
    {
      kind: "permission",
      id: "p-2",
      detail: "gh run rerun 1",
      outcome: "allowed-on-runner",
      denyReason: null,
      ...handled,
    },
  ];
  const meta = { serverVersion: "0.10.0", contractVersion: CONTRACT_VERSION };

  it("세 종류 항목이 섞인 응답을 서버와 앱 스키마가 같은 값으로 읽는다", () => {
    const body = { meta, data: { items } };
    expect(inputHistoryResponseSchema.parse(body).data.items).toEqual(items);
    expect(appInputHistoryResponseSchema.parse(body).data.items).toEqual(items);
    expect(v1RunInputHistoryPath("run/1")).toBe("/api/v1/runs/run%2F1/input-history");
  });

  it("앱은 모르는 항목 종류·결정·결과를 unknown으로 읽는다", () => {
    const parsed = appInputHistoryResponseSchema.parse({
      meta,
      data: {
        items: [
          { kind: "future-kind" },
          { ...items[1], outcome: "allowed-by-rule" },
          { ...items[2], decision: "later" },
        ],
      },
    });
    expect(parsed.data.items).toEqual([
      { kind: "unknown" },
      expect.objectContaining({ kind: "permission", outcome: "unknown" }),
      expect.objectContaining({ kind: "human-check", decision: "unknown" }),
    ]);
  });
});

describe("알림 모아보기(GAN-51)", () => {
  const meta = { serverVersion: "0.10.0", contractVersion: CONTRACT_VERSION };
  const failedRun = {
    ...base,
    todoTag: "failed",
    state: "ended",
    summary: "failed",
    agentResult: "reported-failure",
    prState: "none",
    prReadError: null,
    todoCleared: null,
    endedAt: "2026-12-01T00:00:00.000Z",
    endedAgoMs: 60_000,
  };
  const runnerEvent = {
    id: 3,
    seq: 9,
    kind: "runner-offline",
    target: { kind: "runner", runnerId: "runner-b" },
    subject: "studio",
    detail: null,
    ticketTitle: null,
    body: "09:00부터 Offline이에요. 러너를 확인해 주세요.",
    createdAt: "2026-12-01T00:00:00.000Z",
    resolvedAt: null,
  };
  const resolved = {
    id: 2,
    kind: "question",
    target: { kind: "run", runId: "run-0", workspaceId: "ws", ticketKey: "ACME-0" },
    subject: "ACME-0",
    title: "정산 리포트 시간대 수정",
    createdAt: "2026-11-30T23:00:00.000Z",
    resolvedAt: "2026-12-01T00:00:00.000Z",
  };
  const data = {
    todoCount: 1,
    todo: [{ kind: "failed", line: "에이전트가 실패를 보고했어요", run: failedRun }],
    runners: [runnerEvent],
    history: [resolved],
  };

  it("처리할 일·러너·지난 알림 묶음을 서버와 앱 스키마가 같은 값으로 읽는다", () => {
    const body = { meta, data };
    expect(notificationOverviewResponseSchema.parse(body).data).toEqual(data);
    expect(appNotificationOverviewResponseSchema.parse(body).data).toEqual({
      supported: true,
      ...data,
    });
  });

  it("앱은 모르는 종류·대상·런 상태를 거부하지 않고 unknown으로 읽는다", () => {
    const parsed = appNotificationOverviewResponseSchema.parse({
      meta,
      data: {
        ...data,
        todo: [{ kind: "later", line: "", run: { ...base, state: "future" } }],
        history: [{ ...resolved, kind: "future-kind", target: { kind: "device" } }],
      },
    });
    expect(parsed.data).toMatchObject({
      supported: true,
      todo: [{ kind: "unknown", run: { state: "unknown" } }],
      history: [{ kind: "future-kind", target: { kind: "unknown" } }],
    });
  });

  it.each([
    ["필드가 없는 data", { meta: { ...meta, contractVersion: 8 }, data: {} }],
    ["data가 없는 응답", { meta: { ...meta, contractVersion: 8 } }],
  ])("예전 서버의 %s는 지원 안 함으로 읽는다", (_name, body) => {
    expect(appNotificationOverviewResponseSchema.parse(body).data).toEqual({ supported: false });
  });

  it.each([
    ["처리할 일 수가 있는데 목록이 깨진 응답", { meta, data: { ...data, todo: null } }],
    ["처리할 일 수만 빠진 응답", { meta, data: { ...data, todoCount: undefined } }],
    ["거절 응답", { meta, error: { reason: "invalid-token" } }],
  ])("%s는 지원 안 함으로 숨기지 않고 거부한다", (_name, body) => {
    expect(appNotificationOverviewResponseSchema.safeParse(body).success).toBe(false);
  });
});

describe("런 종류(MIN-262)", () => {
  const swarmRun = { ...base, state: "running", kind: "swarm" };

  it("v1 목록의 런은 종류를 담고, 종류가 없는 옛 응답도 읽는다", () => {
    expect(dashboardRunSchema.parse(swarmRun)).toMatchObject({ state: "running", kind: "swarm" });
    const { kind: _kind, ...withoutKind } = swarmRun;
    expect(dashboardRunSchema.parse(withoutKind)).not.toHaveProperty("kind");
    expect(appDashboardRunSchema.parse(withoutKind)).toMatchObject({ state: "running" });
  });

  it("종류를 모르는 옛 앱의 스키마로도 스웜 런을 읽는다", () => {
    const oldSchema = runBaseSchema.omit({ kind: true });
    const { kind: _kind, state: _state, ...known } = swarmRun;
    expect(oldSchema.parse(swarmRun)).toEqual(known);
  });

  it("이 앱이 모르는 새 종류가 와도 런을 읽는다", () => {
    expect(appDashboardRunSchema.parse({ ...swarmRun, kind: "future" })).toMatchObject({
      state: "running",
      kind: "unknown",
    });
  });
});
