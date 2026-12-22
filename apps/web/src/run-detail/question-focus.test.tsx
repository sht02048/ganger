// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import type { Root } from "react-dom/client";
import { IntlProvider } from "use-intl";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { toQuestionId } from "@ganger/core";
import type { RunDetail, RunDetailPage } from "@ganger/app/run-detail/model";
import questionJson from "../../messages/ko/question.json" with { type: "json" };
import { appMessages, defaultLocale } from "../i18n";
import { DEFAULT_TIME_ZONE } from "@ganger/app/time-zone";
import { runMessages } from "./messages";
import { RunDetailScreen } from "./run-detail-screen";
import type { RunDetailScreenProps } from "./run-detail-screen";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
Object.assign(Element.prototype, { getAnimations: () => [] });
Object.assign(Element.prototype, { scrollIntoView: () => {} });
Object.assign(globalThis, {
  ResizeObserver: class {
    observe() {}
    disconnect() {}
  },
});

const resolved = () => Promise.resolve();

const waiting: RunDetail = {
  id: "run-1",
  now: "2026-11-23T00:10:00.000Z",
  ticketId: '["linear","ACME-11"]',
  ticketKey: "ACME-11",
  ticketTitle: "제목",
  trackerProject: "Web",
  workspace: { id: "ws", name: "Acme" },
  branch: "acme/acme-11",
  worktree: null,
  runner: null,
  agent: "claude",
  model: null,
  assignedAt: "2026-11-23T00:00:00.000Z",
  startedAt: "2026-11-23T00:00:00.000Z",
  endedAt: null,
  waitMs: 0,
  executionMs: null,
  status: {
    state: "waiting-for-input",
    inputSince: "2026-11-23T00:05:00.000Z",
    input: {
      kind: "question",
      questionId: "q-1",
      body: "계속할까요?",
      choices: [],
      answered: false,
    },
  },
  pullRequest: null,
  report: null,
  brief: null,
  startError: null,
  cancelPending: false,
  control: null,
  agentMessage: { accepting: true, latest: null },
  timeline: [{ kind: "assigned", side: "axis", at: "2026-11-23T00:00:00.000Z" }],
  exchangeCount: 0,
  log: { kind: "stored", lines: [] },
  otherRuns: [],
  continuedFrom: null,
  continuedBy: null,
  prHandedOver: false,
  continuePlace: null,
  continueOffer: null,
  lastAnswer: null,
  chain: { runs: [], executionMs: 0, exchangeCount: 0, pullRequest: null },
};

function answered(answer: string): RunDetail {
  if (waiting.status.state !== "waiting-for-input" || waiting.status.input.kind !== "question") {
    throw new Error("no question");
  }
  return {
    ...waiting,
    status: { ...waiting.status, input: { ...waiting.status.input, answered: true } },
    lastAnswer: { questionId: toQuestionId("q-1"), text: answer, sentAt: null },
  };
}

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function draw(page: RunDetailPage, onAnswer: RunDetailScreenProps["onAnswer"]) {
  act(() => {
    root.render(
      <IntlProvider
        locale={defaultLocale}
        messages={{ ...appMessages, ...runMessages }}
        timeZone={DEFAULT_TIME_ZONE}
      >
        <RunDetailScreen
          page={page}
          runsHref="/runs"
          runHref={(id) => `/runs/${id}`}
          runnerHref={(id) => `/runs?runner=${id}`}
          onAnswer={onAnswer}
          onHumanCheck={resolved}
          onDeny={resolved}
          onCancel={resolved}
          onRemoveWorktree={resolved}
          onContinue={resolved}
          onStopPreviousAgent={resolved}
          onControl={() => Promise.resolve("requested" as const)}
          onStartWithoutWaiting={resolved}
          onSendAgentMessage={() => Promise.resolve("requested" as const)}
          onRefreshLog={resolved}
        />
      </IntlProvider>,
    );
  });
}

