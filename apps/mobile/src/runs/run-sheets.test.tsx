// @vitest-environment jsdom
import type { AppRunDetail } from "@ganger/api";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { AccessibilityInfo, Linking } from "react-native";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { DashboardRun } from "../dashboard/model";
import { fakeKeyboard } from "../testing/keyboard";
import { onIos, systemSheet, systemSheets } from "../testing/system-sheet";
import { demoInputHistory, demoRunDetail, demoRunPort } from "./run-port";
import type { InputHistoryRead, RunPort, RunWrite, RunWriteOutcome } from "./run-port";
import { colors } from "../design/tokens";
import { RunSheets } from "./run-sheets";
import type { OpenRunSheet } from "./run-sheets";

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);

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

const questionRun: DashboardRun = {
  ...base,
  state: "waiting-for-input",
  waitingMs: null,
  todoTag: "question",
  input: {
    kind: "question",
    questionId: "q-1",
    body: "어느 쪽으로 할까요?",
    summary: "어느 쪽으로 할까요?",
    choices: ["왼쪽", "오른쪽"],
    answered: false,
  },
};

const checkRun: DashboardRun = {
  ...base,
  state: "waiting-for-input",
  waitingMs: null,
  todoTag: "human-check",
  input: {
    kind: "human-check",
    questionId: "q-2",
    body: "PR을 확인해 주세요 https://example.com/pull/7",
    answered: false,
  },
};

const permissionRun: DashboardRun = {
  ...base,
  state: "waiting-for-input",
  waitingMs: null,
  todoTag: "permission",
  input: { kind: "permission", promptId: "p-1", detail: "pnpm test", denied: false },
};

const failedRun: DashboardRun = {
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
    problems: [{ kind: "ci-failed" }],
  },
};

function fakePort(outcome: RunWriteOutcome = { kind: "sent" }, detail?: AppRunDetail) {
  const write = vi.fn<(run: DashboardRun, next: RunWrite) => Promise<RunWriteOutcome>>(() =>
    Promise.resolve(outcome),
  );
  const port: RunPort = {
    detail: (run) => Promise.resolve({ kind: "ok", value: detail ?? demoRunDetail(run) }),
    ticketLink: () => Promise.resolve({ kind: "ok", value: "https://tracker.example.com/ACME-1" }),
    inputHistory: () => Promise.resolve({ kind: "demo" }),
    write,
  };
  return { port, write };
}

const mounted: Array<() => void> = [];

async function open(sheet: OpenRunSheet, port: RunPort, disabled = false) {
  const onClose = vi.fn<() => void>();
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const render = (actionsDisabled: boolean) =>
    root.render(
      <SafeAreaProvider
        initialMetrics={{
          frame: { x: 0, y: 0, width: 390, height: 844 },
          insets: { top: 0, left: 0, right: 0, bottom: 0 },
        }}
      >
        <RunSheets sheet={sheet} port={port} disabled={actionsDisabled} onClose={onClose} />
      </SafeAreaProvider>,
    );
  await act(async () => {
    render(disabled);
    await Promise.resolve();
  });
  mounted.push(() => {
    act(() => root.unmount());
    host.remove();
  });
  const setDisabled = (next: boolean) =>
    act(async () => {
      render(next);
      await Promise.resolve();
    });
  return { onClose, setDisabled };
}

afterEach(() => {
  for (const unmount of mounted.splice(0)) unmount();
  vi.restoreAllMocks();
});

const byLabel = (label: string) => document.body.querySelector(`[aria-label="${label}"]`);

async function press(label: string) {
  const element = byLabel(label);
  if (element === null) throw new Error(`no element: ${label}`);
  await act(async () => {
    element.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await Promise.resolve();
  });
}

async function type(label: string, value: string) {
  const element = byLabel(label);
  if (!(element instanceof HTMLTextAreaElement)) throw new Error(`no textarea: ${label}`);
  await act(async () => {
    Reflect.set(HTMLTextAreaElement.prototype, "value", value, element);
    element.dispatchEvent(new Event("input", { bubbles: true }));
    await Promise.resolve();
  });
}

const isDisabled = (label: string) => byLabel(label)?.getAttribute("aria-disabled") === "true";

describe("캐시한 런 상세(M56)", () => {
  const cached: AppRunDetail = {
    ...demoRunDetail(questionRun),
    runner: { name: "캐시한 러너", online: true },
  };
  const cachedDetail = () => ({ data: cached, fetchedAt: Date.now() - 5 * 60_000 });
  const cachedPort = (detail: RunPort["detail"]): RunPort => ({
    ...fakePort().port,
    cachedDetail,
    detail,
  });
  const settle = () =>
    act(async () => {
      await Promise.resolve();
    });

  it("런 상세는 새 내용이 오기 전에 캐시를 띠 없이 보인다", async () => {
    await open(
      { kind: "run", run: questionRun, tab: "run" },
      cachedPort(() => new Promise(() => undefined)),
    );
    expect(document.body.textContent).toContain("캐시한 러너");
    expect(document.body.querySelector('[data-testid="notice-band"]')).toBeNull();
  });

  it("새로 읽지 못하면 캐시의 저장 시각을 띠로 보인다", async () => {
    const port = cachedPort(() => Promise.resolve({ kind: "unavailable" }));
    await open({ kind: "run", run: questionRun, tab: "run" }, port);
    await settle();
    expect(document.body.textContent).toContain("캐시한 러너");
    expect(document.body.querySelector('[data-testid="notice-band"]')?.textContent).toBe(
      "런 내용을 새로 읽지 못했어요마지막으로 읽음 · 5분 전",
    );
  });

  it("연결이 돌아오면 다시 읽어 새 내용으로 바꾸고 띠를 지운다", async () => {
    const detail = vi
      .fn<RunPort["detail"]>()
      .mockResolvedValueOnce({ kind: "unavailable" })
      .mockResolvedValue({ kind: "ok", value: demoRunDetail(questionRun) });
    const { setDisabled } = await open(
      { kind: "run", run: questionRun, tab: "run" },
      cachedPort(detail),
      true,
    );
    await settle();
    expect(document.body.textContent).toContain("5분 전");
    await setDisabled(false);
    await settle();
    expect(detail).toHaveBeenCalledTimes(2);
    expect(document.body.textContent).not.toContain("5분 전");
    expect(document.body.textContent).not.toContain("캐시한 러너");
  });

  it("서버가 런을 찾지 못하면 캐시 대신 그 사실을 보인다", async () => {
    const port = cachedPort(() => Promise.resolve({ kind: "not-found" }));
    await open({ kind: "run", run: questionRun, tab: "run" }, port);
    await settle();
    expect(document.body.textContent).toContain("런을 찾지 못했어요");
    expect(document.body.textContent).not.toContain("캐시한 러너");
  });

  it("답하기 시트는 오래된 캐시로 이미 답했다고 말하지 않는다", async () => {
    const answered = demoRunDetail(questionRun);
    const port: RunPort = {
      ...fakePort().port,
      cachedDetail: () => ({
        data: {
          ...answered,
          input: {
            kind: "question",
            questionId: "q-old",
            lead: [],
            choices: [],
            after: [],
            answered: true,
          },
        },
        fetchedAt: Date.now(),
      }),
      detail: () => Promise.resolve({ kind: "unavailable" }),
    };
    await open({ kind: "run", run: questionRun, tab: "question" }, port);
    await settle();
    expect(document.body.textContent).not.toContain("이미 답한 질문이에요");
    expect(document.body.textContent).toContain("내용을 불러오지 못했어요");
  });
});

const advance = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

function useFakeClock() {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });
}

const answerRows = () => [...document.body.querySelectorAll('[data-testid="answer-row"]')];
const footer = () => document.body.querySelector('[data-testid="sheet-footer"]');
const undoBar = () => document.body.querySelector('[data-testid="undo-bar"]');
const sentStatus = () =>
  document.body.querySelector('[data-testid="sent-status"]')?.textContent ?? null;

const source = [
  "리뷰 지적을 고칠까요, 티켓대로 머지할까요?",
  "",
  "Why:",
  "- 독립 리뷰: 선택기가 잠그지 않은 빌드에도 보여요",
  "- 지금 구현은 티켓(A5)대로예요",
  "",
  "Effects:",
  "- 티켓대로 머지: 바로 머지 / 선택기가 보여요",
  "- 스위치 더하기: 리뷰 지적이 풀려요 / 다시 리뷰",
  "",
  "Refs: https://example.com/pull/918, AGENTS.md",
].join("\n");
const structuredInput = {
  kind: "question" as const,
  questionId: "q-1",
  lead: source.split("\n\n"),
  choices: [
    { text: "티켓대로 머지 (추천)", answer: "티켓대로 머지 (추천)" },
    { text: "스위치 더하기", answer: "스위치 더하기" },
  ],
  after: [],
  answered: false,
  structure: {
    headline: "리뷰 지적을 고칠까요, 티켓대로 머지할까요?",
    details: [],
    reasons: ["독립 리뷰: 선택기가 잠그지 않은 빌드에도 보여요", "지금 구현은 티켓(A5)대로예요"],
    choices: [
      {
        text: "티켓대로 머지",
        answer: "티켓대로 머지 (추천)",
        recommended: true,
        plus: "바로 머지",
        minus: "선택기가 보여요",
      },
      {
        text: "스위치 더하기",
        answer: "스위치 더하기",
        recommended: false,
        plus: "리뷰 지적이 풀려요",
        minus: "다시 리뷰",
      },
    ],
    after: [],
    refs: [
      { text: "https://example.com/pull/918", href: "https://example.com/pull/918" },
      { text: "AGENTS.md", href: null },
    ],
    source,
  },
};
const pending: AppRunDetail = { ...demoRunDetail(questionRun), input: structuredInput };
const recommendedLabel = "티켓대로 머지, 추천, 선택지별 영향: 바로 머지 · 선택기가 보여요";
const switchLabel = "스위치 더하기, 선택지별 영향: 리뷰 지적이 풀려요 · 다시 리뷰";

function historyPort(read: InputHistoryRead, detail?: AppRunDetail) {
  const world = fakePort({ kind: "sent" }, detail);
  const inputHistory = vi.fn<RunPort["inputHistory"]>(() => Promise.resolve(read));
  return { ...world, port: { ...world.port, inputHistory }, inputHistory };
}