function sendButton(): HTMLElement {
  const button = [...container.querySelectorAll("button")].find(
    (candidate) => candidate.textContent === questionJson.send,
  );
  if (button === undefined) throw new Error("no send button");
  return button;
}

async function sendWhilePending(): Promise<() => Promise<void>> {
  let finish = () => {};
  const onAnswer: RunDetailScreenProps["onAnswer"] = () =>
    new Promise<void>((resolve) => {
      finish = resolve;
    });
  draw({ kind: "found", run: waiting }, onAnswer);

  const textarea = container.querySelector<HTMLTextAreaElement>("textarea");
  if (textarea === null) throw new Error("no textarea");
  await act(async () => {
    Reflect.set(HTMLTextAreaElement.prototype, "value", "네", textarea);
    textarea.dispatchEvent(new Event("input", { bubbles: true }));
    await Promise.resolve();
  });
  await act(async () => {
    sendButton().click();
    await Promise.resolve();
  });
  return async () => {
    await act(async () => {
      finish();
      await Promise.resolve();
    });
  };
}

describe("Run 상세 질문에 답한 뒤 포커스", () => {
  it("보내기가 끝나기 전에 답한 런이 먼저 와도 포커스가 보낸 답 안내로 간다", async () => {
    const finish = await sendWhilePending();
    draw({ kind: "found", run: answered("네") }, resolved);
    await finish();

    const sent = container.querySelector("[data-question-sent]");
    expect(sent).not.toBeNull();
    expect(document.activeElement).toBe(sent);
  });

  it("보내기가 끝나기 전에 런이 다음 상태로 넘어가 질문이 사라지면 포커스가 머리말로 간다", async () => {
    const finish = await sendWhilePending();
    draw({ kind: "found", run: { ...waiting, status: { state: "running" } } }, resolved);
    await finish();

    expect(document.activeElement).not.toBe(document.body);
    expect(container.contains(document.activeElement)).toBe(true);
  });
});

describe("Run 상세 Permission 거절(GAN-123 C9)", () => {
  it("보내는 동안 다시 눌러도 거절은 한 번만 간다", async () => {
    let finish = () => {};
    const calls: string[] = [];
    const permissionRun: RunDetail = {
      ...waiting,
      status: {
        state: "waiting-for-input",
        inputSince: "2026-11-23T00:05:00.000Z",
        input: { kind: "permission", promptId: "perm-1", detail: "Bash: ls", denied: false },
      },
    };
    act(() => {
      root.render(
        <IntlProvider
          locale={defaultLocale}
          messages={{ ...appMessages, ...runMessages }}
          timeZone={DEFAULT_TIME_ZONE}
        >
          <RunDetailScreen
            page={{ kind: "found", run: permissionRun }}
            runsHref="/runs"
            runHref={(id) => `/runs/${id}`}
            runnerHref={(id) => `/runs?runner=${id}`}
            onAnswer={resolved}
            onHumanCheck={resolved}
            onDeny={(promptId) => {
              calls.push(promptId);
              return new Promise<void>((resolve) => {
                finish = resolve;
              });
            }}
            onCancel={resolved}
            onRemoveWorktree={resolved}
            onContinue={resolved}
            onStopPreviousAgent={resolved}
            onControl={() => Promise.resolve("requested" as const)}
            onStartWithoutWaiting={resolved}
            onSendAgentMessage={() => Promise.resolve("requested" as const)}
            onRefreshLog={resolved}
          />
        </IntlProvider>,
      );
    });
    const deny = [...container.querySelectorAll('button[type="submit"]')].find(
      (candidate) => candidate.getAttribute("data-variant") === "danger",
    );
    if (!(deny instanceof HTMLButtonElement)) throw new Error("no deny button");
    await act(async () => {
      deny.click();
      await Promise.resolve();
    });
    expect(deny.getAttribute("aria-busy")).toBe("true");
    await act(async () => {
      deny.click();
      deny.form?.requestSubmit();
      await Promise.resolve();
    });
    expect(calls).toEqual(["perm-1"]);
    await act(async () => {
      finish();
      await Promise.resolve();
    });
  });
});