describe("질문 탭 바로 답하기(GAN-38)", () => {
  useFakeClock();

  it("지난 질문 줄, 큰 제목과 이유, 선택지 줄 순으로 두고 추천을 미리 고르지 않는다", async () => {
    await open(
      { kind: "run", run: questionRun, tab: "question" },
      historyPort({ kind: "ok", value: demoInputHistory() }, pending).port,
    );
    const body = document.body.querySelector('[data-testid="sheet-body"]')?.textContent ?? "";
    const order = [
      "지난 질문 6",
      "리뷰 지적을 고칠까요, 티켓대로 머지할까요?",
      "독립 리뷰: 선택기가 잠그지 않은 빌드에도 보여요",
      "티켓대로 머지추천바로 머지 · 선택기가 보여요",
      "스위치 더하기리뷰 지적이 풀려요 · 다시 리뷰",
      "다르게 답하기",
      "https://example.com/pull/918",
      "AGENTS.md",
    ];
    const positions = order.map((part) => body.indexOf(part));
    expect(positions.every((position) => position >= 0)).toBe(true);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
    expect(answerRows().map((row) => row.getAttribute("aria-label"))).toEqual([
      recommendedLabel,
      switchLabel,
      "다르게 답하기",
    ]);
    expect(document.body.querySelector('[role="radio"]')).toBeNull();
    expect(document.body.querySelector("textarea")).toBeNull();
    const text = document.body.textContent ?? "";
    for (const removed of [
      "에이전트가 쓴 원문",
      "추천을 미리 골라 뒀어요",
      "보내면 되돌릴 수 없어요",
      "덧붙일 말",
    ]) {
      expect(text).not.toContain(removed);
    }
  });

  it("선택지를 누르면 보낼게요·되돌리기가 뜨고, 5초 전에 되돌리면 보내지 않는다", async () => {
    const { port, write } = fakePort({ kind: "sent" }, pending);
    await open({ kind: "run", run: questionRun, tab: "question" }, port);
    await press(recommendedLabel);
    expect(undoBar()?.textContent).toContain("보낼게요 — 티켓대로 머지");
    expect(byLabel("되돌리기")).not.toBeNull();
    expect(answerRows().every((row) => row.getAttribute("aria-disabled") === "true")).toBe(true);
    await advance(4_000);
    await press("되돌리기");
    expect(undoBar()).toBeNull();
    await advance(5_000);
    expect(write).not.toHaveBeenCalled();
    expect(answerRows().some((row) => row.getAttribute("aria-disabled") === "true")).toBe(false);
  });

  it("5초가 지나면 답을 한 번 보내고 보낸 답 카드를 맨 위에 둔다", async () => {
    const { port, write } = fakePort({ kind: "sent" }, pending);
    await open({ kind: "run", run: questionRun, tab: "question" }, port);
    await press(switchLabel);
    await advance(4_999);
    expect(write).not.toHaveBeenCalled();
    await advance(1);
    expect(write).toHaveBeenCalledExactlyOnceWith(
      questionRun,
      { action: "answer", questionId: "q-1", answer: "스위치 더하기" },
      expect.any(Function),
    );
    expect(sentStatus()).toBe("보낸 답스위치 더하기러너에 전하는 중");
    expect(undoBar()).toBeNull();
  });

  it("되돌리기 중에 시트를 닫으면 바로 한 번 보낸다", async () => {
    const { port, write } = fakePort({ kind: "sent" }, pending);
    const { onClose } = await open({ kind: "run", run: questionRun, tab: "question" }, port);
    await press(recommendedLabel);
    await press("닫기");
    expect(onClose).toHaveBeenCalledOnce();
    expect(write).toHaveBeenCalledOnce();
    expect(write.mock.calls[0]?.[1]).toEqual({
      action: "answer",
      questionId: "q-1",
      answer: "티켓대로 머지 (추천)",
    });
    await advance(10_000);
    expect(write).toHaveBeenCalledOnce();
  });

  it("되돌리기 중에 다른 탭으로 가면 바로 한 번 보낸다", async () => {
    const { port, write } = fakePort({ kind: "sent" }, pending);
    await open({ kind: "run", run: questionRun, tab: "question" }, port);
    await press(recommendedLabel);
    await press("런");
    expect(write).toHaveBeenCalledOnce();
    await advance(10_000);
    expect(write).toHaveBeenCalledOnce();
  });

  it("다르게 답하기를 누르면 그 줄이 사라지고 아래에 입력칸과 취소·보내기가 나오며, 쓴 글을 되돌리기 없이 보낸다", async () => {
    const { port, write } = fakePort({ kind: "sent" }, pending);
    await open({ kind: "run", run: questionRun, tab: "question" }, port);
    await press("다르게 답하기");
    expect(byLabel("다르게 답하기")).toBeNull();
    const field = footer()?.querySelector('[aria-label="직접 쓴 답"]');
    expect(field).toBeInstanceOf(HTMLTextAreaElement);
    expect(document.activeElement).toBe(field);
    expect(footer()?.querySelector('[aria-label="취소"]')).not.toBeNull();
    expect(isDisabled("보내기")).toBe(true);
    await type("직접 쓴 답", "   ");
    expect(isDisabled("보내기")).toBe(true);
    await type("직접 쓴 답", "  둘 다 아니에요 ");
    expect(isDisabled("보내기")).toBe(false);
    await press("보내기");
    expect(undoBar()).toBeNull();
    expect(write).toHaveBeenCalledOnce();
    expect(write.mock.calls[0]?.[1]).toEqual({
      action: "answer",
      questionId: "q-1",
      answer: "둘 다 아니에요",
    });
  });

  it("다르게 답하기에서 취소하면 입력칸을 닫고 줄을 되살린다", async () => {
    await open(
      { kind: "run", run: questionRun, tab: "question" },
      fakePort({ kind: "sent" }, pending).port,
    );
    await press("다르게 답하기");
    await press("취소");
    expect(byLabel("직접 쓴 답")).toBeNull();
    expect(byLabel("다르게 답하기")).not.toBeNull();
  });

  it("키보드가 오르면 질문을 두 줄로 접고 선택지를 숨기며, 입력칸은 그대로 남는다", async () => {
    const keyboard = fakeKeyboard();
    await open(
      { kind: "run", run: questionRun, tab: "question" },
      fakePort({ kind: "sent" }, pending).port,
    );
    await press("다르게 답하기");
    await type("직접 쓴 답", "서명 검사로 해 주세요");
    const field = byLabel("직접 쓴 답");
    await act(async () => {
      keyboard.show();
      await Promise.resolve();
    });
    expect(answerRows()).toHaveLength(0);
    expect(document.body.textContent).toContain("리뷰 지적을 고칠까요, 티켓대로 머지할까요?");
    expect(document.body.textContent).not.toContain("독립 리뷰");
    expect(byLabel("직접 쓴 답")).toBe(field);
    expect(document.activeElement).toBe(field);
    expect(document.body.querySelector('[data-testid="segmented"]')).toBeNull();
    await act(async () => {
      keyboard.hide();
      await Promise.resolve();
    });
    expect(answerRows()).toHaveLength(2);
  });

  it("늦게 간 답이 거절되면 이유를 보이고 소리로 알리며 다시 보내지 못하게 한다", async () => {
    const announce = vi.spyOn(AccessibilityInfo, "announceForAccessibility");
    const { port, write } = fakePort({ kind: "refused", reason: "already-answered" }, pending);
    const { onClose } = await open({ kind: "run", run: questionRun, tab: "question" }, port);
    await press(recommendedLabel);
    await advance(5_000);
    const message = "다른 곳에서 이미 답한 질문이에요. 다시 보내지 않아도 돼요.";
    expect(document.body.querySelector('[role="alert"]')?.textContent).toBe(message);
    expect(announce).toHaveBeenCalledWith(message);
    expect(answerRows().every((row) => row.getAttribute("aria-disabled") === "true")).toBe(true);
    await press(switchLabel);
    await advance(5_000);
    expect(write).toHaveBeenCalledOnce();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("서버에 닿지 않으면 소리로 알리고 다시 고를 수 있게 둔다", async () => {
    const announce = vi.spyOn(AccessibilityInfo, "announceForAccessibility");
    const { port, write } = fakePort({ kind: "failed", cause: "unreachable" }, pending);
    await open({ kind: "run", run: questionRun, tab: "question" }, port);
    await press(recommendedLabel);
    await advance(5_000);
    expect(announce).toHaveBeenCalledWith("서버에 닿지 않아 보내지 못했어요. 다시 보내 주세요.");
    expect(isDisabled(recommendedLabel)).toBe(false);
    await press(recommendedLabel);
    await advance(5_000);
    expect(write).toHaveBeenCalledTimes(2);
  });

  it("보내는 동안에는 시트를 닫지 않는다", async () => {
    let finish: (outcome: RunWriteOutcome) => void = () => undefined;
    const { port, write } = fakePort({ kind: "sent" }, pending);
    write.mockImplementationOnce(() => new Promise((resolve) => (finish = resolve)));
    const { onClose } = await open({ kind: "run", run: questionRun, tab: "question" }, port);
    await press("다르게 답하기");
    await type("직접 쓴 답", "가운데");
    await press("보내기");
    await press("닫기");
    expect(onClose).not.toHaveBeenCalled();
    await act(async () => {
      finish({ kind: "failed", cause: "unreachable" });
      await Promise.resolve();
    });
    await press("닫기");
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("연결을 확인하는 동안에는 선택지를 누를 수 없다", async () => {
    const { port, write } = fakePort({ kind: "sent" }, pending);
    await open({ kind: "run", run: questionRun, tab: "question" }, port, true);
    expect(isDisabled(recommendedLabel)).toBe(true);
    await press(recommendedLabel);
    await advance(5_000);
    expect(write).not.toHaveBeenCalled();
  });

  it("구조 없는 질문도 큰 제목과 선택지 줄로 보이고 누른 답을 보낸다", async () => {
    const { port, write } = fakePort();
    await open({ kind: "run", run: questionRun, tab: "question" }, port);
    expect(answerRows().map((row) => row.getAttribute("aria-label"))).toEqual([
      "왼쪽",
      "오른쪽",
      "다르게 답하기",
    ]);
    expect(document.body.textContent).toContain("어느 쪽으로 할까요?");
    await press("오른쪽");
    await advance(5_000);
    expect(write.mock.calls[0]?.[1]).toEqual({
      action: "answer",
      questionId: "q-1",
      answer: "오른쪽",
    });
  });

  it("http 근거만 링크로 열고 경로는 글자로 둔다", async () => {
    const openURL = vi.spyOn(Linking, "openURL").mockResolvedValue(undefined);
    await open(
      { kind: "run", run: questionRun, tab: "question" },
      fakePort({ kind: "sent" }, pending).port,
    );
    const links = [...document.body.querySelectorAll('[role="link"]')].map(
      (link) => link.textContent,
    );
    expect(links).toEqual(["https://example.com/pull/918"]);
    await press("https://example.com/pull/918");
    expect(openURL).toHaveBeenCalledWith("https://example.com/pull/918");
  });
});

describe("보낸 답 전달 상태(GAN-38)", () => {
  useFakeClock();
  const answered: AppRunDetail = {
    ...pending,
    input: { ...structuredInput, answered: true },
    lastAnswer: { questionId: "q-1", text: "티켓대로 머지 (추천)", sentAt: null },
  };
  const delivered: AppRunDetail = {
    ...pending,
    state: "running",
    input: null,
    lastAnswer: {
      questionId: "q-1",
      text: "티켓대로 머지 (추천)",
      sentAt: "2026-11-30T00:00:00.000Z",
    },
  };

  it("러너에 전하는 중을 보이다가 러너가 기록하면 전달됐어요로 바꾸고 읽기를 멈춘다", async () => {
    const detail = vi
      .fn<RunPort["detail"]>()
      .mockResolvedValueOnce({ kind: "ok", value: pending })
      .mockResolvedValueOnce({ kind: "ok", value: answered })
      .mockResolvedValue({ kind: "ok", value: delivered });
    await open({ kind: "run", run: questionRun, tab: "question" }, { ...fakePort().port, detail });
    await press(recommendedLabel);
    await advance(5_000);
    expect(sentStatus()).toBe("보낸 답티켓대로 머지러너에 전하는 중");
    await advance(2_000);
    expect(sentStatus()).toBe("보낸 답티켓대로 머지전달됐어요");
    const reads = detail.mock.calls.length;
    await advance(20_000);
    expect(detail).toHaveBeenCalledTimes(reads);
  });

  it("30초 동안 전달을 확인하지 못하면 그 사실을 보이고 읽는 간격을 늘린다", async () => {
    const detail = vi
      .fn<RunPort["detail"]>()
      .mockResolvedValueOnce({ kind: "ok", value: pending })
      .mockResolvedValue({ kind: "ok", value: answered });
    await open({ kind: "run", run: questionRun, tab: "question" }, { ...fakePort().port, detail });
    await press(recommendedLabel);
    await advance(5_000);
    await advance(29_000);
    expect(sentStatus()).toBe("보낸 답티켓대로 머지러너에 전하는 중");
    await advance(1_000);
    expect(sentStatus()).toBe("보낸 답티켓대로 머지아직 전달을 확인하지 못했어요");
    const reads = detail.mock.calls.length;
    await advance(9_000);
    expect(detail).toHaveBeenCalledTimes(reads);
    await advance(1_000);
    expect(detail).toHaveBeenCalledTimes(reads + 1);
  });

  it("보낸 사이 다른 질문이 오면 그 질문을 보인다", async () => {
    const next: AppRunDetail = {
      ...pending,
      input: { ...structuredInput, questionId: "q-2" },
      lastAnswer: { questionId: "q-1", text: "티켓대로 머지 (추천)", sentAt: null },
    };
    const detail = vi
      .fn<RunPort["detail"]>()
      .mockResolvedValueOnce({ kind: "ok", value: pending })
      .mockResolvedValue({ kind: "ok", value: next });
    await open({ kind: "run", run: questionRun, tab: "question" }, { ...fakePort().port, detail });
    await press(recommendedLabel);
    await advance(5_000);
    expect(sentStatus()).toBeNull();
    expect(answerRows()).toHaveLength(3);
  });
});

describe("Human Check 바로 답하기(GAN-38)", () => {
  useFakeClock();
  const structured = (checks: string[]): AppRunDetail => ({
    ...demoRunDetail(checkRun),
    input: {
      kind: "human-check",
      questionId: "q-2",
      body: "PR #7 화면을 확인하고 머지할까요?",
      answered: false,
      structure: {
        headline: "PR #7 화면을 확인하고 머지할까요?",
        rest: ["판정 통과 · 필수 CI 통과", "둘째 문단"],
        checks,
        risk: ["되돌리기 쉬워요 · PR revert"],
        refs: [
          { text: "PR #7", href: "https://example.com/pull/7" },
          { text: "docs/plan.md", href: null },
        ],
      },
    },
  });
  const footerLabels = () =>
    [...(footer()?.querySelectorAll('[role="button"]') ?? [])].map((element) =>
      element.getAttribute("aria-label"),
    );

  it("큰 제목, 판정 줄, 확인할 것 전부, 위험 줄, 근거 칩을 보인다", async () => {
    const checks = ["하나", "둘", "셋", "넷", "다섯", "여섯"];
    await open(
      { kind: "run", run: checkRun, tab: "question" },
      fakePort({ kind: "sent" }, structured(checks)).port,
    );
    const text = document.body.textContent ?? "";
    for (const part of [
      "PR #7 화면을 확인하고 머지할까요?",
      "판정 통과 · 필수 CI 통과",
      "확인할 것",
      ...checks,
      "위험 · 되돌리기 쉬워요 · PR revert",
    ]) {
      expect(text).toContain(part);
    }
    expect(text).not.toContain("둘째 문단");
    expect(text).not.toContain("더 보기");
    const refs = document.body.querySelector('[aria-label="근거"]');
    expect(refs?.querySelector('[role="link"]')?.textContent).toContain("PR #7");
    expect(refs?.textContent).toContain("docs/plan.md");
  });

  it("아래 고정 칸은 고쳐 주세요 | 확인했어요 둘이고 나중에와 메모 칸이 없다", async () => {
    await open({ kind: "run", run: checkRun, tab: "question" }, fakePort().port);
    expect(footerLabels()).toEqual(["고쳐 주세요", "확인했어요"]);
    expect(document.body.querySelector("textarea")).toBeNull();
    expect(document.body.textContent).not.toContain("나중에");
  });

  it("확인했어요는 되돌리기를 거쳐 5초 뒤에 메모 없이 confirmed를 보낸다", async () => {
    const { port, write } = fakePort();
    const { onClose } = await open({ kind: "run", run: checkRun, tab: "question" }, port);
    await press("확인했어요");
    expect(write).not.toHaveBeenCalled();
    expect(undoBar()?.textContent).toContain("보낼게요 — 확인했어요");
    await advance(5_000);
    expect(write).toHaveBeenCalledOnce();
    expect(write.mock.calls[0]?.[1]).toEqual({
      action: "human-check",
      questionId: "q-2",
      decision: "confirmed",
      note: "",
    });
    expect(onClose).not.toHaveBeenCalled();
    expect(sentStatus()).toContain("보낸 답확인했어요");
  });

  it("확인했어요를 되돌리면 보내지 않고 버튼 둘로 돌아간다", async () => {
    const { port, write } = fakePort();
    await open({ kind: "run", run: checkRun, tab: "question" }, port);
    await press("확인했어요");
    await press("되돌리기");
    await advance(5_000);
    expect(write).not.toHaveBeenCalled();
    expect(footerLabels()).toEqual(["고쳐 주세요", "확인했어요"]);
  });

  it("고쳐 주세요는 함께 보낼 말 칸과 취소·보내기를 열고, 메모와 함께 되돌리기 없이 보낸다", async () => {
    const { port, write } = fakePort();
    await open({ kind: "run", run: checkRun, tab: "question" }, port);
    await press("고쳐 주세요");
    expect(write).not.toHaveBeenCalled();
    const field = byLabel("에이전트에게 함께 보낼 말(선택)");
    expect(field).toBeInstanceOf(HTMLTextAreaElement);
    expect(document.activeElement).toBe(field);
    expect(footerLabels()).toEqual(["취소", "보내기"]);
    await type("에이전트에게 함께 보낼 말(선택)", "빈 상태 문구가 시안과 달라요");
    await press("보내기");
    expect(undoBar()).toBeNull();
    expect(write).toHaveBeenCalledOnce();
    expect(write.mock.calls[0]?.[1]).toEqual({
      action: "human-check",
      questionId: "q-2",
      decision: "changes-requested",
      note: "빈 상태 문구가 시안과 달라요",
    });
    expect(sentStatus()).toContain("고쳐 주세요 — 빈 상태 문구가 시안과 달라요");
  });

  it("고쳐 주세요에서 취소하면 버튼 둘로 돌아간다", async () => {
    const { port, write } = fakePort();
    await open({ kind: "run", run: checkRun, tab: "question" }, port);
    await press("고쳐 주세요");
    await press("취소");
    expect(byLabel("에이전트에게 함께 보낼 말(선택)")).toBeNull();
    expect(footerLabels()).toEqual(["고쳐 주세요", "확인했어요"]);
    expect(write).not.toHaveBeenCalled();
  });

  const withFields = (
    fields: Partial<
      NonNullable<Extract<AppRunDetail["input"], { kind: "human-check" }>["structure"]>
    >,
  ): AppRunDetail => ({
    ...demoRunDetail(checkRun),
    input: {
      kind: "human-check",
      questionId: "q-2",
      body: "PR #12 머지 확인",
      answered: false,
      structure: {
        headline: "PR #12 머지 확인",
        rest: ["설정 화면과 알림 연결 이전"],
        checks: ["설정 화면 캡처 (PR 본문)", "리뷰 지적 2건은 다음 티켓으로"],
        risk: ["옛 알림 연결 기록을 옮겨요", "revert 뒤 다시 연결"],
        refs: [
          {
            text: "https://github.com/acme/app/pull/12",
            href: "https://github.com/acme/app/pull/12",
          },
          { text: "docs/guide/settings-guide.md", href: null },
        ],
        status: ["판정 통과", "필수 CI 5개 통과", "head 1a2b3c4"],
        effect: ["옛 알림 연결 기록을 옮겨요", "옛 줄을 지워요"],
        undo: ["revert 뒤 다시 연결"],
        checkItems: [
          { text: "설정 화면 캡처", note: "PR 본문" },
          { text: "리뷰 지적 2건은 다음 티켓으로", note: null },
        ],
        ...fields,
      },
    },
  });
  const testId = (id: string) => document.body.querySelector(`[data-testid="${id}"]`);
  const PROBLEM_RGB = [colors.problem, colors.problemSoft, colors.problemBorder].map((hex) => {
    const probe = document.createElement("div");
    probe.style.color = hex;
    return probe.style.color;
  });
  const usesProblemColor = (element: Element) =>
    [element, ...element.querySelectorAll("*")].some((node) => {
      if (!(node instanceof HTMLElement)) return false;
      const style = getComputedStyle(node);
      return [style.color, style.backgroundColor, style.borderColor].some((value) =>
        PROBLEM_RGB.includes(value),
      );
    });

  it("새 칸이 있으면 ✓ 줄, 회색 박스, 번호 붙은 확인할 것, 짧은 참고 칩을 차례로 보인다", async () => {
    await open(
      { kind: "run", run: checkRun, tab: "question" },
      fakePort({ kind: "sent" }, withFields({})).port,
    );
    const text = document.body.textContent ?? "";
    expect(text).toContain("PR #12 머지 확인");
    expect(text).toContain("설정 화면과 알림 연결 이전");
    const status = byLabel("상태");
    expect(
      [...(status?.querySelectorAll('[data-testid="status-result"]') ?? [])].map(
        (row) => row.textContent,
      ),
    ).toEqual(["판정 통과", "필수 CI 5개 통과"]);
    const commit = status?.querySelector('[data-testid="status-commit"]');
    expect(commit?.textContent).toBe("#head 1a2b3c4");
    expect(commit?.querySelector('[aria-hidden="true"]')?.textContent).toBe("#");
    const notes = testId("human-check-notes");
    expect(notes?.textContent).toBe(
      "머지하면옛 알림 연결 기록을 옮겨요 · 옛 줄을 지워요되돌리려면revert 뒤 다시 연결",
    );
    if (notes === null) throw new Error("no notes box");
    expect(usesProblemColor(notes)).toBe(false);
    expect(testId("human-check-risk")).toBeNull();
    const checks = byLabel("확인할 것");
    expect(
      [...(checks?.querySelectorAll('[role="listitem"]') ?? [])].map((item) =>
        item.getAttribute("aria-label"),
      ),
    ).toEqual(["1. 설정 화면 캡처, PR 본문", "2. 리뷰 지적 2건은 다음 티켓으로"]);
    expect(checks?.textContent).toBe("1설정 화면 캡처PR 본문2리뷰 지적 2건은 다음 티켓으로");
    const refs = byLabel("참고");
    expect(
      [...(refs?.querySelectorAll('[role="link"]') ?? [])].map((link) => link.textContent),
    ).toEqual(["PR #12 ↗"]);
    expect(refs?.textContent).toBe("PR #12 ↗settings-guide.md");
    expect(text).not.toContain("docs/guide/");
    expect(text.indexOf("판정 통과")).toBeLessThan(text.indexOf("머지하면"));
    expect(text.indexOf("되돌리려면")).toBeLessThan(text.indexOf("확인할 것"));
    expect(text.indexOf("확인할 것")).toBeLessThan(text.indexOf("참고"));
    expect(footerLabels()).toEqual(["고쳐 주세요", "확인했어요"]);
  });

  it("참고 칩 링크를 누르면 원래 주소를 연다", async () => {
    const openURL = vi.spyOn(Linking, "openURL").mockResolvedValue(undefined);
    await open(
      { kind: "run", run: checkRun, tab: "question" },
      fakePort({ kind: "sent" }, withFields({})).port,
    );
    await press("PR #12 ↗");
    expect(openURL).toHaveBeenCalledWith("https://github.com/acme/app/pull/12");
  });

  it("새 칸 응답에 옛 Risk만 있으면 회색 박스 안에 한 줄로 보인다", async () => {
    await open(
      { kind: "run", run: checkRun, tab: "question" },
      fakePort(
        { kind: "sent" },
        withFields({ risk: ["되돌리기 쉬워요", "PR revert"], effect: [], undo: [], status: [] }),
      ).port,
    );
    const notes = testId("human-check-notes");
    expect(notes?.textContent).toBe("되돌리기 쉬워요 · PR revert");
    if (notes === null) throw new Error("no notes box");
    expect(usesProblemColor(notes)).toBe(false);
    expect(byLabel("상태")).toBeNull();
    expect(document.body.textContent).not.toContain("머지하면");
  });

  it("옛 서버 응답(새 칸 없음)이면 지금처럼 문단과 위험 줄을 보인다", async () => {
    await open(
      { kind: "run", run: checkRun, tab: "question" },
      fakePort({ kind: "sent" }, structured(["하나"])).port,
    );
    expect(testId("human-check-risk")?.textContent).toBe("위험 · 되돌리기 쉬워요 · PR revert");
    expect(testId("human-check-notes")).toBeNull();
    expect(testId("numbered-list")).toBeNull();
    expect(byLabel("근거")?.textContent).toContain("docs/plan.md");
  });

  it("구조가 없으면 첫 줄을 제목으로, 링크를 눌러 열 수 있게 보인다", async () => {
    await open({ kind: "run", run: checkRun, tab: "question" }, fakePort().port);
    expect(document.body.textContent).toContain("PR을 확인해 주세요");
    expect(document.body.querySelector('[role="link"]')?.textContent).toBe(
      "https://example.com/pull/7",
    );
    expect(document.body.textContent).not.toContain("확인할 것");
  });

  it("이미 답한 요청이면 폼 대신 보냈다는 줄을 보인다", async () => {
    const answered: AppRunDetail = {
      ...demoRunDetail(checkRun),
      input: { kind: "human-check", questionId: "q-2", body: "확인", answered: true },
    };
    await open(
      { kind: "run", run: checkRun, tab: "question" },
      fakePort({ kind: "sent" }, answered).port,
    );
    expect(document.body.textContent).toContain("확인을 보냈어요");
    expect(byLabel("확인했어요")).toBeNull();
  });
});

describe("늦게 연 시트", () => {
  it("그사이 입력이 풀렸으면 이미 답했다고 하지 않고 기다리는 질문이 없다고 말한다", async () => {
    const moved: AppRunDetail = { ...demoRunDetail(questionRun), state: "running", input: null };
    await open(
      { kind: "run", run: questionRun, tab: "question" },
      fakePort({ kind: "sent" }, moved).port,
    );
    expect(document.body.textContent).toContain("기다리는 질문이 없어요");
    expect(document.body.textContent).not.toContain("보냈어요");
  });

  it("입력이 없던 런은 아직 질문이 없다고 말하고 세그먼트는 흐리게 두지 않는다", async () => {
    const running: DashboardRun = { ...base, state: "running", todoTag: null };
    await open({ kind: "run", run: running, tab: "question" }, fakePort().port);
    expect(document.body.textContent).toContain("아직 질문이 없어요");
    const tab = document.body.querySelector('[role="tab"][aria-label="질문"]');
    expect(tab?.getAttribute("aria-disabled")).not.toBe("true");
    expect(tab?.getAttribute("aria-selected")).toBe("true");
  });
});

describe("Permission 거절(GAN-38)", () => {
  it("큰 제목, 명령 상자, 허용 안내를 보이고 아래 고정 칸은 거절 하나다", async () => {
    await open({ kind: "run", run: permissionRun, tab: "question" }, fakePort().port);
    const text = document.body.textContent ?? "";
    expect(text).toContain("명령을 실행해도 될까요?");
    expect(document.body.querySelector('[data-testid="code-block"]')?.textContent).toBe(
      "pnpm test",
    );
    expect(text).toContain("허용은 러너의 Orca에서 해요.");
    expect(document.body.querySelector("textarea")).toBeNull();
    expect(footer()?.querySelector('[aria-label="거절"]')).not.toBeNull();
  });

  it("거절을 누르면 이유 칸과 취소·거절 보내기가 나오고, 이유가 요청에 실린다", async () => {
    const { port, write } = fakePort();
    await open({ kind: "run", run: permissionRun, tab: "question" }, port);
    await press("거절");
    expect(document.activeElement).toBe(byLabel("거절 이유(선택)"));
    expect(byLabel("취소")).not.toBeNull();
    await type("거절 이유(선택)", "  지금은 안 돼요 ");
    await press("거절 보내기");
    expect(write.mock.calls[0]?.[1]).toEqual({
      action: "deny",
      promptId: "p-1",
      reason: "지금은 안 돼요",
    });
  });

  it("이유 없이도 거절을 보낼 수 있다", async () => {
    const { port, write } = fakePort();
    await open({ kind: "run", run: permissionRun, tab: "question" }, port);
    await press("거절");
    expect(isDisabled("거절 보내기")).toBe(false);
    await press("거절 보내기");
    expect(write.mock.calls[0]?.[1]).toEqual({ action: "deny", promptId: "p-1", reason: "" });
  });

  it("러너에서 이미 처리했으면 그 이유를 보인다", async () => {
    await open(
      { kind: "run", run: permissionRun, tab: "question" },
      fakePort({ kind: "refused", reason: "resolved" }).port,
    );
    await press("거절");
    await press("거절 보내기");
    expect(document.body.textContent).toContain("러너에서 이미 처리한 요청이에요");
  });

  it("키보드가 오르면 허용 안내를 빼고 이유 칸은 그대로 둔다", async () => {
    const keyboard = fakeKeyboard();
    await open({ kind: "run", run: permissionRun, tab: "question" }, fakePort().port);
    await press("거절");
    const field = byLabel("거절 이유(선택)");
    await act(async () => {
      keyboard.show();
      await Promise.resolve();
    });
    expect(document.body.textContent).not.toContain("허용은 러너의 Orca에서 해요");
    expect(byLabel("거절 이유(선택)")).toBe(field);
  });
});

describe("지난 질문(GAN-38)", () => {
  const entries = () => [...document.body.querySelectorAll('[data-testid="history-entry"]')];
  const historyRow = () => document.body.querySelector('[data-testid="history-row"]');
  const settle = () =>
    act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

  it("줄이 종류 아이콘, 개수, 마지막 답을 보이고, 누르면 3개와 N개 더 보기로 펼친다", async () => {
    await open(
      { kind: "run", run: questionRun, tab: "question" },
      historyPort({ kind: "ok", value: demoInputHistory() }).port,
    );
    await settle();
    expect(historyRow()?.textContent).toBe("지난 질문 6✎ runs-on 만 맞춰 주세요");
    expect(historyRow()?.getAttribute("aria-expanded")).toBe("false");
    expect(historyRow()?.querySelector('[data-testid="kind-icon-question"]')).not.toBeNull();
    expect(entries()).toHaveLength(0);
    await press("지난 질문 6개, 마지막 답 ✎ runs-on 만 맞춰 주세요");
    expect(historyRow()?.getAttribute("aria-expanded")).toBe("true");
    expect(entries()).toHaveLength(3);
    expect(entries()[1]?.textContent).toBe(
      "rm -rf .turbo거절함 — 캐시는 지우지 말아 주세요Permission · 12분 전",
    );
    await press("3개 더 보기");
    expect(entries()).toHaveLength(6);
    expect(byLabel("3개 더 보기")).toBeNull();
  });

  it("말풍선은 거절·고쳐 주세요가 빨강, 확인했어요가 청록이고 직접 쓴 답에 ✎를 붙인다", async () => {
    await open(
      { kind: "run", run: failedRun, tab: "question" },
      historyPort({ kind: "ok", value: demoInputHistory() }).port,
    );
    await settle();
    await press("2개 더 보기");
    const tones = entries().map(
      (entry) =>
        entry.querySelector('[data-testid^="answer-bubble-"]')?.getAttribute("data-testid") ?? "",
    );
    expect(tones).toEqual([
      "answer-bubble-neutral",
      "answer-bubble-problem",
      "answer-bubble-problem",
      "answer-bubble-neutral",
      "answer-bubble-check",
      "answer-bubble-neutral",
    ]);
    const text = entries().map((entry) => entry.textContent);
    expect(text[0]).toContain("✎ runs-on 만 맞춰 주세요");
    expect(text[2]).toContain("고쳐 주세요 — 로그인 버튼이 안 보여요");
    expect(text[3]).toContain("러너에서 허용됨");
    expect(text[5]).toContain("4개로 나누기 — 느린 파일부터 나눠 주세요");
  });

  it("기다리는 입력이 없는 끝난 런은 처음부터 4개를 펼쳐 보인다", async () => {
    await open(
      { kind: "run", run: failedRun, tab: "question" },
      historyPort({ kind: "ok", value: demoInputHistory() }).port,
    );
    await settle();
    expect(historyRow()?.getAttribute("aria-expanded")).toBe("true");
    expect(historyRow()?.textContent).toBe("지난 질문 6접기");
    expect(entries()).toHaveLength(4);
    expect(byLabel("2개 더 보기")).not.toBeNull();
    expect(document.body.textContent).not.toContain("질문 없이 끝났어요");
  });

  it("지원 안 함이거나 항목이 없으면 줄을 숨긴다", async () => {
    await open(
      { kind: "run", run: questionRun, tab: "question" },
      historyPort({ kind: "unsupported" }).port,
    );
    await settle();
    expect(historyRow()).toBeNull();
    for (const unmount of mounted.splice(0)) unmount();
    await open(
      { kind: "run", run: failedRun, tab: "question" },
      historyPort({ kind: "ok", value: [] }).port,
    );
    await settle();
    expect(historyRow()).toBeNull();
    expect(document.body.textContent).toContain("질문 없이 끝났어요");
  });

  it("읽지 못하면 문구와 다시 시도를 두고, 누르면 다시 읽는다", async () => {
    const world = historyPort({ kind: "unavailable" });
    await open({ kind: "run", run: questionRun, tab: "question" }, world.port);
    await settle();
    expect(document.body.querySelector('[data-testid="history-failed"]')?.textContent).toBe(
      "지난 질문을 불러오지 못했어요다시 시도",
    );
    world.inputHistory.mockResolvedValue({ kind: "ok", value: demoInputHistory() });
    await press("다시 시도");
    await settle();
    expect(world.inputHistory).toHaveBeenCalledTimes(2);
    expect(historyRow()).not.toBeNull();
  });

  it("질문 탭을 열 때 런 하나만 읽고, 런 상태가 바뀔 때 다시 읽는다", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const moved: AppRunDetail = { ...demoRunDetail(questionRun), state: "running", input: null };
      const world = historyPort({ kind: "ok", value: demoInputHistory() });
      const detail = vi
        .fn<RunPort["detail"]>()
        .mockResolvedValueOnce({ kind: "ok", value: demoRunDetail(questionRun) })
        .mockResolvedValue({ kind: "ok", value: moved });
      await open({ kind: "run", run: questionRun, tab: "run" }, { ...world.port, detail });
      await settle();
      expect(world.inputHistory).not.toHaveBeenCalled();
      await press("질문, 답을 기다려요");
      await settle();
      expect(world.inputHistory).toHaveBeenCalledExactlyOnceWith(questionRun);
      const justAnswered = {
        kind: "question" as const,
        id: "q-1",
        title: "어느 쪽으로 할까요?",
        choices: ["왼쪽", "오른쪽"],
        picked: "왼쪽",
        written: null,
        note: null,
        handledAt: "2026-12-04T00:00:00.000Z",
        handledAgoMs: 0,
      };
      world.inputHistory.mockResolvedValue({
        kind: "ok",
        value: [justAnswered, ...demoInputHistory()],
      });
      await press("왼쪽");
      await advance(5_000);
      await settle();
      expect(world.inputHistory).toHaveBeenCalledTimes(2);
      expect(sentStatus()).toBe("보낸 답왼쪽전달됐어요");
      expect(historyRow()?.textContent).toBe("지난 질문 6접기");
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("취소 확인 시트", () => {
  it("확인을 눌러야 취소를 보낸다", async () => {
    const { port, write } = fakePort();
    await open({ kind: "cancel", run: questionRun }, port);
    expect(document.body.textContent).toContain("이 런을 취소할까요?");
    expect(write).not.toHaveBeenCalled();
    await press("런 취소하기");
    expect(write.mock.calls[0]?.[1]).toEqual({ action: "cancel" });
  });

  it("취소에 성공하면 「런을 취소했어요」를 화면 읽기로 알린다", async () => {
    const announce = vi.spyOn(AccessibilityInfo, "announceForAccessibility");
    await open({ kind: "cancel", run: questionRun }, fakePort().port);
    await press("런 취소하기");
    expect(announce).toHaveBeenCalledWith("런을 취소했어요");
  });

  it("이미 끝난 런이면 그 이유를 보인다", async () => {
    await open(
      { kind: "cancel", run: questionRun },
      fakePort({ kind: "refused", reason: "already-ended" }).port,
    );
    await press("런 취소하기");
    expect(document.body.textContent).toContain("이미 끝난 런이에요.");
  });
});

describe("런 시트 세그먼트", () => {
  const tabs = () =>
    [...document.body.querySelectorAll('[role="tab"]')].map((tab) =>
      tab.getAttribute("aria-label"),
    );

  it("런 시트 하나에 런·질문·PR 글자 세그먼트를 두고 닫기나 ✕가 없다", async () => {
    await open({ kind: "run", run: failedRun, tab: "run" }, fakePort().port);
    expect(tabs()).toEqual(["런", "질문", "PR, PR에 문제가 있어요"]);
    const sheet = document.body.querySelector('[data-testid="sheet"]');
    expect(sheet?.querySelector('[aria-label="닫기"]')).toBeNull();
    expect(sheet?.textContent).not.toContain("✕");
    expect(sheet?.textContent).toContain("ACME-1");
    expect(sheet?.textContent).toContain("결제 재시도");
    expect(sheet?.querySelector('[data-testid="pill-failed"]')).not.toBeNull();
  });

  it("Queued 런은 「런」만 있다", async () => {
    const queued: DashboardRun = {
      ...base,
      state: "queued",
      todoTag: null,
      queuedReason: { kind: "starting" },
    };
    await open({ kind: "run", run: queued, tab: "question" }, fakePort().port);
    expect(tabs()).toEqual(["런"]);
    expect(document.body.querySelector('[role="tab"]')?.getAttribute("aria-selected")).toBe("true");
  });

  it("기다리는 입력이 있으면 「질문」 옆에 점을 달고, 보내면 끈다", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      await open({ kind: "run", run: checkRun, tab: "run" }, fakePort().port);
      expect(tabs()).toEqual(["런", "질문, Human Check를 기다려요", "PR"]);
      expect(document.body.querySelector('[data-testid="segment-dot-check"]')).not.toBeNull();
      await press("질문, Human Check를 기다려요");
      await press("확인했어요");
      expect(document.body.querySelector('[data-testid="segment-dot-check"]')).not.toBeNull();
      await advance(5_000);
      expect(document.body.querySelector('[data-testid="segment-dot-check"]')).toBeNull();
      expect(tabs()).toEqual(["런", "질문", "PR"]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("질문과 Permission 은 보라 점이다", async () => {
    await open({ kind: "run", run: permissionRun, tab: "run" }, fakePort().port);
    expect(document.body.querySelector('[data-testid="segment-dot-answer"]')).not.toBeNull();
    expect(tabs()).toContain("질문, 답을 기다려요");
  });
});

describe("「런」 탭", () => {
  const failedDetail: AppRunDetail = {
    ...demoRunDetail(failedRun),
    summary: {
      outcome: "failed",
      agentResult: "reported-failure",
      report: "시험이 실패했어요",
      startError: null,
    },
    executionMs: 62 * 60_000,
    trackerProject: "Payments",
    availableControl: null,
  };
  const order = (...testIds: string[]) => {
    const body = document.body.querySelector('[data-testid="sheet-body"]');
    const all = [...(body?.querySelectorAll("[data-testid]") ?? [])].map((node) =>
      node.getAttribute("data-testid"),
    );
    return testIds.map((id) => all.indexOf(id));
  };

  it("맨 위 Linear 카드, 러너·에이전트·일한 시간, 에이전트 결과, 빈 공간, 런 제어 순이고 지금·티켓 줄은 없다", async () => {
    await open(
      { kind: "run", run: failedRun, tab: "run" },
      fakePort({ kind: "sent" }, failedDetail).port,
    );
    const card = document.body.querySelector('[data-testid="link-card-linear"]');
    expect(card?.getAttribute("role")).toBe("link");
    expect(card?.getAttribute("aria-label")).toBe("Linear에서 ACME-1 열기");
    expect(card?.textContent).toBe("ACME-1Linear · Payments열기 ↗");
    const cells = document.body.querySelector('[data-testid="fact-cells"]');
    expect(cells?.textContent).toContain("러너acme-runner");
    expect(cells?.textContent).toContain("에이전트");
    expect(cells?.textContent).toContain("일한 시간");
    const rows = [...document.body.querySelectorAll('[data-testid="definition-row"]')].map(
      (row) => row.textContent,
    );
    expect(rows).toEqual(["에이전트 결과완료 보고(실패)"]);
    const positions = order("link-card-linear", "fact-cells", "definition-row", "sheet-spacer");
    expect(positions.every((position) => position >= 0)).toBe(true);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
    const spacer = document.body.querySelector('[data-testid="sheet-spacer"]');
    expect(spacer?.nextElementSibling?.textContent).toContain("다시 맡기기");
    const text = document.body.textContent ?? "";
    for (const hidden of [
      "지금",
      "티켓",
      "처리할 일",
      "요약",
      "시험이 실패했어요",
      "PR #7",
      "런 상세 보기",
      "타임라인",
    ]) {
      expect(text).not.toContain(hidden);
    }
    expect(byLabel("답하기")).toBeNull();
  });

  it("새 필드가 없는 옛 서버 응답이면 일한 시간 칸을 숨기고 카드에 Linear만 쓴다", async () => {
    const { executionMs, trackerProject, availableControl, ...older } = failedDetail;
    expect([executionMs, trackerProject, availableControl]).toEqual([
      62 * 60_000,
      "Payments",
      null,
    ]);
    await open({ kind: "run", run: failedRun, tab: "run" }, fakePort({ kind: "sent" }, older).port);
    const cells = document.body.querySelector('[data-testid="fact-cells"]');
    expect(cells?.textContent).toContain("러너");
    expect(cells?.textContent).not.toContain("일한 시간");
    expect(document.body.querySelector('[data-testid="link-card-linear"]')?.textContent).toBe(
      "ACME-1Linear열기 ↗",
    );
  });

  it("다시 맡기기는 다시 맡기기 시트를 연다", async () => {
    await open(
      { kind: "run", run: failedRun, tab: "run" },
      fakePort({ kind: "sent" }, failedDetail).port,
    );
    await press("다시 맡기기");
    expect(document.body.textContent).toContain("다시 맡길까요?");
  });

  it("다시 맡기기에 성공하면 「다시 맡겼어요」를 화면 읽기로 알린다", async () => {
    const announce = vi.spyOn(AccessibilityInfo, "announceForAccessibility");
    await open({ kind: "retry", run: failedRun }, fakePort({ kind: "sent" }, failedDetail).port);
    await press("다시 맡기기");
    expect(announce).toHaveBeenCalledWith("다시 맡겼어요");
  });

  it("진행 중인 런은 런 취소를 두고, 누르면 취소 확인 시트를 연다", async () => {
    await open({ kind: "run", run: checkRun, tab: "run" }, fakePort().port);
    const rows = [...document.body.querySelectorAll('[data-testid="definition-row"]')];
    expect(rows.map((row) => row.textContent)).toEqual(["에이전트 결과아직 없어요"]);
    await press("런 취소");
    expect(document.body.textContent).toContain("이 런을 취소할까요?");
  });

  it("재개할 수 있는 런은 재개하기로 resume을 보낸다", async () => {
    const paused: DashboardRun = {
      ...base,
      state: "paused",
      todoTag: null,
      pausedMs: null,
      pauseSource: "operator",
    };
    const detail: AppRunDetail = { ...demoRunDetail(paused), availableControl: "resume" };
    const { port, write } = fakePort({ kind: "sent" }, detail);
    await open({ kind: "run", run: paused, tab: "run" }, port);
    expect(document.body.textContent).not.toContain("지금");
    await press("재개하기");
    expect(write.mock.calls[0]?.[1]).toEqual({ action: "resume" });
  });

  it("런 제어는 재개·다시 맡기기·확인했어요·런 취소 순이다", async () => {
    const failed: DashboardRun = { ...failedRun, todoCleared: null };
    const detail: AppRunDetail = {
      ...failedDetail,
      state: "paused",
      availableControl: "resume",
    };
    await open({ kind: "run", run: failed, tab: "run" }, fakePort({ kind: "sent" }, detail).port);
    const spacer = document.body.querySelector('[data-testid="sheet-spacer"]');
    const controls = [
      ...(spacer?.nextElementSibling?.querySelectorAll('[role="button"]') ?? []),
    ].map((button) => button.getAttribute("aria-label"));
    expect(controls).toEqual(["재개하기", "다시 맡기기", "확인했어요", "런 취소"]);
  });

  it("To do 의 Failed 런만 확인했어요를 두고, 누르면 To do 빼기를 보낸다", async () => {
    const announce = vi.spyOn(AccessibilityInfo, "announceForAccessibility");
    const failed: DashboardRun = { ...failedRun, todoCleared: null };
    const { port, write } = fakePort({ kind: "sent" }, failedDetail);
    await open({ kind: "run", run: failed, tab: "run" }, port);
    await press("확인했어요");
    expect(write.mock.calls.map(([, request]) => request)).toEqual([{ action: "clear-todo" }]);
    expect(announce).toHaveBeenCalledWith("To do에서 뺐어요");
    expect(byLabel("확인했어요")).toBeNull();
    for (const unmount of mounted.splice(0)) unmount();
    await open({ kind: "run", run: failedRun, tab: "run" }, fakePort().port);
    expect(byLabel("확인했어요")).toBeNull();
  });
});

describe("시트 높이", () => {
  it("세 탭 모두 화면의 85%로 같은 높이를 쓰고 머리와 탭 줄은 스크롤 밖에 둔다", async () => {
    await open({ kind: "run", run: failedRun, tab: "run" }, fakePort().port);
    const heights: string[] = [];
    for (const tab of ["런", "질문", "PR, PR에 문제가 있어요"]) {
      await press(tab);
      const sheet = document.body.querySelector('[data-testid="sheet"]');
      if (!(sheet instanceof HTMLElement)) throw new Error("sheet not found");
      heights.push(getComputedStyle(sheet).height);
      const head = sheet.querySelector('[data-testid="sheet-head"]');
      expect(head?.querySelector('[data-testid="segmented"]')).not.toBeNull();
      expect(head?.closest('[data-testid="sheet-body"]')).toBeNull();
    }
    expect(heights).toEqual(["85%", "85%", "85%"]);
  });

  it("빈 탭의 빈 상태 문구는 남은 높이의 가운데에 둔다", async () => {
    await open({ kind: "run", run: checkRun, tab: "pr" }, fakePort().port);
    const empty = document.body.querySelector('[data-testid="sheet-empty"]');
    if (!(empty instanceof HTMLElement)) throw new Error("sheet-empty not found");
    expect(getComputedStyle(empty).justifyContent).toBe("center");
    expect(getComputedStyle(empty).alignItems).toBe("center");
    expect(getComputedStyle(empty).flexGrow).toBe("1");
  });
});

describe("iOS 시스템 시트(GAN-64)", () => {
  onIos();

  it("런 시트는 중간·큰 높이로 중간에서 열고, 탭을 바꿔도 고른 높이를 지닌다", async () => {
    await open({ kind: "run", run: failedRun, tab: "run" }, fakePort().port);
    expect(systemSheet().fitToContents).toBe(false);
    expect(systemSheet().detents).toEqual(["medium", "large"]);
    expect(systemSheet().selection).toBe("medium");
    await act(async () => {
      systemSheet().selectDetent("large");
      await Promise.resolve();
    });
    for (const tab of ["질문", "PR, PR에 문제가 있어요", "런"]) {
      await press(tab);
      expect(systemSheet().selection).toBe("large");
    }
  });

  it("런 취소 확인은 내용 높이로 연다", async () => {
    await open({ kind: "cancel", run: questionRun }, fakePort().port);
    expect(systemSheet().fitToContents).toBe(true);
    expect(systemSheet().detents).toBeNull();
    expect(document.body.textContent).toContain("이 런을 취소할까요?");
  });

  it("시스템 쪽 닫힘이 onClose를 부른다", async () => {
    const { onClose } = await open({ kind: "run", run: failedRun, tab: "run" }, fakePort().port);
    await act(async () => {
      systemSheet().startSystemClose();
      await Promise.resolve();
    });
    expect(onClose).not.toHaveBeenCalled();
    await act(async () => {
      systemSheet().finishDismiss();
      await Promise.resolve();
    });
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("런 시트 위의 취소 확인은 바깥 시트 내용 안에 중첩해 연다", async () => {
    await open({ kind: "run", run: questionRun, tab: "run" }, fakePort().port);
    expect(systemSheets()).toBe(1);
    await press("런 취소");
    expect(systemSheets()).toBe(2);
    const [outer, inner] = document.body.querySelectorAll('[data-testid="system-sheet"]');
    expect(inner !== undefined && outer?.contains(inner)).toBe(true);
    expect(systemSheet().fitToContents).toBe(true);
  });

  it("답을 쓰는 중 키보드가 오르면 큰 높이로 올려 보내기 줄을 키보드 위에 둔다", async () => {
    const keyboard = fakeKeyboard();
    await open({ kind: "run", run: questionRun, tab: "question" }, fakePort().port);
    await press("다르게 답하기");
    await act(async () => {
      keyboard.emit("keyboardWillShow");
      await Promise.resolve();
    });
    expect(systemSheet().selection).toBe("large");
    expect(document.body.querySelector('[data-testid="sheet-footer"]')).not.toBeNull();
    await act(async () => {
      keyboard.emit("keyboardWillHide");
      await Promise.resolve();
    });
    expect(systemSheet().selection).toBe("medium");
  });
});

describe("「PR」 탭", () => {
  const prDetail = (patch: Partial<AppRunDetail>): AppRunDetail => ({
    ...demoRunDetail(failedRun),
    ...patch,
  });
  const pr = (patch: Partial<NonNullable<AppRunDetail["pullRequest"]>>) => ({
    displayId: "#7",
    url: "https://example.com/pull/7",
    ci: "success" as const,
    problems: [],
    state: "open" as const,
    stateSince: null,
    merge: null,
    ...patch,
  });
  const openDetail = async (detail: AppRunDetail) => {
    await open({ kind: "run", run: failedRun, tab: "pr" }, fakePort({ kind: "sent" }, detail).port);
    return document.body.textContent ?? "";
  };
  const chips = (tone: string) =>
    Array.from(document.body.querySelectorAll(`[data-testid="chip-${tone}"]`)).map(
      (chip) => chip.textContent,
    );
  const checks = () =>
    [...document.body.querySelectorAll('[data-testid^="check-"][aria-label]')].map((row) => [
      row.getAttribute("aria-label"),
      row.querySelector('[data-testid^="check-mark-"]')?.getAttribute("data-testid"),
    ]);

  it("PR #N 제목, 상태 알약, CI·충돌·머지 줄, 그리고 GitHub에서 열기를 둔다", async () => {
    const openURL = vi.spyOn(Linking, "openURL").mockResolvedValue(undefined);
    await openDetail(prDetail({ pullRequest: pr({}) }));
    const title = document.body.querySelector('[data-testid="pr-title"]');
    expect(title?.textContent).toBe("PR #7열림");
    expect(chips("progress")).toEqual(["열림"]);
    expect(checks()).toEqual([
      ["CI, 통과했어요", "check-mark-ok"],
      ["충돌, 없어요", "check-mark-ok"],
      ["머지, 아직 못 해요", "check-mark-none"],
    ]);
    expect(byLabel("GitHub에서 열기")?.getAttribute("role")).toBe("button");
    expect(byLabel("머지")).toBeNull();
    await press("GitHub에서 열기");
    expect(openURL).toHaveBeenCalledWith("https://example.com/pull/7");
  });

  it("PR 문제가 있으면 빨간 알약과 ✕ 줄로 보인다", async () => {
    await openDetail(
      prDetail({
        pullRequest: pr({
          ci: "failure",
          problems: [{ kind: "ci-failed" }, { kind: "conflict" }],
        }),
      }),
    );
    expect(chips("problem")).toEqual(["열림"]);
    expect(checks()).toEqual([
      ["CI, 실패했어요", "check-mark-bad"],
      ["충돌, 있어요", "check-mark-bad"],
      ["머지, 아직 못 해요", "check-mark-none"],
    ]);
  });

  it("CI가 도는 중이면 회색 점이다", async () => {
    await openDetail(prDetail({ pullRequest: pr({ ci: "pending" }) }));
    expect(checks()[0]).toEqual(["CI, 도는 중", "check-mark-none"]);
  });

  it("머지된 PR은 머지됨 알약과 머지됐어요 줄이다", async () => {
    await openDetail(prDetail({ pullRequest: pr({ state: "merged" }) }));
    expect(chips("merged")).toEqual(["머지됨"]);
    expect(checks()[2]).toEqual(["머지, 머지됐어요", "check-mark-ok"]);
  });

  it("닫힌 PR은 무채색 닫힘이다", async () => {
    await openDetail(prDetail({ pullRequest: pr({ state: "closed" }) }));
    expect(chips("neutral")).toEqual(["닫힘"]);
    expect(checks()[2]).toEqual(["머지, 닫혀서 못 해요", "check-mark-none"]);
  });

  it("계약 1 서버처럼 상태가 없으면 상태 알약을 뺀다", async () => {
    await openDetail(prDetail({ pullRequest: pr({ state: null }) }));
    expect(document.body.querySelector('[data-testid="pr-title"]')?.textContent).toBe("PR #7");
  });

  it("PR 주소가 웹 주소가 아니면 GitHub에서 열기를 두지 않는다", async () => {
    await openDetail(prDetail({ pullRequest: pr({ url: "javascript:alert(1)" }) }));
    expect(byLabel("GitHub에서 열기")).toBeNull();
  });

  it("PR이 없으면 아직 PR이 없다고 말한다", async () => {
    await open({ kind: "run", run: checkRun, tab: "pr" }, fakePort().port);
    expect(document.body.textContent).toContain("아직 PR이 없어요");
    expect(document.body.textContent).toContain("에이전트가 PR을 만들면 여기에 보여요");
  });

  it("PR을 읽지 못하면 PR 못 읽음 칩 다음 줄에 러너·서버 계정 진단을 보인다", async () => {
    const text = await openDetail(
      prDetail({
        pullRequest: null,
        prReadError: "no-access",
        prReadDiagnosis: {
          kind: "different",
          runner: "acme-runner",
          runnerLogin: "acme-dev",
          server: { kind: "gh", logins: ["acme-bot", "acme-ci"] },
        },
      }),
    );
    expect(chips("problem")).toEqual(["PR 못 읽음"]);
    expect(text).toContain(
      "러너(acme-runner)는 acme-dev, 서버는 acme-bot, acme-ci 계정으로 읽어요. 서버 계정이 이 저장소를 볼 수 없어요.",
    );
    expect(text).not.toContain("아직 PR이 없어요");
  });

  it("붙여 넣은 토큰과 러너 계정을 모르는 경우의 진단 문장을 보인다", async () => {
    const text = await openDetail(
      prDetail({
        prReadError: "no-access",
        prReadDiagnosis: {
          kind: "runner-unknown",
          runner: "acme-runner",
          server: { kind: "token" },
        },
      }),
    );
    expect(text).toContain(
      "서버는 붙여 넣은 토큰으로 읽어요. 러너(acme-runner)의 gh 계정을 아직 몰라 토큰과 견줘 보지 못했어요.",
    );
  });

  it("진단이 없거나 모르는 진단이면 읽지 못한 이유를 보인다", async () => {
    const text = await openDetail(
      prDetail({ prReadError: "other", prReadDiagnosis: { kind: "unknown" } }),
    );
    expect(text).toContain("GitHub에서 PR을 읽지 못했어요");
    expect(text).not.toContain("러너(");
  });
});

describe("「PR」 탭 이름의 점", () => {
  it("CI 실패나 충돌이 있으면 PR 탭 이름 옆에 빨간 점을 단다", async () => {
    await open({ kind: "run", run: failedRun, tab: "run" }, fakePort().port);
    expect(byLabel("PR, PR에 문제가 있어요")?.getAttribute("role")).toBe("tab");
    expect(document.body.querySelector('[data-testid="segment-dot-problem"]')).not.toBeNull();
  });

  it("PR 문제가 없거나 머지된 PR이면 점이 없다", async () => {
    const clean = demoRunDetail({
      ...failedRun,
      pullRequest: { ...failedRun.pullRequest!, problems: [{ kind: "behind", commits: 2 }] },
    });
    await open({ kind: "run", run: failedRun, tab: "run" }, fakePort({ kind: "sent" }, clean).port);
    expect(document.body.querySelector('[data-testid="segment-dot-problem"]')).toBeNull();
    for (const unmount of mounted.splice(0)) unmount();
    const merged: AppRunDetail = {
      ...demoRunDetail(failedRun),
      pullRequest: {
        displayId: "#7",
        url: "https://example.com/pull/7",
        ci: "failure",
        problems: [{ kind: "ci-failed" }],
        state: "merged",
        stateSince: null,
        merge: null,
      },
    };
    await open(
      { kind: "run", run: failedRun, tab: "run" },
      fakePort({ kind: "sent" }, merged).port,
    );
    expect(document.body.querySelector('[data-testid="segment-dot-problem"]')).toBeNull();
  });
});

describe("런 상세 머지 버튼", () => {
  const merge = {
    methods: ["squash", "merge"] as Array<"squash" | "merge" | "rebase">,
    defaultMethod: "squash" as const,
    blocked: null,
    noPermission: false,
    headCommit: "head-sha",
  };
  type Merge = NonNullable<NonNullable<AppRunDetail["pullRequest"]>["merge"]>;
  const withMerge = (
    patch: Partial<Merge> | null,
    over: Partial<AppRunDetail> = {},
    state: "open" | "merged" | "closed" = "open",
  ): AppRunDetail => ({
    ...demoRunDetail(failedRun),
    pullRequest: {
      displayId: "#7",
      url: "https://example.com/pull/7",
      ci: "success",
      problems: [],
      state,
      stateSince: null,
      merge: patch === null ? null : { ...merge, ...patch },
    },
    ...over,
  });
  const openWith = async (detail: AppRunDetail, outcome: RunWriteOutcome = { kind: "sent" }) => {
    const fake = fakePort(outcome, detail);
    const detailSpy = vi.spyOn(fake.port, "detail");
    await open({ kind: "run", run: failedRun, tab: "pr" }, fake.port);
    return { ...fake, detailSpy };
  };
  const text = () => document.body.textContent ?? "";

  it("열린 PR 상자에 레포 기본 방식의 분할 버튼을 두고 누르면 본 head 로 바로 머지한다", async () => {
    const { write, detailSpy } = await openWith(withMerge({}));
    const group = byLabel("머지");
    expect(group?.getAttribute("role")).toBe("group");
    expect(byLabel("머지 방식 바꾸기")).not.toBeNull();
    expect(isDisabled("Squash 머지")).toBe(false);
    await press("Squash 머지");
    expect(write.mock.calls[0]?.[1]).toEqual({
      action: "merge",
      method: "squash",
      expectedHead: "head-sha",
    });
    expect(text()).toContain("PR을 머지했어요");
    expect(detailSpy).toHaveBeenCalledTimes(2);
  });

  it("머지하면 PR 제목 바로 위에 머지했다고 말하고 머지 버튼을 치운다", async () => {
    await openWith(withMerge({}));
    await press("Squash 머지");
    const done = Array.from(document.body.querySelectorAll("div")).find(
      (node) => node.textContent === "PR을 머지했어요",
    );
    const title = document.body.querySelector('[data-testid="pr-title"]');
    expect(done?.nextElementSibling).toBe(title);
    expect(byLabel("머지")).toBeNull();
    expect(byLabel("머지, 머지됐어요")).not.toBeNull();
  });

  it("머지 버튼은 빈 공간 아래, GitHub에서 열기 위에 둔다", async () => {
    await openWith(withMerge({}));
    const spacer = document.body.querySelector('[data-testid="sheet-spacer"]');
    const merge = spacer?.nextElementSibling;
    expect(merge?.querySelector('[aria-label="머지"]')).not.toBeNull();
    expect(merge?.nextElementSibling?.getAttribute("aria-label")).toBe("GitHub에서 열기");
    expect(byLabel("머지, 할 수 있어요")).not.toBeNull();
  });

  it("그사이 head 가 바뀌어 거절되면 런 상세를 다시 읽어 새 head 로 다시 머지할 수 있다", async () => {
    const details = [withMerge({}), withMerge({ headCommit: "new-head" })];
    const write = vi
      .fn<(run: DashboardRun, next: RunWrite) => Promise<RunWriteOutcome>>()
      .mockResolvedValueOnce({ kind: "refused", reason: "head-changed" })
      .mockResolvedValueOnce({ kind: "sent" });
    const port: RunPort = {
      detail: () => Promise.resolve({ kind: "ok", value: details.shift() ?? withMerge({}) }),
      ticketLink: () => Promise.resolve({ kind: "demo" }),
      inputHistory: () => Promise.resolve({ kind: "demo" }),
      write,
    };
    await open({ kind: "run", run: failedRun, tab: "pr" }, port);
    await press("Squash 머지");
    await act(async () => {
      await Promise.resolve();
    });
    expect(text()).toContain("PR에 새 커밋이 올라왔어요");
    expect(isDisabled("Squash 머지")).toBe(false);
    await press("Squash 머지");
    expect(write.mock.calls[1]?.[1]).toMatchObject({ expectedHead: "new-head" });
  });

  it("방식을 고르면 버튼 이름을 바꾸고 바뀐 방식을 소리로 알린다", async () => {
    const announce = vi.spyOn(AccessibilityInfo, "announceForAccessibility");
    await openWith(withMerge({}));
    await press("머지 방식 바꾸기");
    await press("Merge commit");
    expect(announce).toHaveBeenCalledWith("Merge commit 머지로 바꿨어요");
    expect(byLabel("Merge commit 머지")).not.toBeNull();
    announce.mockRestore();
  });

  it("⌄ 로 레포가 허용한 방식만 골라 그 방식으로 머지한다", async () => {
    const { write } = await openWith(withMerge({}));
    await press("머지 방식 바꾸기");
    expect(byLabel("Squash 머지")?.getAttribute("role")).toBe("button");
    expect(byLabel("Rebase")).toBeNull();
    await press("Merge commit");
    await press("Merge commit 머지");
    expect(write.mock.calls[0]?.[1]).toMatchObject({ method: "merge" });
  });

  it("레포가 허용한 방식이 하나면 ⌄ 칸 없이 버튼 하나다", async () => {
    await openWith(withMerge({ methods: ["squash"] }));
    expect(byLabel("Squash 머지")).not.toBeNull();
    expect(byLabel("머지 방식 바꾸기")).toBeNull();
    expect(document.body.querySelector('[data-testid="split-divider"]')).toBeNull();
  });

  it.each([
    ["conflict", "충돌이 있어 머지할 수 없어요"],
    ["behind", "base를 받아야 머지할 수 있어요"],
    ["rules", "보호 규칙이 머지를 막고 있어요"],
    ["draft", "Draft PR이라 머지할 수 없어요"],
    ["unknown", "GitHub이 머지를 막고 있어요"],
  ] as const)("막힌 PR(%s)은 머지 버튼 없이 이유를 보인다", async (blocked, reason) => {
    await openWith(withMerge({ blocked }));
    expect(byLabel("머지")).toBeNull();
    expect(byLabel("머지, 아직 못 해요")).not.toBeNull();
    expect(text()).toContain(reason);
  });

  it("토큰에 머지 권한이 없으면 머지 버튼 없이 권한 거절을 보인다", async () => {
    await openWith(withMerge({ noPermission: true }));
    expect(byLabel("머지")).toBeNull();
    expect(text()).toContain("토큰에 머지 권한이 없어요");
  });

  it("기다리는 Human Check 가 있으면 머지하면 확인했어요로 답한다고 알린다", async () => {
    const hint = '머지하면 기다리는 Human Check에 "확인했어요"로 답해요';
    await openWith(
      withMerge(
        {},
        { input: { kind: "human-check", questionId: "q", body: "확인", answered: false } },
      ),
    );
    expect(text()).toContain(hint);
  });

  it("기다리는 Human Check 가 없으면 안내를 보이지 않는다", async () => {
    await openWith(withMerge({}));
    expect(text()).not.toContain("Human Check");
  });

  it("레포 규칙이 막으면 GitHub 이 준 이유를 알리고 머지됐다고 하지 않는다", async () => {
    await openWith(withMerge({}), {
      kind: "refused",
      reason: "blocked",
      message: "Review required",
    });
    await press("Squash 머지");
    expect(text()).toContain("레포 규칙이 머지를 막았어요: Review required");
    expect(text()).not.toContain("PR을 머지했어요");
  });

  it("그사이 head 가 바뀌면 다시 확인하라고 알린다", async () => {
    await openWith(withMerge({}), { kind: "refused", reason: "head-changed" });
    await press("Squash 머지");
    expect(text()).toContain("PR에 새 커밋이 올라왔어요");
  });

  it("데모 모드에서는 보내지 않는다고 알린다", async () => {
    await open(
      { kind: "run", run: failedRun, tab: "pr" },
      { ...demoRunPort, detail: () => Promise.resolve({ kind: "ok", value: withMerge({}) }) },
    );
    await press("Squash 머지");
    expect(text()).toContain("데모 모드에서는 보내지 않아요");
    expect(text()).not.toContain("PR을 머지했어요");
  });

  it("연결이 끊겨 쓰기를 막은 동안에는 버튼을 끈다", async () => {
    const fake = fakePort({ kind: "sent" }, withMerge({}));
    await open({ kind: "run", run: failedRun, tab: "pr" }, fake.port, true);
    expect(isDisabled("Squash 머지")).toBe(true);
  });

  it.each(["merged", "closed"] as const)("%s PR 에는 버튼이 없다", async (state) => {
    await openWith(withMerge({}, {}, state));
    expect(byLabel("머지")).toBeNull();
  });

  it("머지 정보가 없는 옛 서버 응답에는 버튼이 없다", async () => {
    await openWith(withMerge(null));
    expect(byLabel("머지")).toBeNull();
  });
});

describe("다시 맡기기 시트", () => {
  const withNextActions = (nextActions: AppRunDetail["nextActions"]): AppRunDetail => ({
    ...demoRunDetail(failedRun),
    nextActions,
  });
  const UNAVAILABLE = "같은 러너와 저장소로 맡길 수 없어요";

  it("확인을 눌러야 다시 맡긴다", async () => {
    const detail = withNextActions({ retry: "available", continue: "not-offered" });
    const { port, write } = fakePort({ kind: "sent" }, detail);
    const { onClose } = await open({ kind: "retry", run: failedRun }, port);
    expect(document.body.textContent).toContain("같은 저장소·러너·에이전트");
    expect(write).not.toHaveBeenCalled();
    await press("다시 맡기기");
    expect(write.mock.calls[0]?.[1]).toEqual({ action: "retry" });
    expect(onClose).toHaveBeenCalled();
  });

  it("맡길 수 없으면 버튼을 끄고 웹이나 데스크톱을 안내한다", async () => {
    const detail = withNextActions({ retry: "unavailable", continue: "not-offered" });
    const { port, write } = fakePort({ kind: "sent" }, detail);
    await open({ kind: "retry", run: failedRun }, port);
    expect(document.body.textContent).toContain(UNAVAILABLE);
    expect(document.body.textContent).toContain("웹이나 데스크톱에서 맡겨 주세요");
    expect(isDisabled("다시 맡기기")).toBe(true);
    await press("다시 맡기기");
    expect(write).not.toHaveBeenCalled();
  });

  it("서버가 맡길 수 없다고 거절하면 같은 안내를 보이고 버튼을 끈다", async () => {
    const detail = withNextActions({ retry: "available", continue: "not-offered" });
    const { port } = fakePort({ kind: "refused", reason: "cannot-assign" }, detail);
    await open({ kind: "retry", run: failedRun }, port);
    await press("다시 맡기기");
    expect(document.body.textContent).toContain(UNAVAILABLE);
    expect(isDisabled("다시 맡기기")).toBe(true);
  });

  it("이어서 맡기기는 서버가 허용할 때만 보인다", async () => {
    const hidden = withNextActions({ retry: "available", continue: "not-offered" });
    await open({ kind: "retry", run: failedRun }, fakePort({ kind: "sent" }, hidden).port);
    expect(byLabel("이어서 맡기기")).toBeNull();
    for (const unmount of mounted.splice(0)) unmount();
    const running = withNextActions({ retry: "available", continue: "agent-running" });
    await open({ kind: "retry", run: failedRun }, fakePort({ kind: "sent" }, running).port);
    expect(byLabel("이어서 맡기기")).toBeNull();
    expect(document.body.textContent).toContain("이전 에이전트가 멈춘 것을 확인하면");
  });

  it("이어서 맡기기는 말을 써야 보낼 수 있다", async () => {
    const detail = withNextActions({ retry: "available", continue: "available" });
    const { port, write } = fakePort({ kind: "sent" }, detail);
    await open({ kind: "retry", run: failedRun }, port);
    await press("이어서 맡기기");
    expect(document.body.textContent).toContain("이어서 맡길까요?");
    expect(isDisabled("이어서 맡기기")).toBe(true);
    await type("에이전트에게 할 말", "   ");
    expect(isDisabled("이어서 맡기기")).toBe(true);
    await press("이어서 맡기기");
    expect(write).not.toHaveBeenCalled();
    await type("에이전트에게 할 말", " 남은 시험을 고쳐 주세요 ");
    await press("이어서 맡기기");
    expect(write.mock.calls[0]?.[1]).toEqual({
      action: "continue",
      message: "남은 시험을 고쳐 주세요",
    });
  });
});

describe("런 탭의 Linear 카드", () => {
  const linear = "https://linear.app/acme/issue/ACME-1/title";

  it("카드 전체가 링크이고 트래커 주소를 그대로 연다", async () => {
    const openURL = vi.spyOn(Linking, "openURL").mockResolvedValue(undefined);
    const port: RunPort = {
      ...fakePort().port,
      ticketLink: () => Promise.resolve({ kind: "ok", value: linear }),
    };
    await open({ kind: "run", run: failedRun, tab: "run" }, port);
    const link = byLabel("Linear에서 ACME-1 열기");
    expect(link?.getAttribute("role")).toBe("link");
    expect(link?.getAttribute("data-testid")).toBe("link-card-linear");
    await press("Linear에서 ACME-1 열기");
    expect(openURL).toHaveBeenCalledExactlyOnceWith(linear);
    openURL.mockRestore();
  });

  it("상세를 읽지 못해도 티켓은 열 수 있다", async () => {
    const openURL = vi.spyOn(Linking, "openURL").mockResolvedValue(undefined);
    const port: RunPort = {
      ...fakePort().port,
      detail: () => Promise.resolve({ kind: "unavailable" }),
    };
    await open({ kind: "run", run: questionRun, tab: "run" }, port);
    await press("Linear에서 ACME-1 열기");
    expect(openURL).toHaveBeenCalledExactlyOnceWith("https://tracker.example.com/ACME-1");
    openURL.mockRestore();
  });

  it("주소를 읽지 못하면 다시 해 달라고 말하고, 웹 주소가 아니면 열지 않는다", async () => {
    const openURL = vi.spyOn(Linking, "openURL").mockResolvedValue(undefined);
    await open(
      { kind: "run", run: failedRun, tab: "run" },
      { ...fakePort().port, ticketLink: () => Promise.resolve({ kind: "unavailable" }) },
    );
    await press("Linear에서 ACME-1 열기");
    expect(document.body.textContent).toContain("Linear 티켓을 열지 못했어요");
    for (const unmount of mounted.splice(0)) unmount();
    await open(
      { kind: "run", run: failedRun, tab: "run" },
      {
        ...fakePort().port,
        ticketLink: () => Promise.resolve({ kind: "ok", value: "linear://x" }),
      },
    );
    await press("Linear에서 ACME-1 열기");
    expect(openURL).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain("Linear 티켓을 열지 못했어요");
    openURL.mockRestore();
  });

  it("데모에서는 데모라고 말한다", async () => {
    await open(
      { kind: "run", run: failedRun, tab: "run" },
      { ...fakePort().port, ticketLink: () => Promise.resolve({ kind: "demo" }) },
    );
    await press("Linear에서 ACME-1 열기");
    expect(document.body.textContent).toContain("데모");
  });
});

describe("응답을 잃은 쓰기", () => {
  function confirmingPort() {
    let finish: (outcome: RunWriteOutcome) => void = () => undefined;
    let confirm: () => void = () => undefined;
    const write = vi.fn<RunPort["write"]>((_run, _write, onConfirming) => {
      confirm = onConfirming ?? confirm;
      return new Promise((resolve) => {
        finish = resolve;
      });
    });
    const port: RunPort = {
      detail: (run) => Promise.resolve({ kind: "ok", value: demoRunDetail(run) }),
      ticketLink: () => Promise.resolve({ kind: "demo" }),
      inputHistory: () => Promise.resolve({ kind: "demo" }),
      write,
    };
    return {
      port,
      write,
      confirm: () => act(async () => confirm()),
      finish: (outcome: RunWriteOutcome) => act(async () => finish(outcome)),
    };
  }

  it("버튼 자리에 확인 중을 보이고 끝나면 시트를 닫는다", async () => {
    const world = confirmingPort();
    const { onClose } = await open({ kind: "cancel", run: questionRun }, world.port);
    await press("런 취소하기");
    await world.confirm();
    expect(isDisabled("보냈는지 확인 중이에요")).toBe(true);
    await world.finish({ kind: "sent" });
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("Human Check는 누른 버튼 자리에만 확인 중을 보인다", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const world = confirmingPort();
    await open({ kind: "run", run: checkRun, tab: "question" }, world.port);
    await press("확인했어요");
    await advance(5_000);
    vi.useRealTimers();
    await world.confirm();
    expect(byLabel("보냈는지 확인 중이에요")).not.toBeNull();
    expect(byLabel("확인했어요")).toBeNull();
    expect(byLabel("고쳐 주세요")).not.toBeNull();
  });

  it("확인하지 못하면 다시 보내지 못하게 하고, 다시 읽으면 결과를 확인하라고 안내한다", async () => {
    const world = confirmingPort();
    const { onClose, setDisabled } = await open({ kind: "cancel", run: questionRun }, world.port);
    await press("런 취소하기");
    await world.confirm();
    await setDisabled(true);
    await world.finish({ kind: "unconfirmed" });
    expect(document.body.textContent).toContain("보냈는지 확인하지 못했어요");
    expect(isDisabled("런 취소하기")).toBe(true);
    expect(onClose).not.toHaveBeenCalled();
    await setDisabled(false);
    expect(document.body.textContent).toContain("Dashboard를 다시 읽었으니 닫고 결과를");
    expect(isDisabled("런 취소하기")).toBe(true);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("다시 맡기기를 확인하지 못하면 이어서 맡기기로 넘어가지 못한다", async () => {
    const world = confirmingPort();
    await open({ kind: "retry", run: failedRun }, world.port);
    await press("다시 맡기기");
    await world.finish({ kind: "unconfirmed" });
    expect(isDisabled("이어서 맡기기")).toBe(true);
    expect(isDisabled("다시 맡기기")).toBe(true);
  });

  it("이어서 맡기기를 확인하지 못하면 뒤로 갔다 와도 잠금과 안내가 남는다", async () => {
    const world = confirmingPort();
    await open({ kind: "retry", run: failedRun }, world.port);
    await press("이어서 맡기기");
    await type("에이전트에게 할 말", "이어서 해 주세요");
    const send = document.body.querySelector(
      '[data-testid="sheet-footer"] [aria-label="이어서 맡기기"]',
    );
    await act(async () => {
      send?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      await Promise.resolve();
    });
    await world.finish({ kind: "unconfirmed" });
    await press("돌아가기");
    expect(document.body.textContent).toContain("보냈는지 확인하지 못했어요");
    expect(isDisabled("이어서 맡기기")).toBe(true);
    expect(isDisabled("다시 맡기기")).toBe(true);
  });

  it("서버가 분명히 거절하면 이유를 보이고 시트를 닫지 않는다", async () => {
    const world = confirmingPort();
    const { onClose } = await open({ kind: "cancel", run: questionRun }, world.port);
    await press("런 취소하기");
    await world.finish({ kind: "refused", reason: "already-ended" });
    expect(document.body.textContent).toContain("이미 끝난 런이에요");
    expect(world.write).toHaveBeenCalledOnce();
    expect(onClose).not.toHaveBeenCalled();
  });
});
