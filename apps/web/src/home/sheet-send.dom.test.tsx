// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import type { Root } from "react-dom/client";
import { IntlProvider } from "use-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { InputHistoryItem, QuestionHistoryItem } from "@ganger/app/home/input-history";
import type { PanelTimeline, PanelTimelineEvent } from "@ganger/app/home/panel-timeline";
import type { HomePage, HomeRun, InputWait } from "@ganger/app/home/model";
import { DEFAULT_TIME_ZONE } from "@ganger/app/time-zone";
import domain from "../../messages/ko/domain.json" with { type: "json" };
import homeJson from "../../messages/ko/home.json" with { type: "json" };
import runJson from "../../messages/ko/run.json" with { type: "json" };
import settingsJson from "../../messages/ko/settings.json" with { type: "json" };
import questionJson from "../../messages/ko/question.json" with { type: "json" };
import { appMessages, defaultLocale } from "../i18n";
import { MutationRejectedError } from "../query/mutation-error";
import { toAgentId, toPermissionRequestId, toQuestionId, toRunId, toTicketKey } from "@ganger/core";
import { FailedRunActions } from "../failed-run/failed-run-actions";
import { PanelFailedRunContext } from "../failed-run/panel-failed-run-context";
import type { PanelFailedRunProps } from "../failed-run/panel-failed-run-context";
import { HomeScreen } from "./home-screen";
import type { HomeScreenProps } from "./home-screen";
import { homeMessages } from "./messages";
import type { InputHistoryLoader } from "./sheet-input-history";
import type { PanelTimelineLoader } from "./sheet-timeline";

const toast = vi.hoisted(() => vi.fn<(message: string) => void>());

vi.mock("@ganger/ui", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@ganger/ui")>()),
  showToast: toast,
}));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
Object.assign(Element.prototype, { getAnimations: () => [] });
Object.assign(Element.prototype, { scrollIntoView: () => {} });
Object.assign(globalThis, {
  ResizeObserver: class {
    observe() {}
    disconnect() {}
  },
});

const workspace = { id: "ws-commerce", name: "Commerce" };

function baseRun(id: string, key: string) {
  return {
    id: toRunId(id),
    ticketId: `ticket-${key}`,
    ticketKey: toTicketKey(key),
    ticketTitle: `${key} 제목`,
    trackerProject: "Web",
    workspace,
    runner: { name: "runner-1", online: true },
    agent: "claude",
    repo: "acme-web",
    waitMs: 0,
    executionMs: 60_000,
    pullRequest: null,
    cancelling: false,
    control: null,
  };
}

function waitingRun(id: string, key: string): HomeRun {
  return { ...baseRun(id, key), state: "waiting-for-input", input: null, waitingMs: 60_000 };
}

function endedRun(id: string, key: string): HomeRun {
  return {
    ...baseRun(id, key),
    state: "ended",
    agentResult: "reported-success",
    prState: "none",
    prReadError: null,
    summary: "succeeded",
    endedAt: "2026-11-23T00:00:00.000Z",
    endedAgoMs: 60_000,
  };
}

function loadSeededPage(): HomePage {
  return {
    workspace: { kind: "one", workspace },
    attention: [
      { kind: "run", run: waitingRun("run-target", KEY) },
      {
        kind: "run",
        run: {
          ...waitingRun("run-other", "ACME-12"),
          state: "waiting-for-input",
          input: { ...permissionInput },
          waitingMs: 60_000,
        },
      },
    ],
    running: [],
    queued: [],
    runners: { list: [] },
    doneToday: { recent: [], total: 0 },
    endedRecently: [endedRun("run-ended", "ACME-30")],
  };
}

const KEY = "ACME-11";
const questionInput: InputWait = {
  kind: "question",
  questionId: "q-1",
  body: "재시도 간격을 바꿀까요?",
  choices: ["지수 백오프", "30초 고정"],
  answered: false,
};
const checkInput: InputWait = {
  kind: "human-check",
  questionId: "q-check",
  body: "미리보기를 확인해 주세요",
  answered: false,
};
const permissionInput: InputWait = {
  kind: "permission",
  promptId: "p-1",
  detail: "git push --force",
  denied: false,
};

function targetRun(page: HomePage): HomeRun {
  const found = page.attention.find((item) => item.run.ticketKey === KEY);
  if (found === undefined) throw new Error(`no ${KEY}`);
  return found.run;
}

function withInput(page: HomePage, input: InputWait): HomePage {
  return {
    ...page,
    attention: page.attention.map((item) =>
      item.run.ticketKey === KEY ? { ...item, run: { ...item.run, input } } : item,
    ),
  };
}

function withoutRun(page: HomePage): HomePage {
  return { ...page, attention: page.attention.filter((item) => item.run.ticketKey !== KEY) };
}

function movedToDone(page: HomePage): HomePage {
  const run = targetRun(page);
  const ended = page.endedRecently[0];
  if (ended === undefined) throw new Error("no ended run");
  return {
    ...withoutRun(page),
    endedRecently: [{ ...ended, id: run.id, ticketKey: run.ticketKey }, ...page.endedRecently],
  };
}

const TIMELINE_NOW = "2026-11-23T00:00:00.000Z";
const emptyTimeline: PanelTimeline = { now: TIMELINE_NOW, events: [] };

let container: HTMLDivElement;
let root: Root;

const resolved = () => Promise.resolve();

function StubFailedRun({ leading, focusFallback }: PanelFailedRunProps) {
  return (
    <FailedRunActions
      offer={null}
      retry={{ kind: "loading" }}
      onContinue={resolved}
      onAssign={() => Promise.reject(new Error("not assigned in this test"))}
      focusFallback={focusFallback}
      leading={leading}
    />
  );
}

function draw(page: HomePage, actions: Partial<HomeScreenProps> = {}) {
  act(() => {
    root.render(
      <IntlProvider
        locale={defaultLocale}
        messages={{ ...appMessages, ...homeMessages }}
        timeZone={DEFAULT_TIME_ZONE}
      >
        <PanelFailedRunContext value={StubFailedRun}>
          <HomeScreen
            page={page}
            onAnswer={resolved}
            onHumanCheck={resolved}
            onDeny={resolved}
            onControl={() => Promise.resolve("requested")}
            onMerge={() => Promise.resolve({ ok: true as const, replayed: false })}
            onLoadCommits={() => Promise.resolve([])}
            onLoadInputHistory={() => Promise.resolve([])}
            onLoadTimeline={() => Promise.resolve(emptyTimeline)}
            onClearTodo={resolved}
            onCancel={resolved}
            {...actions}
          />
        </PanelFailedRunContext>
      </IntlProvider>,
    );
  });
}

async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 30));
  });
}

function dialog(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[role="dialog"]');
}

function cardButton(runId: string): HTMLElement {
  const button = container.querySelector<HTMLElement>(
    `li[data-run="${runId}"] button[aria-haspopup]`,
  );
  if (button === null) throw new Error(`no card ${runId}`);
  return button;
}

function shownText(element: Element): string {
  const copy = element.cloneNode(true);
  if (!(copy instanceof Element)) return element.textContent;
  for (const hidden of copy.querySelectorAll('[aria-hidden="true"]')) hidden.remove();
  return copy.textContent;
}

function dialogButton(name: string): HTMLElement {
  const button = [...(dialog()?.querySelectorAll("button") ?? [])].find(
    (candidate) => shownText(candidate) === name,
  );
  if (button === undefined) throw new Error(`no button ${name}`);
  return button;
}

async function press(element: HTMLElement) {
  await act(async () => {
    element.click();
    await Promise.resolve();
  });
  await settle();
}

function cardAnswerButton(runId: string): HTMLElement | null {
  const names: ReadonlyArray<string> = [homeJson.card.answer, homeJson.card.check];
  return (
    [
      ...container.querySelectorAll<HTMLElement>(
        `li[data-run="${runId}"] button:not([aria-haspopup])`,
      ),
    ].find((button) => names.includes(button.textContent)) ?? null
  );
}

async function openSheet(runId: string) {
  await press(cardAnswerButton(runId) ?? cardButton(runId));
  expect(dialog()).not.toBeNull();
}

async function openSummary(runId: string) {
  await press(cardButton(runId));
  expect(dialog()).not.toBeNull();
}

async function sendCheck() {
  await press(dialogButton(questionJson.humanCheck.confirm));
}

async function sendQuestion() {
  const radio = dialog()?.querySelector<HTMLInputElement>('input[type="radio"]');
  if (radio === undefined || radio === null) throw new Error("no radio");
  await press(radio);
  await press(dialogButton(questionJson.send));
}

beforeEach(() => {
  toast.mockClear();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const fill = (template: string) => template.replace("{key}", KEY);

describe("Dashboard 패널의 티켓 링크(티켓 0197, GAN-44)", () => {
  it("「런」 탭 위 링크 줄에 티켓 키를 보이며 런의 트래커 경로를 새 탭으로 여는 링크가 있다", async () => {
    const page = withInput(loadSeededPage(), questionInput);
    draw(page);
    const runId = targetRun(page).id;
    await openSheet(runId);
    const name = `${fill(homeJson.sheet.openTicket)} (${homeJson.sheet.newTab})`;
    const link = dialog()?.querySelector<HTMLAnchorElement>(`a[aria-label="${name}"]`);
    expect(link?.getAttribute("href")).toBe(`/runs/${encodeURIComponent(runId)}/ticket`);
    expect(link?.textContent).toBe(KEY);
    expect(link?.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
    expect(link?.target).toBe("_blank");
    expect(link?.rel).toContain("noreferrer");
  });
});

describe("Dashboard 패널 보내기(티켓 0193)", () => {
  it("질문에 답하면 패널에 남아 보낸 답과 전하는 중을 보이고, 전달되면 전달됐어요로 바꾼다", async () => {
    const page = withInput(loadSeededPage(), questionInput);
    draw(page);
    const runId = targetRun(page).id;
    await openSheet(runId);
    await sendQuestion();
    expect(dialog()).not.toBeNull();
    expect(toast).not.toHaveBeenCalled();
    const sent = () => dialog()?.querySelector<HTMLElement>("[data-question-sent]");
    expect(sent()?.getAttribute("data-question-sent")).toBe("sending");
    expect(sent()?.textContent).toContain(questionJson.sent.sending);
    expect(document.activeElement).toBe(sent());
    expect(sent()?.textContent).toContain("지수 백오프");
    const answered = (sentAt: string | null): HomePage => ({
      ...page,
      attention: page.attention.map((item) =>
        item.run.ticketKey === KEY
          ? {
              ...item,
              run: {
                ...item.run,
                input: { ...questionInput, answered: true },
                lastAnswer: { questionId: toQuestionId("q-1"), text: "지수 백오프", sentAt },
              },
            }
          : item,
      ),
    });
    draw(answered(null));
    await settle();
    expect(sent()?.getAttribute("data-question-sent")).toBe("sending");
    draw({
      ...withoutRun(page),
      running: [
        {
          ...baseRun(runId, KEY),
          state: "running",
          lastAnswer: {
            questionId: toQuestionId("q-1"),
            text: "지수 백오프",
            sentAt: "2026-11-30T00:00:00.000Z",
          },
        },
      ],
    });
    await settle();
    expect(sent()?.getAttribute("data-question-sent")).toBe("delivered");
    expect(sent()?.textContent).toContain(questionJson.sent.delivered);
  });

  it("답한 질문의 패널을 다시 열면 보낸 답과 덧붙인 말을 전하는 중으로 보인다", async () => {
    const page = withInput(loadSeededPage(), { ...questionInput, answered: true });
    const withAnswer: HomePage = {
      ...page,
      attention: page.attention.map((item) =>
        item.run.ticketKey === KEY
          ? {
              ...item,
              run: {
                ...item.run,
                lastAnswer: {
                  questionId: toQuestionId("q-1"),
                  text: "30초 고정\n\n내일 다시 봐요",
                  sentAt: null,
                },
              },
            }
          : item,
      ),
    };
    draw(withAnswer);
    await openSheet(targetRun(withAnswer).id);
    const sent = dialog()?.querySelector<HTMLElement>("[data-question-sent]");
    expect(sent?.getAttribute("data-question-sent")).toBe("sending");
    expect(sent?.textContent).toContain("30초 고정");
    expect(sent?.textContent).toContain("내일 다시 봐요");
  });

  it.for([
    { name: questionJson.humanCheck.confirm, message: homeJson.sheetSent.confirmed },
    {
      name: questionJson.humanCheck.requestChanges,
      message: homeJson.sheetSent["changes-requested"],
    },
  ])("Human Check $name 을 보내면 패널을 닫고 결과를 알린다", async ({ name, message }) => {
    const page = withInput(loadSeededPage(), checkInput);
    draw(page);
    const runId = targetRun(page).id;
    await openSheet(runId);
    await press(dialogButton(name));
    expect(dialog()).toBeNull();
    expect(toast.mock.calls).toEqual([[fill(message)]]);
    expect(document.activeElement).toBe(cardButton(runId));
  });

  it("Human Check 폼에는 비워 둬도 된다는 줄과 다시 Running이 된다는 줄이 없다", async () => {
    const page = withInput(loadSeededPage(), checkInput);
    draw(page);
    await openSheet(targetRun(page).id);
    const form = dialog()?.querySelector("[data-human-check]");
    expect(form?.textContent).toContain(questionJson.humanCheck.noteLabel);
    expect(form?.textContent).not.toContain("비워 둬도 돼요");
    expect(form?.textContent).not.toContain("다시 Running이 돼요");
  });

  it("Permission 거절을 보내면 패널을 닫고 결과를 알린다", async () => {
    const page = withInput(loadSeededPage(), permissionInput);
    draw(page);
    const runId = targetRun(page).id;
    await openSheet(runId);
    await press(dialogButton(homeJson.permission.sendWithoutReason));
    expect(dialog()).toBeNull();
    expect(toast.mock.calls).toEqual([[fill(homeJson.sheetSent.denied)]]);
    expect(document.activeElement).toBe(cardButton(runId));
  });

  it("보내는 동안 카드가 다른 칸으로 옮겨지면 옮긴 카드로 포커스를 돌린다", async () => {
    const page = withInput(loadSeededPage(), checkInput);
    const runId = targetRun(page).id;
    const onHumanCheck = () => {
      draw(movedToDone(page), { onHumanCheck });
      return Promise.resolve();
    };
    draw(page, { onHumanCheck });
    await openSheet(runId);
    await sendCheck();
    expect(dialog()).toBeNull();
    const moved = cardButton(runId);
    expect(moved.closest('section[aria-label="Done"]')).not.toBeNull();
    expect(document.activeElement).toBe(moved);
  });

  it("보내는 동안 카드가 사라지면 그 칸 제목으로 포커스를 돌린다", async () => {
    const page = withInput(loadSeededPage(), checkInput);
    const onHumanCheck = () => {
      draw(withoutRun(page), { onHumanCheck });
      return Promise.resolve();
    };
    draw(page, { onHumanCheck });
    await openSheet(targetRun(page).id);
    await sendCheck();
    expect(dialog()).toBeNull();
    expect(document.activeElement?.tagName).toBe("H2");
    expect(document.activeElement?.textContent).toBe(homeJson.column.running);
  });

  it("패널이 닫힌 뒤 카드가 Done으로 옮겨져도 옮긴 카드로 포커스를 따라간다", async () => {
    const page = withInput(loadSeededPage(), checkInput);
    const runId = targetRun(page).id;
    draw(page);
    await openSheet(runId);
    await sendCheck();
    expect(document.activeElement).toBe(cardButton(runId));
    draw(movedToDone(page));
    await settle();
    const moved = cardButton(runId);
    expect(moved.closest('section[aria-label="Done"]')).not.toBeNull();
    expect(document.activeElement).toBe(moved);
  });

  it("Human Check를 보낸 뒤 런이 재개돼 다른 목록으로 옮겨져도 포커스를 따라간다", async () => {
    const page = withInput(loadSeededPage(), checkInput);
    const run = targetRun(page);
    draw(page);
    await openSheet(run.id);
    await press(dialogButton(questionJson.humanCheck.confirm));
    expect(document.activeElement).toBe(cardButton(run.id));
    draw({ ...withoutRun(page), running: [{ ...baseRun(run.id, KEY), state: "running" }] });
    await settle();
    expect(document.activeElement).toBe(cardButton(run.id));
  });

  it("패널이 닫힌 뒤 운영자가 포커스를 옮겼으면 카드가 옮겨져도 빼앗지 않는다", async () => {
    const page = withInput(loadSeededPage(), checkInput);
    const runId = targetRun(page).id;
    draw(page);
    await openSheet(runId);
    await sendCheck();
    const other = page.attention.find((item) => item.run.id !== runId)?.run;
    if (other === undefined) throw new Error("no other run");
    const elsewhere = cardButton(other.id);
    act(() => elsewhere.focus());
    draw(movedToDone(page));
    await settle();
    expect(document.activeElement).toBe(cardButton(other.id));
  });

  it("운영자가 빈 곳을 눌러 포커스를 풀면 다음 갱신에서 카드로 되돌리지 않는다", async () => {
    const page = withInput(loadSeededPage(), checkInput);
    const runId = targetRun(page).id;
    draw(page);
    await openSheet(runId);
    await sendCheck();
    act(() => cardButton(runId).blur());
    expect(document.activeElement).toBe(document.body);
    draw({ ...page });
    await settle();
    expect(document.activeElement).toBe(document.body);
    draw(movedToDone(page));
    await settle();
    expect(document.activeElement).toBe(document.body);
  });

  it("보낸 뒤 Workspace가 바뀌면 새 화면의 칸 제목으로 포커스를 옮기지 않는다", async () => {
    const page = withInput(loadSeededPage(), checkInput);
    const runId = targetRun(page).id;
    draw(page);
    await openSheet(runId);
    await sendCheck();
    draw({
      ...withoutRun(page),
      workspace: { kind: "one", workspace: { id: "ws-other", name: "Other" } },
    });
    await settle();
    expect(document.activeElement?.tagName).not.toBe("H2");
  });

  it("보드에서 사라진 끝난 런의 패널을 닫으면 Done 칸 머리로 포커스를 돌린다", async () => {
    const page = loadSeededPage();
    draw(page);
    await openSheet("run-ended");
    draw({ ...page, endedRecently: [] });
    await press(dialogButton(homeJson.sheet.close));
    expect(document.activeElement?.closest('section[aria-label="Done"]')).not.toBeNull();
    expect(document.activeElement?.tagName).toBe("A");
  });

  it("보내는 중 닫았다가 같은 런을 다시 열면 앞선 성공이 새 패널을 닫지 않는다", async () => {
    const page = withInput(loadSeededPage(), questionInput);
    const runId = targetRun(page).id;
    let finish = () => {};
    const onAnswer = () =>
      new Promise<void>((resolve) => {
        finish = resolve;
      });
    draw(page, { onAnswer });
    await openSheet(runId);
    await sendQuestion();
    await press(dialogButton(homeJson.sheet.close));
    await openSheet(runId);
    await act(async () => {
      finish();
      await Promise.resolve();
    });
    await settle();
    expect(dialog()).not.toBeNull();
    expect(toast.mock.calls).toEqual([[fill(homeJson.sheetSent.answered)]]);
  });

  it("보내는 동안 다른 런의 패널을 열었으면 그 패널을 닫지 않는다", async () => {
    const page = withInput(loadSeededPage(), questionInput);
    const runId = targetRun(page).id;
    const other = page.attention.find((item) => item.run.id !== runId)?.run;
    if (other === undefined) throw new Error("no other run");
    let finish = () => {};
    const onAnswer = () =>
      new Promise<void>((resolve) => {
        finish = resolve;
      });
    draw(page, { onAnswer });
    await openSheet(runId);
    await sendQuestion();
    const close = dialogButton(homeJson.sheet.close);
    await press(close);
    await openSheet(other.id);
    await act(async () => {
      finish();
      await Promise.resolve();
    });
    await settle();
    expect(dialog()?.textContent).toContain(other.ticketKey);
    expect(toast.mock.calls).toEqual([[fill(homeJson.sheetSent.answered)]]);
  });

  it("서버가 질문 답을 거절하면 패널을 남겨 이유를 보이고 토스트를 띄우지 않는다", async () => {
    const page = withInput(loadSeededPage(), questionInput);
    draw(page, { onAnswer: () => Promise.reject(new MutationRejectedError("already-answered")) });
    await openSheet(targetRun(page).id);
    await sendQuestion();
    const status = dialog()?.querySelector('[role="status"]');
    expect(status?.textContent).toBe(homeJson.question.rejected["already-answered"]);
    expect(document.activeElement).toBe(status);
    expect(toast).not.toHaveBeenCalled();
  });

  it("서버가 Human Check 답을 거절하면 패널을 남겨 이유를 보인다", async () => {
    const page = withInput(loadSeededPage(), checkInput);
    draw(page, { onHumanCheck: () => Promise.reject(new MutationRejectedError("not-found")) });
    await openSheet(targetRun(page).id);
    await press(dialogButton(questionJson.humanCheck.confirm));
    expect(dialog()?.querySelector('[role="status"]')?.textContent).toBe(
      homeJson.humanCheck.rejected["not-found"],
    );
    expect(toast).not.toHaveBeenCalled();
  });

  it("서버가 Permission 거절을 거절하면 패널을 남겨 이유를 보인다", async () => {
    const page = withInput(loadSeededPage(), permissionInput);
    draw(page, { onDeny: () => Promise.reject(new MutationRejectedError("resolved")) });
    await openSheet(targetRun(page).id);
    await press(dialogButton(homeJson.permission.sendWithoutReason));
    expect(dialog()?.querySelector('[role="status"]')?.textContent).toBe(
      homeJson.permission.rejected.resolved,
    );
    expect(toast).not.toHaveBeenCalled();
  });

  it("네트워크 오류면 패널과 폼을 남기고 실패를 보인다", async () => {
    const page = withInput(loadSeededPage(), questionInput);
    draw(page, { onAnswer: () => Promise.reject(new Error("offline")) });
    await openSheet(targetRun(page).id);
    await sendQuestion();
    expect(dialog()?.textContent).toContain(questionJson.failed);
    expect(dialogButton(questionJson.send)).toBeDefined();
    expect(toast).not.toHaveBeenCalled();
  });
});

function tabs(): HTMLElement[] {
  return [...(dialog()?.querySelectorAll<HTMLElement>('[role="tab"]') ?? [])];
}

function tabName(tab: HTMLElement): string | null {
  return tab.getAttribute("aria-label");
}

function selectedTab(): string | null | undefined {
  const tab = tabs().find((candidate) => candidate.getAttribute("aria-selected") === "true");
  return tab === undefined ? undefined : tabName(tab);
}

function tabNamed(prefix: string): HTMLElement {
  const tab = tabs().find((candidate) => tabName(candidate)?.startsWith(prefix) === true);
  if (tab === undefined) throw new Error(`no tab ${prefix}`);
  return tab;
}

function panelOf(tab: HTMLElement): HTMLElement {
  const id = tab.getAttribute("aria-controls");
  const panel = id === null ? null : document.getElementById(id);
  if (panel === null) throw new Error(`no panel for ${tabName(tab)}`);
  return panel;
}

const failingPr: HomeRun["pullRequest"] = {
  displayId: "#42",
  url: "https://code.example.com/acme/web/pull/42",
  signals: {
    ciFailed: true,
    checkTotal: 4,
    failedCount: 1,
    failedChecks: ["lint"],
    checksTruncated: false,
    conflict: false,
    behindBy: 0,
    checkedAt: "2026-11-23T00:00:00.000Z",
  },
  ci: "failure",
  state: "open",
  settledAt: null,
  settledAgoMs: null,
  branch: "acme-30",
  title: null,
  baseBranch: null,
  commitSummary: null,
  merge: null,
};

function withEndedPr(page: HomePage, pullRequest: HomeRun["pullRequest"]): HomePage {
  return {
    ...page,
    endedRecently: page.endedRecently.map((run) => ({ ...run, pullRequest })),
  };
}

const sheet = homeJson.sheet;

const waitingName = `${sheet.tabs.question} · ${sheet.questionDot.answer}`;
const permissionName = `${sheet.tabs.question} · ${sheet.questionDot.permission}`;

describe("Dashboard 패널 아이콘 탭(티켓 0199, GAN-17)", () => {
  it("아직 읽지 못한 PR만 있는 스웜 런의 PR 탭은 없다고 하지 않고 개수를 읽어 준다", async () => {
    const page = withInput(loadSeededPage(), checkInput);
    const target = targetRun(page);
    target.pullRequest = null;
    target.teamPullRequests = [44, 45].map((number) => ({
      url: `https://code.example.com/acme/web/pull/${number}`,
      displayId: `#${number}`,
      readError: null,
      pullRequest: null,
    }));
    draw(page);
    await openSheet(target.id);
    expect(tabs().map(tabName)).toContain("PR 2개");
    expect(tabs().map(tabName)).not.toContain(sheet.tabs.prNone);
  });

  it("「런」·「질문」·「PR」을 아이콘만으로 그리고 이름은 aria-label 로 읽는다", async () => {
    const page = withInput(loadSeededPage(), checkInput);
    draw(page);
    await openSheet(targetRun(page).id);
    expect(dialog()?.querySelector('[role="tablist"]')?.getAttribute("aria-label")).toBe(
      sheet.tabs.label,
    );
    expect(tabs().map(tabName)).toEqual([
      sheet.tabs.run,
      `${sheet.tabs.question} · ${sheet.questionDot.check}`,
      sheet.tabs.prNone,
    ]);
    for (const tab of tabs()) {
      expect(tab.textContent).toBe("");
      expect(tab.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
    }
    expect(selectedTab()).toBe(`${sheet.tabs.question} · ${sheet.questionDot.check}`);
    expect(
      tabNamed(sheet.tabs.question).querySelector("[data-tab-dot]")?.getAttribute("data-tab-dot"),
    ).toBe("check");
    expect(tabNamed(sheet.tabs.prNone).hasAttribute("data-dim")).toBe(true);
    expect(tabNamed(sheet.tabs.question).hasAttribute("data-dim")).toBe(false);
  });

  it("Queued 런은 「질문」·「PR」 탭이 없다", async () => {
    const page: HomePage = {
      ...loadSeededPage(),
      queued: [
        { ...baseRun("run-queued", "ACME-40"), state: "queued", queuedReason: { kind: "behind" } },
      ],
    };
    draw(page);
    await openSummary("run-queued");
    expect(tabs().map(tabName)).toEqual([sheet.tabs.run]);
  });

  it("answer 모드는 「질문」 탭에 폼을 보이고, 「런」 탭에는 링크 줄·러너와 일한 시간 칸·지나온 일만 있다", async () => {
    const page = withInput(loadSeededPage(), questionInput);
    draw(page);
    const runId = targetRun(page).id;
    await openSheet(runId);
    expect(selectedTab()).toBe(waitingName);
    expect(panelOf(tabNamed(sheet.tabs.question)).querySelector('input[type="radio"]')).not.toBe(
      null,
    );
    const runPanel = panelOf(tabNamed(sheet.tabs.run));
    expect(runPanel.querySelector('input[type="radio"]')).toBeNull();
    await press(dialogButton(sheet.close));

    await openSummary(runId);
    expect(selectedTab()).toBe(sheet.tabs.run);
    const shown = panelOf(tabNamed(sheet.tabs.run));
    const links = [...shown.querySelectorAll("a")];
    expect(links.map((link) => link.textContent)).toEqual([KEY, sheet.runDetail]);
    expect(links[1]?.getAttribute("href")).toBe(
      `/runs/${encodeURIComponent(runId)}?ws=${workspace.id}`,
    );
    const cells = [...shown.querySelectorAll("dt")].map((cell) => cell.textContent);
    expect(cells).toEqual([sheet.runner, sheet.worked]);
    expect(shown.textContent).toContain("runner-1");
    expect(shown.textContent).toContain(sheet.timeline.title);
    expect(shown.textContent).toContain(sheet.timeline.waitingAnswer);
    for (const gone of ["지금", "티켓", "기록", "에이전트", "Workspace"])
      expect(cells).not.toContain(gone);
    expect(shown.textContent).not.toContain("Claude Code");
  });

  it("Permission 거절 폼은 「질문」 탭에 있고 summary 모드로 열어도 점으로 알린다", async () => {
    const page = withInput(loadSeededPage(), permissionInput);
    draw(page);
    await openSummary(targetRun(page).id);
    expect(selectedTab()).toBe(sheet.tabs.run);
    const question = tabNamed(permissionName);
    expect(question.querySelector("[data-tab-dot]")?.getAttribute("data-tab-dot")).toBe("answer");
    const runText = panelOf(tabNamed(sheet.tabs.run)).textContent;
    expect(runText).toContain(sheet.timeline.waitingPermission);
    expect(runText).not.toContain(sheet.timeline.waitingAnswer);
    await press(question);
    expect(panelOf(question).textContent).toContain(homeJson.permission.sendWithoutReason);
    expect(panelOf(tabNamed(sheet.tabs.run)).textContent).not.toContain(
      homeJson.permission.sendWithoutReason,
    );
  });

  it("입력이 한 번도 없던 런은 「질문」 탭을 흐리게 두고, 열면 빈 안내를 보인다", async () => {
    const running: HomeRun = { ...baseRun("run-running", "ACME-50"), state: "running" };
    draw({ ...loadSeededPage(), running: [running] });
    await openSummary("run-running");
    const question = tabNamed(sheet.tabs.questionNone);
    expect(question.hasAttribute("data-dim")).toBe(true);
    expect(question.querySelector("[data-tab-dot]")).toBeNull();
    await press(question);
    expect(selectedTab()).toBe(sheet.tabs.questionNone);
    expect(panelOf(question).textContent).toContain(sheet.question.none);
    expect(panelOf(question).textContent).toContain(sheet.question.noneYet);
    await press(dialogButton(sheet.close));

    await openSummary("run-ended");
    await press(tabNamed(sheet.tabs.questionNone));
    expect(panelOf(tabNamed(sheet.tabs.questionNone)).textContent).toBe(sheet.question.noneEnded);
  });

  it("입력이 있었던 런은 「질문」 탭을 흐리게 두지 않는다", async () => {
    const running: HomeRun = {
      ...baseRun("run-running", "ACME-50"),
      state: "running",
      hadInput: true,
    };
    draw({ ...loadSeededPage(), running: [running] });
    await openSummary("run-running");
    const question = tabNamed(sheet.tabs.question);
    expect(tabName(question)).toBe(sheet.tabs.question);
    expect(question.hasAttribute("data-dim")).toBe(false);
  });

  it("「런」 탭을 보는 중에 새 질문이 오면 탭은 그대로 두고 「질문」 탭에 점만 켠다", async () => {
    const page = loadSeededPage();
    draw(page);
    await openSummary(targetRun(page).id);
    expect(selectedTab()).toBe(sheet.tabs.run);
    expect(tabNamed(sheet.tabs.question).querySelector("[data-tab-dot]")).toBeNull();
    draw(withInput(page, questionInput));
    await settle();
    expect(selectedTab()).toBe(sheet.tabs.run);
    const question = tabNamed(waitingName);
    expect(question.querySelector("[data-tab-dot]")?.getAttribute("data-tab-dot")).toBe("answer");
  });

  it("답을 보내면 「질문」 탭의 점이 꺼진다", async () => {
    const page = withInput(loadSeededPage(), questionInput);
    draw(page);
    await openSheet(targetRun(page).id);
    await sendQuestion();
    draw(withInput(page, { ...questionInput, answered: true }));
    await settle();
    expect(tabName(tabNamed(sheet.tabs.question))).toBe(sheet.tabs.question);
    expect(tabNamed(sheet.tabs.question).querySelector("[data-tab-dot]")).toBeNull();
  });

  it("끝난 런의 PR 에 CI 실패가 있으면 「PR」 탭으로 열고 이름에 번호와 빨간 점 이름을 단다", async () => {
    draw(withEndedPr(loadSeededPage(), failingPr));
    await openSummary("run-ended");
    const pr = tabNamed("PR #42");
    expect(pr.getAttribute("aria-selected")).toBe("true");
    expect(pr.querySelector("[data-tab-dot]")?.getAttribute("data-tab-dot")).toBe("problem");
    expect(tabName(pr)).toBe(`PR #42 · ${sheet.prDot.problem}`);
    expect(pr.hasAttribute("data-dim")).toBe(false);
    expect(dialog()?.textContent).toContain("lint");
  });

  it("고른 탭은 다시 읽어도 남고, 패널을 닫았다 다시 열면 처음 규칙으로 돌아간다", async () => {
    const page = withEndedPr(loadSeededPage(), failingPr);
    draw(page);
    await openSummary("run-ended");
    await press(tabNamed(sheet.tabs.run));
    expect(selectedTab()).toBe(sheet.tabs.run);
    draw({ ...page });
    await settle();
    expect(selectedTab()).toBe(sheet.tabs.run);
    await press(dialogButton(sheet.close));
    await openSummary("run-ended");
    expect(selectedTab()).toBe(`PR #42 · ${sheet.prDot.problem}`);
  });

  it("「PR」 탭에 다녀와도 「질문」 탭에 쓰던 답이 남는다", async () => {
    const page = withInput(loadSeededPage(), { ...questionInput, choices: [] });
    draw(page);
    await openSheet(targetRun(page).id);
    const textarea = dialog()?.querySelector("textarea");
    if (textarea === null || textarea === undefined) throw new Error("no textarea");
    await act(async () => {
      Reflect.set(HTMLTextAreaElement.prototype, "value", "지수 백오프로 바꿔 주세요", textarea);
      textarea.dispatchEvent(new Event("input", { bubbles: true }));
      await Promise.resolve();
    });
    await press(tabNamed(sheet.tabs.prNone));
    await press(tabNamed(sheet.tabs.question));
    expect(dialog()?.querySelector("textarea")?.value).toBe("지수 백오프로 바꿔 주세요");
  });
});

function clearButton(): HTMLElement {
  const button = [...(dialog()?.querySelectorAll("button") ?? [])].find((candidate) =>
    candidate.textContent.startsWith(homeJson.sheet.clearTodo),
  );
  if (button === undefined) throw new Error("no clear-todo button");
  return button;
}

describe("Dashboard 패널의 확인했어요(티켓 0235)", () => {
  const FAILED_KEY = "ACME-40";
  const failedRun: HomeRun = {
    ...baseRun("run-failed", FAILED_KEY),
    state: "ended",
    agentResult: "timed-out",
    prState: "none",
    prReadError: null,
    summary: "failed",
    todoCleared: null,
    endedAt: "2026-11-23T00:00:00.000Z",
    endedAgoMs: 60_000,
  };
  const failedPage = (): HomePage => ({
    ...loadSeededPage(),
    attention: [{ kind: "run", run: failedRun }],
    endedRecently: [failedRun],
  });
  const clearedPage = (): HomePage => {
    const cleared: HomeRun = { ...failedRun, todoCleared: "operator" };
    return { ...loadSeededPage(), attention: [], endedRecently: [cleared] };
  };

  it("Failed 패널의 버튼 줄에 처음부터 다시 맡기기와 확인했어요를 함께 둔다(GAN-144 Q1)", async () => {
    draw(failedPage());
    await openSummary(failedRun.id);
    const retry = [...(dialog()?.querySelectorAll("button") ?? [])].find(
      (button) => shownText(button) === runJson.failedRun.retry,
    );
    expect(retry).toBeDefined();
    expect(retry?.parentElement).toBe(clearButton().parentElement);
    expect(dialog()?.querySelector('a[href^="/tickets"]')).toBeNull();
  });

  it("Failed 패널 행동 줄은 확인했어요(보조) 다음 처음부터 다시 맡기기(주) 순서이고 주 버튼은 하나다(GAN-137 H6, GAN-144 Q2)", async () => {
    draw(failedPage());
    await openSummary(failedRun.id);
    const row = dialog()?.querySelector("[data-run-actions]");
    if (row === null || row === undefined) throw new Error("no action row");
    const items = [...row.querySelectorAll("a, button")].map((item) => ({
      name: shownText(item),
      variant: item.getAttribute("data-variant"),
    }));
    expect(items).toEqual([
      { name: homeJson.sheet.clearTodo, variant: "secondary" },
      { name: runJson.failedRun.retry, variant: "primary" },
    ]);
    expect(dialog()?.querySelectorAll('[data-variant="primary"]')).toHaveLength(1);
  });

  it("누르면 To do 에서 빼고 패널을 닫은 뒤 Done 칸으로 옮긴 카드로 포커스를 돌린다", async () => {
    const onClearTodo = vi.fn<(runId: string) => Promise<void>>(() => {
      draw(clearedPage(), { onClearTodo });
      return Promise.resolve();
    });
    draw(failedPage(), { onClearTodo });
    await openSummary(failedRun.id);
    await press(clearButton());
    expect(onClearTodo.mock.calls).toEqual([[failedRun.id]]);
    expect(dialog()).toBeNull();
    expect(toast.mock.calls).toEqual([[homeJson.sheetSent.cleared.replace("{key}", FAILED_KEY)]]);
    const moved = cardButton(failedRun.id);
    expect(moved.closest('section[aria-label="Done"]')).not.toBeNull();
    expect(
      container.querySelector(`li[data-run="${failedRun.id}"]`)?.getAttribute("data-tag"),
    ).toBeNull();
    expect(document.activeElement).toBe(moved);
  });

  it("누르는 동안 버튼은 「보내는 중…」이고 뺀 뒤 토스트는 「처리할 일」로 말한다(GAN-123 C2)", async () => {
    let finish: () => void = () => undefined;
    const onClearTodo = vi.fn<(runId: string) => Promise<void>>(
      () =>
        new Promise<void>((resolve) => {
          finish = () => {
            draw(clearedPage(), { onClearTodo });
            resolve();
          };
        }),
    );
    draw(failedPage(), { onClearTodo });
    await openSummary(failedRun.id);
    await press(clearButton());
    const busy = clearButton();
    expect(busy.getAttribute("aria-busy")).toBe("true");
    expect(busy.querySelector("span > span:not([aria-hidden])")?.textContent).toBe("보내는 중…");
    await act(async () => {
      finish();
      await Promise.resolve();
    });
    expect(toast.mock.calls).toEqual([[`${FAILED_KEY} 런을 처리할 일에서 뺐어요`]]);
  });

  it("빼지 못하면 패널에 남아 결과 문장을 알리고 그 문장으로 포커스를 옮긴다", async () => {
    draw(failedPage(), { onClearTodo: () => Promise.reject(new Error("state-changed")) });
    await openSummary(failedRun.id);
    await press(clearButton());
    const status = dialog()?.querySelector('[role="status"]');
    expect(status?.textContent).toBe(homeJson.sheet.clearTodoFailed);
    expect(document.activeElement).toBe(status);
    expect(clearButton()).toBeDefined();
  });
});

describe("Dashboard 답하기 창의 구조 질문(결정 먼저)", () => {
  const body = [
    "리뷰 지적을 고칠까요, 티켓대로 머지할까요?",
    "",
    "Why:",
    "- 독립 리뷰: 선택기가 잠그지 않은 빌드에도 보여요",
    "- 지금 구현은 티켓대로예요",
    "",
    "Effects:",
    "- 티켓대로 머지: 바로 머지 / 잠그지 않은 빌드에 선택기가 보여요",
    "- 스위치를 더해 고치기: 리뷰 지적이 풀려요 / 스위치 작업과 다시 리뷰",
    "",
    "Refs: https://github.com/acme/app/pull/952, https://github.com/acme/app/actions/runs/46588678160, AGENTS.md, ADR 0010",
  ].join("\n");
  const structuredInput: InputWait = {
    kind: "question",
    questionId: "q-structured",
    body,
    choices: ["티켓대로 머지 (추천)", "스위치를 더해 고치기"],
    answered: false,
  };

  async function openStructured(onAnswer: HomeScreenProps["onAnswer"] = resolved) {
    const page = withInput(loadSeededPage(), structuredInput);
    draw(page, { onAnswer });
    await openSheet(targetRun(page).id);
    const form = dialog()?.querySelector<HTMLFormElement>("form[data-question]");
    if (form === null || form === undefined) throw new Error("no form");
    return form;
  }

  function recorder() {
    const answers: string[] = [];
    const onAnswer: HomeScreenProps["onAnswer"] = (input) => {
      answers.push(input.answer);
      return Promise.resolve();
    };
    return { answers, onAnswer };
  }

  function radios(form: HTMLElement) {
    return [...form.querySelectorAll<HTMLInputElement>('input[type="radio"]')];
  }

  function answerBox(form: HTMLElement): HTMLTextAreaElement {
    const textarea = form.querySelector<HTMLTextAreaElement>("textarea");
    if (textarea === null) throw new Error("no answer box");
    return textarea;
  }

  async function write(textarea: HTMLTextAreaElement, value: string) {
    await act(async () => {
      Reflect.set(HTMLTextAreaElement.prototype, "value", value, textarea);
      textarea.dispatchEvent(new Event("input", { bubbles: true }));
      await Promise.resolve();
    });
  }

  it("headline 을 제목으로, 이유를 목록으로, 선택지를 이름과 좋은 점 · 치르는 값 카드로 보이고 추천에 배지를 단다", async () => {
    const form = await openStructured();
    const headline = form.querySelector('[role="radiogroup"]')?.getAttribute("aria-labelledby");
    expect(document.getElementById(headline ?? "")?.textContent).toBe(
      "리뷰 지적을 고칠까요, 티켓대로 머지할까요?",
    );
    const reasons = form.querySelector(`ul[aria-label="${questionJson.structure.reasons}"]`);
    expect([...(reasons?.querySelectorAll("li") ?? [])].map((li) => li.textContent)).toEqual([
      "–독립 리뷰: 선택기가 잠그지 않은 빌드에도 보여요",
      "–지금 구현은 티켓대로예요",
    ]);
    const cards = radios(form).map((radio) => radio.closest("label"));
    expect(cards[0]?.querySelector("[data-recommended]")?.textContent).toBe(
      questionJson.structure.recommended,
    );
    expect(cards[0]?.textContent).toContain("티켓대로 머지");
    expect(cards[0]?.textContent).not.toContain("(추천)");
    expect(cards[0]?.querySelector("[data-effect]")?.textContent).toBe(
      `${questionJson.structure.effects}: 바로 머지 · 잠그지 않은 빌드에 선택기가 보여요`,
    );
    expect(cards[1]?.querySelector("[data-recommended]")).toBeNull();
    expect(cards[2]?.textContent).toBe(questionJson.other);
  });

  it("창을 열면 추천이 골라져 있어 그대로 보내면 options 원문을 보낸다", async () => {
    const { answers, onAnswer } = recorder();
    const form = await openStructured(onAnswer);
    expect(radios(form)[0]?.checked).toBe(true);
    await press(dialogButton(questionJson.send));
    expect(answers).toEqual(["티켓대로 머지 (추천)"]);
  });

  it("덧붙일 말 칸 없이, 다른 선택지를 고르면 그 options 원문만 보낸다", async () => {
    const { answers, onAnswer } = recorder();
    const form = await openStructured(onAnswer);
    expect(form.querySelector("textarea")).toBeNull();
    const second = radios(form)[1];
    if (second === undefined) throw new Error("no second");
    await press(second);
    expect(form.querySelector("textarea")).toBeNull();
    await press(dialogButton(questionJson.send));
    expect(answers).toEqual(["스위치를 더해 고치기"]);
  });

  it("직접 쓰기는 마지막 카드이고, 고르면 입력칸이 열려 쓴 글을 그대로 보내며 빈 글로는 보내지 않는다", async () => {
    const { answers, onAnswer } = recorder();
    const form = await openStructured(onAnswer);
    const other = radios(form).at(-1);
    if (other === undefined) throw new Error("no other");
    await press(other);
    expect(answerBox(form).getAttribute("aria-label")).toBe(questionJson.otherLabel);
    await press(dialogButton(questionJson.send));
    expect(answers).toEqual([]);
    expect(form.querySelector('[role="alert"]')?.textContent).toBe(questionJson.empty);
    await write(answerBox(form), "제 생각은 달라요");
    await press(dialogButton(questionJson.send));
    expect(answers).toEqual(["제 생각은 달라요"]);
  });

  it("근거 링크는 짧은 이름의 새 탭 칩으로 보내기 단추와 같은 줄에 두고, 경로와 ADR 번호는 글자다", async () => {
    const form = await openStructured();
    const refs = form.querySelector(`ul[aria-label="${questionJson.structure.refs}"]`);
    const items = [...(refs?.querySelectorAll("li") ?? [])];
    expect(items.map((item) => item.textContent)).toEqual([
      "PR #952",
      questionJson.structure.refName.ciRun,
      "AGENTS.md",
      "ADR 0010",
    ]);
    const pull = items[0]?.querySelector("a");
    expect(pull?.getAttribute("href")).toBe("https://github.com/acme/app/pull/952");
    expect(pull?.title).toBe("https://github.com/acme/app/pull/952");
    expect(pull?.target).toBe("_blank");
    expect(pull?.rel).toContain("noreferrer");
    const run = items[1]?.querySelector("a");
    expect(run?.getAttribute("href")).toBe("https://github.com/acme/app/actions/runs/46588678160");
    expect(run?.target).toBe("_blank");
    expect(items[2]?.querySelector("a")).toBeNull();
    expect(items[3]?.querySelector("a")).toBeNull();
    expect(refs?.parentElement).toBe(dialogButton(questionJson.send).parentElement);
  });

  it("에이전트가 쓴 원문 접기와 바닥 안내 글이 없다", async () => {
    const form = await openStructured();
    expect(form.querySelector("details")).toBeNull();
    expect(form.textContent).not.toContain("Why:");
    expect(form.textContent).not.toContain("⌘ Enter");
    expect(form.textContent).not.toContain(questionJson.pick);
  });

  it("⌘ Enter 로 보낼 수 있다", async () => {
    const { answers, onAnswer } = recorder();
    const form = await openStructured(onAnswer);
    await act(async () => {
      radios(form)[0]?.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", metaKey: true, bubbles: true }),
      );
      await Promise.resolve();
    });
    await settle();
    expect(answers).toEqual(["티켓대로 머지 (추천)"]);
  });

  it("선택지 없는 구조 질문은 라디오 없이 답 칸에 바로 써서 보낸다", async () => {
    const { answers, onAnswer } = recorder();
    const page = withInput(loadSeededPage(), { ...structuredInput, choices: [] });
    draw(page, { onAnswer });
    await openSheet(targetRun(page).id);
    const form = dialog()?.querySelector<HTMLFormElement>("form[data-question]");
    if (form === null || form === undefined) throw new Error("no form");
    expect(radios(form)).toHaveLength(0);
    expect(answerBox(form).getAttribute("aria-label")).toBe(questionJson.answerLabel);
    await write(answerBox(form), "다음 주에 할게요");
    await press(dialogButton(questionJson.send));
    expect(answers).toEqual(["다음 주에 할게요"]);
  });

  it("창을 연 채 다른 질문으로 바뀌면 앞서 고른 것을 버리고 새 질문의 추천을 고른다", async () => {
    const form = await openStructured();
    const second = radios(form)[1];
    if (second === undefined) throw new Error("no second");
    await press(second);
    const next: InputWait = {
      ...structuredInput,
      questionId: "q-next",
      choices: ["다시 리뷰 받기 (추천)", "스위치를 더해 고치기"],
    };
    draw(withInput(loadSeededPage(), next));
    await settle();
    const fresh = dialog()?.querySelector<HTMLFormElement>("form[data-question]");
    if (fresh === null || fresh === undefined) throw new Error("no form");
    expect(radios(fresh).map((radio) => radio.checked)).toEqual([true, false, false]);
  });

  it("줄글 질문은 원문 접기 없이 원문과 선택지를 보이고 추천을 미리 고르지 않는다", async () => {
    const page = withInput(loadSeededPage(), {
      ...questionInput,
      choices: ["지수 백오프 (추천)", "30초 고정"],
    });
    draw(page);
    await openSheet(targetRun(page).id);
    const form = dialog()?.querySelector<HTMLFormElement>("form[data-question]");
    expect(form?.querySelector("details")).toBeNull();
    expect(form?.textContent).toContain("지수 백오프 (추천)");
    expect(
      [...(form?.querySelectorAll<HTMLInputElement>('input[type="radio"]') ?? [])].some(
        (radio) => radio.checked,
      ),
    ).toBe(false);
  });
});

const history = homeJson.sheet.history;
const HISTORY_NOW = Date.parse("2026-11-30T01:00:00.000Z");

function handled(minutes: number) {
  return {
    handledAt: new Date(HISTORY_NOW - minutes * 60_000).toISOString(),
    handledAgoMs: minutes * 60_000,
  };
}

function pastQuestion(
  id: string,
  minutes: number,
  over: Partial<Omit<QuestionHistoryItem, "kind" | "id">> = {},
): InputHistoryItem {
  return {
    kind: "question",
    id: toQuestionId(id),
    ...handled(minutes),
    title: `질문 ${id}`,
    choices: ["4개로 나누기", "2개 그대로"],
    picked: "4개로 나누기",
    written: null,
    note: null,
    ...over,
  };
}

const pastCheck: InputHistoryItem = {
  kind: "human-check",
  id: toQuestionId("hc-1"),
  ...handled(41),
  title: "미리보기에서 로그인 화면을 확인해 주세요",
  body: "미리보기에서 로그인 화면을 확인해 주세요",
  decision: "confirmed",
  answer: "확인했어요",
  note: null,
};

const pastDenied: InputHistoryItem = {
  kind: "permission",
  id: toPermissionRequestId("p-1"),
  ...handled(33),
  detail: "rm -rf .turbo && pnpm build",
  outcome: "denied",
  denyReason: "캐시는 지우지 말고 빌드만 다시 해 주세요",
};

const pastAllowed: InputHistoryItem = {
  kind: "permission",
  id: toPermissionRequestId("p-2"),
  ...handled(70),
  detail: "gh run rerun 46588678160",
  outcome: "allowed-on-runner",
  denyReason: null,
};

function historyEntries(): HTMLElement[] {
  return [...(dialog()?.querySelectorAll<HTMLElement>("[data-input-history-entry]") ?? [])];
}

function entryRow(index: number): HTMLElement {
  const row = historyEntries()[index]?.querySelector<HTMLElement>("button[aria-expanded]");
  if (row === undefined || row === null) throw new Error(`no history row ${index}`);
  return row;
}

describe("「질문」 탭의 지난 질문·확인·권한 목록(GAN-19)", () => {
  it("「질문」 탭을 열 때 한 번 불러와 최근 순으로 그리고, 줄마다 종류 아이콘 이름이 있다", async () => {
    const load = vi.fn<InputHistoryLoader>(() =>
      Promise.resolve([pastQuestion("q-0", 18), pastDenied, pastCheck]),
    );
    const page = withInput(loadSeededPage(), questionInput);
    draw(page, { onLoadInputHistory: load });
    const runId = targetRun(page).id;
    await openSummary(runId);
    expect(load).not.toHaveBeenCalled();
    await press(tabNamed(sheet.tabs.question));
    expect(load.mock.calls).toEqual([[runId]]);
    const panel = panelOf(tabNamed(sheet.tabs.question));
    expect(panel.querySelector("hr")).not.toBeNull();
    expect(panel.textContent).toContain(`${history.title}${history.count.replace("{count}", "3")}`);
    expect(historyEntries().map((entry) => entry.getAttribute("data-input-history-entry"))).toEqual(
      ["question", "permission", "human-check"],
    );
    expect(
      historyEntries().map((entry) =>
        entry.querySelector('[role="img"]')?.getAttribute("aria-label"),
      ),
    ).toEqual([history.kind.question, history.kind.permission, history.kind.humanCheck]);
    expect(
      historyEntries().map((entry) => entry.querySelector("time")?.getAttribute("title")),
    ).toEqual([history.handledLabel, history.handledLabel, history.handledLabel]);
    expect(historyEntries()[0]?.textContent).toContain(`${history.answer} 4개로 나누기`);
    expect(historyEntries()[1]?.textContent).toContain(
      `${history.answer} ${history.permission.denied}`,
    );
    expect(historyEntries()[2]?.textContent).toContain(
      `${history.answer} ${history.decision.confirmed}`,
    );
    for (const index of [0, 1, 2])
      expect(entryRow(index).getAttribute("aria-expanded")).toBe("false");

    draw(page, { onLoadInputHistory: load });
    await settle();
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("7개면 5개와 「2개 더 보기」를 보이고, 누르면 7개를 모두 보인다", async () => {
    const items = [1, 2, 3, 4, 5, 6, 7].map((n) => pastQuestion(`h-${n}`, n * 10));
    const page = withInput(loadSeededPage(), questionInput);
    draw(page, { onLoadInputHistory: () => Promise.resolve(items) });
    await openSheet(targetRun(page).id);
    expect(historyEntries()).toHaveLength(5);
    const more = dialogButton(history.more.replace("{count}", "2"));
    await press(more);
    expect(historyEntries()).toHaveLength(7);
    expect(historyEntries().at(-1)?.textContent).toContain("질문 h-7");
  });

  it("직접 쓴 답 줄을 펼치면 쓴 글을, Permission 줄을 펼치면 명령과 거절 이유를 보인다", async () => {
    const written = pastQuestion("q-w", 18, {
      title: "러너 라벨을 바꿔도 될까요?",
      choices: ["바꾸기", "그대로 두기"],
      picked: null,
      written: "workflow 쪽 runs-on 만 맞춰 주세요",
    });
    const running: HomeRun = {
      ...baseRun("run-running", "ACME-50"),
      state: "running",
      hadInput: true,
    };
    draw(
      { ...loadSeededPage(), running: [running] },
      { onLoadInputHistory: () => Promise.resolve([written, pastDenied, pastAllowed]) },
    );
    await openSummary("run-running");
    await press(tabNamed(sheet.tabs.question));
    const panel = panelOf(tabNamed(sheet.tabs.question));
    expect(panel.querySelector("hr")).toBeNull();
    expect(panel.querySelector("form")).toBeNull();
    expect(panel.textContent).not.toContain(sheet.question.noneWaiting);
    expect(historyEntries()[0]?.textContent).toContain(`${history.answer} ${history.written}`);
    expect(historyEntries()[2]?.textContent).toContain(
      `${history.answer} ${history.permission.allowedOnRunner}`,
    );

    const writtenLine = history.writtenLine.replace("{text}", "workflow 쪽 runs-on 만 맞춰 주세요");
    expect(panel.textContent).not.toContain(writtenLine);
    await press(entryRow(0));
    expect(entryRow(0).getAttribute("aria-expanded")).toBe("true");
    const picked = historyEntries()[0]?.querySelectorAll("[data-picked]");
    expect([...(picked ?? [])].map((line) => line.textContent)).toEqual([
      `${history.picked} ${writtenLine}`,
    ]);
    expect(historyEntries()[0]?.textContent).toContain("바꾸기");
    expect(historyEntries()[0]?.textContent).toContain("그대로 두기");

    const reasonLine = history.denyReasonLine.replace(
      "{text}",
      "캐시는 지우지 말고 빌드만 다시 해 주세요",
    );
    expect(panel.textContent).not.toContain(reasonLine);
    await press(entryRow(1));
    expect(historyEntries()[1]?.querySelector("pre")?.textContent).toBe(
      "rm -rf .turbo && pnpm build",
    );
    expect(historyEntries()[1]?.textContent).toContain(reasonLine);
  });

  it("보낸 답은 맨 위 보낸 줄에 남고, 다음 질문이 오면 지난 목록 첫 줄로 내려간다", async () => {
    const older = pastQuestion("q-0", 30);
    const answered = pastQuestion("q-1", 1, {
      title: "재시도 간격을 바꿀까요?",
      picked: "지수 백오프",
    });
    let stored: InputHistoryItem[] = [older];
    const load = vi.fn<InputHistoryLoader>(() => Promise.resolve(stored));
    const page = withInput(loadSeededPage(), questionInput);
    const runId = targetRun(page).id;
    draw(page, { onLoadInputHistory: load });
    await openSheet(runId);
    await sendQuestion();
    stored = [answered, older];
    const delivered: HomePage = {
      ...withoutRun(page),
      running: [
        {
          ...baseRun(runId, KEY),
          state: "running",
          lastAnswer: {
            questionId: toQuestionId("q-1"),
            text: "지수 백오프",
            sentAt: "2026-11-30T00:59:00.000Z",
          },
        },
      ],
    };
    draw(delivered, { onLoadInputHistory: load });
    await settle();
    const sent = () => dialog()?.querySelector<HTMLElement>("[data-question-sent]");
    expect(sent()?.getAttribute("data-question-sent")).toBe("delivered");
    expect(historyEntries().map((entry) => entry.textContent)).toEqual([
      expect.stringContaining("질문 q-0"),
    ]);
    const list = dialog()?.querySelector("[data-input-history]");
    expect(
      (sent()?.compareDocumentPosition(list ?? document.body) ?? 0) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    const next: InputWait = { ...questionInput, questionId: "q-2", body: "로그를 남길까요?" };
    draw(withInput(page, next), { onLoadInputHistory: load });
    await settle();
    expect(sent()).toBeNull();
    expect(dialog()?.querySelector("form[data-question]")).not.toBeNull();
    expect(historyEntries().map((entry) => entry.textContent)).toEqual([
      expect.stringContaining("재시도 간격을 바꿀까요?"),
      expect.stringContaining("질문 q-0"),
    ]);
  });

  function runningWithInput(): HomePage {
    const running: HomeRun = {
      ...baseRun("run-running", "ACME-50"),
      state: "running",
      hadInput: true,
    };
    return { ...loadSeededPage(), running: [running] };
  }

  it("Human Check 줄은 고친 결정을 답으로 보이고, 펼치면 요청 글과 함께 보낸 말을 보인다", async () => {
    const check: InputHistoryItem = {
      ...pastCheck,
      decision: "changes-requested",
      answer: "고쳐 주세요",
      note: "로그인 버튼이 안 보여요",
    };
    draw(runningWithInput(), { onLoadInputHistory: () => Promise.resolve([check]) });
    await openSummary("run-running");
    await press(tabNamed(sheet.tabs.question));
    expect(historyEntries()[0]?.textContent).toContain(
      `${history.answer} ${history.decision.changesRequested}`,
    );
    await press(entryRow(0));
    expect(historyEntries()[0]?.textContent).toContain("미리보기에서 로그인 화면을 확인해 주세요");
    expect(historyEntries()[0]?.textContent).toContain(
      history.noteLine.replace("{text}", "로그인 버튼이 안 보여요"),
    );
  });

  it("기다리는 입력도 지난 기록도 없으면 1번 일감의 빈 안내를 보인다", async () => {
    draw(runningWithInput(), { onLoadInputHistory: () => Promise.resolve([]) });
    await openSummary("run-running");
    await press(tabNamed(sheet.tabs.question));
    const panel = panelOf(tabNamed(sheet.tabs.question));
    expect(panel.textContent).toBe(sheet.question.noneWaiting);
    expect(panel.querySelector("[data-input-history]")).toBeNull();
  });

  it("불러오지 못하면 안내와 다시 시도를 보이고, 다시 시도하면 목록을 그린다", async () => {
    let fail = true;
    const load = vi.fn<InputHistoryLoader>(() =>
      fail ? Promise.reject(new Error("offline")) : Promise.resolve([pastDenied]),
    );
    draw(runningWithInput(), { onLoadInputHistory: load });
    await openSummary("run-running");
    await press(tabNamed(sheet.tabs.question));
    const panel = panelOf(tabNamed(sheet.tabs.question));
    expect(panel.querySelector('[role="status"]')?.textContent).toBe(history.failed);
    fail = false;
    await press(dialogButton(history.retry));
    expect(load).toHaveBeenCalledTimes(2);
    expect(historyEntries()).toHaveLength(1);
    expect(panel.textContent).not.toContain(history.failed);
  });

  it("지금 Permission 과 id 가 같은 지난 질문은 목록에서 빼지 않는다", async () => {
    const page = withInput(loadSeededPage(), { ...permissionInput, promptId: "same-id" });
    draw(page, { onLoadInputHistory: () => Promise.resolve([pastQuestion("same-id", 5)]) });
    await openSummary(targetRun(page).id);
    await press(tabNamed(sheet.tabs.question));
    expect(panelOf(tabNamed(sheet.tabs.question)).textContent).toContain(
      homeJson.permission.sendWithoutReason,
    );
    expect(historyEntries()).toHaveLength(1);
  });
});

describe("「런」 탭의 지나온 일(GAN-44)", () => {
  const timeline = sheet.timeline;
  const at = (minute: number) => new Date(Date.parse(TIMELINE_NOW) - (60 - minute) * 60_000);
  const iso = (minute: number) => at(minute).toISOString();
  const REPORT_DONE = "재시도 간격을 지수 백오프로 바꾸고 시험을 더했어요.";
  const REPORT_LEFT = "문서 갱신이에요.";
  const longReport = `${REPORT_DONE} ${"설명을 길게 덧붙였어요. ".repeat(8)}남은 일은 ${REPORT_LEFT}`;

  const runningRun: HomeRun = { ...baseRun("run-running", "ACME-50"), state: "running" };

  function busyTimeline(): PanelTimeline {
    return {
      now: TIMELINE_NOW,
      events: [
        { kind: "assigned", blockers: [toTicketKey("ACME-48")], at: iso(1) },
        {
          kind: "started",
          runner: "runner-1",
          agent: toAgentId("claude"),
          waitMs: 60_000,
          branch: "acme/acme-50",
          at: iso(2),
        },
        {
          kind: "question",
          title: "재시도 간격을 바꿀까요?",
          body: "재시도 간격을 바꿀까요?\n\n지금은 1초예요.",
          at: iso(3),
        },
        { kind: "answer", text: "지수 백오프", at: iso(4) },
        { kind: "permission", detail: "git push --force", at: iso(5) },
        { kind: "denied", reason: "force push 는 안 돼요", at: iso(6) },
        { kind: "pr-opened", displayId: "#50", at: iso(7) },
      ],
    };
  }

  function runPanel(): HTMLElement {
    return panelOf(tabNamed(sheet.tabs.run));
  }

  function eventTitles(): string[] {
    return [...runPanel().querySelectorAll("[data-event]")].map(
      (item) => item.querySelector("span + div > div > span")?.textContent ?? "",
    );
  }

  async function openRunning(load: PanelTimeline | PanelTimelineLoader) {
    const onLoadTimeline = typeof load === "function" ? load : () => Promise.resolve(load);
    draw({ ...loadSeededPage(), running: [runningRun] }, { onLoadTimeline });
    await openSummary(runningRun.id);
  }

  it("「런」 탭이 보일 때 한 번 읽고 사건 문장을 해요체로 시간 순서대로 그린다", async () => {
    const load = vi.fn<PanelTimelineLoader>(() => Promise.resolve(busyTimeline()));
    draw({ ...loadSeededPage(), running: [runningRun] }, { onLoadTimeline: load });
    expect(load).not.toHaveBeenCalled();
    await openSummary(runningRun.id);
    expect(load.mock.calls).toEqual([[runningRun.id]]);
    await press(dialogButton(timeline.more.replace("{count}", "4")));
    expect(eventTitles()).toEqual([
      timeline.assigned,
      timeline.started.replace("{runner}", "runner-1").replace("{agent}", "Claude Code"),
      timeline.question,
      timeline.answer,
      timeline.permission,
      timeline.denied,
      timeline.prOpened.replace("{pr}", "#50"),
      timeline.working,
    ]);
    const text = runPanel().textContent;
    expect(text).toContain(timeline.assignedBlockers.replace("{keys}", "ACME-48"));
    expect(text).toContain(
      timeline.started.replace("{runner}", "runner-1").replace("{agent}", "Claude Code"),
    );
    expect(text).toContain("acme/acme-50");
  });

  it("사건이 7개 이상이면 처음 1개와 마지막 3개와 「N개 더 보기」만 보이고, 누르면 모두, 「접기」로 다시 접는다", async () => {
    await openRunning(busyTimeline());
    const all = busyTimeline().events.length + 1;
    expect(runPanel().querySelectorAll("[data-event]")).toHaveLength(4);
    const more = timeline.more.replace("{count}", String(all - 4));
    expect(eventTitles()[0]).toBe(timeline.assigned);
    expect(eventTitles().at(-1)).toBe(timeline.working);
    await press(dialogButton(more));
    expect(runPanel().querySelectorAll("[data-event]")).toHaveLength(all);
    expect(runPanel().querySelector("[data-folded-gap]")).toBeNull();
    await press(dialogButton(timeline.collapse));
    expect(runPanel().querySelectorAll("[data-event]")).toHaveLength(4);
    expect(dialogButton(more)).toBeDefined();
  });

  it("질문 사건에는 답하는 칸과 버튼이 없다", async () => {
    await openRunning({ now: TIMELINE_NOW, events: busyTimeline().events.slice(0, 4) });
    const question = runPanel().querySelector('[data-event="question"]');
    expect(question?.textContent).toContain(timeline.question);
    expect(question?.textContent).toContain("재시도 간격을 바꿀까요?");
    expect(question?.querySelector("input, textarea")).toBeNull();
    expect(
      [...(question?.querySelectorAll("button") ?? [])].map((button) => button.textContent),
    ).toEqual([timeline.expand]);
    expect(runPanel().querySelector('input[type="radio"], textarea')).toBeNull();
  });

  it("Human Check 사건을 「자세히」로 펼치면 라벨 글자 대신 「확인할 것」 구조를 보인다(GAN-55)", async () => {
    const body = [
      "PR #12 머지 확인",
      "설정 화면과 알림 연결 이전",
      "",
      "Status: 판정 통과, head 1a2b3c4",
      "",
      "Check:",
      "- 설정 화면 캡처 (PR 본문)",
      "",
      "Risk: 되돌리기 쉬워요 · PR revert",
      "",
      "Refs: https://github.com/acme/app/pull/12, docs/guide/settings-guide.md",
    ].join("\n");
    await openRunning({
      now: TIMELINE_NOW,
      events: [{ kind: "human-check", title: "PR #12 머지 확인", body, at: iso(3) }],
    });
    const check = runPanel().querySelector('[data-event="human-check"]');
    expect(check?.querySelector("[data-human-check-brief]")).toBeNull();
    await press(dialogButton(timeline.expand));
    const brief = check?.querySelector("[data-human-check-brief]");
    expect(brief).not.toBeNull();
    const text = brief?.textContent ?? "";
    for (const label of ["Status:", "Check:", "Risk:", "Refs:"]) expect(text).not.toContain(label);
    expect(text).not.toContain("PR #12 머지 확인");
    expect(text).toContain("설정 화면과 알림 연결 이전");
    expect(text).toContain(questionJson.humanCheck.checks);
    expect(brief?.querySelector("ol")?.textContent).toContain("설정 화면 캡처");
    expect(brief?.querySelector("[data-check-note]")?.textContent).toBe("PR 본문");
    expect(brief?.querySelector('[data-status-look="result"]')?.textContent).toContain("✓");
    expect(brief?.querySelector("[data-human-check-effect]")?.textContent).toBe(
      "되돌리기 쉬워요 · PR revert",
    );
    expect(text).toContain("settings-guide.md");
    expect(text).not.toContain("docs/guide/");
  });

  it("긴 보고는 「자세히」로 펼치고, 「남은 일」 문장은 펼친 쪽 상자에 따로 묶는다", async () => {
    const succeededRun = endedRun("run-ended", "ACME-30");
    draw(
      { ...loadSeededPage(), endedRecently: [succeededRun] },
      {
        onLoadTimeline: () =>
          Promise.resolve({
            now: TIMELINE_NOW,
            events: [
              {
                kind: "ended",
                agentResult: "reported-success",
                outcome: "succeeded",
                report: longReport,
                at: iso(30),
              },
            ],
          }),
      },
    );
    await openSummary(succeededRun.id);
    const ended = runPanel().querySelector('[data-event="succeeded"]');
    expect(ended?.textContent).toContain(timeline.ended["reported-success"]);
    expect(ended?.querySelector("[data-clamped-text]")?.getAttribute("data-clamped-text")).toBe(
      "closed",
    );
    expect(ended?.textContent).not.toContain(REPORT_LEFT);
    expect(ended?.querySelector("[data-report-left]")).toBeNull();
    await press(dialogButton(timeline.expand));
    expect(ended?.querySelector("[data-clamped-text]")?.getAttribute("data-clamped-text")).toBe(
      "open",
    );
    const left = ended?.querySelector("[data-report-left]");
    expect(left?.textContent).toBe(`${timeline.left}${REPORT_LEFT}`);
    expect(dialogButton(timeline.collapse)).toBeDefined();
  });

  it("「남은 일」이 없어도 2줄을 넘치는 보고에는 「자세히」를 달고, 넘치지 않으면 달지 않는다", async () => {
    const tall = vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockReturnValue(80);
    const box = vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(40);
    const report = (text: string): PanelTimeline => ({
      now: TIMELINE_NOW,
      events: [
        {
          kind: "ended",
          agentResult: "reported-success",
          outcome: "succeeded",
          report: text,
          at: iso(30),
        },
      ],
    });
    const ended = endedRun("run-ended", "ACME-30");
    draw(
      { ...loadSeededPage(), endedRecently: [ended] },
      { onLoadTimeline: () => Promise.resolve(report(REPORT_DONE)) },
    );
    await openSummary(ended.id);
    expect(dialogButton(timeline.expand)).toBeDefined();
    await press(dialogButton(sheet.close));
    tall.mockReturnValue(40);
    await openSummary(ended.id);
    const toggles = [...runPanel().querySelectorAll("[data-clamped-text] button")];
    expect(toggles).toHaveLength(0);
    tall.mockRestore();
    box.mockRestore();
  });

  it("도는 런은 꼬리에 「일하고 있어요」를 보인다", async () => {
    await openRunning(emptyTimeline);
    const tail = runPanel().querySelector("[data-event-live]");
    expect(tail?.textContent).toContain(timeline.working);
  });

  it("질문을 기다리는 런은 꼬리에 「답을 기다려요」를 보인다", async () => {
    const page = withInput(loadSeededPage(), questionInput);
    draw(page);
    await openSummary(targetRun(page).id);
    expect(runPanel().querySelector("[data-event-live]")?.textContent).toContain(
      timeline.waitingAnswer,
    );
  });

  it("Queued 런은 꼬리에 「시작 전」과 선행 티켓을 보인다", async () => {
    const queued: HomeRun = {
      ...baseRun("run-queued", "ACME-40"),
      state: "queued",
      runner: null,
      executionMs: null,
      queuedReason: {
        kind: "blockers-waiting",
        blockers: [
          { key: "ACME-38", title: "선행", stateName: "In Progress", stateCategory: "started" },
        ],
      },
    };
    draw({ ...loadSeededPage(), queued: [queued] });
    await openSummary(queued.id);
    const tail = runPanel().querySelector("[data-event-live]");
    expect(tail?.textContent).toContain(timeline.notStarted);
    expect(tail?.textContent).toContain("ACME-38");
  });

  it("못 읽으면 안내와 「다시 시도」를 보이고, 다시 시도하면 사건을 그린다", async () => {
    let fail = true;
    const load = vi.fn<PanelTimelineLoader>(() =>
      fail ? Promise.reject(new Error("offline")) : Promise.resolve(busyTimeline()),
    );
    await openRunning(load);
    expect(runPanel().querySelector('[role="status"]')?.textContent).toBe(timeline.failed);
    fail = false;
    await press(dialogButton(timeline.retry));
    expect(load).toHaveBeenCalledTimes(2);
    expect(runPanel().querySelectorAll("[data-event]").length).toBeGreaterThan(0);
  });

  it("다시 읽다 못 읽으면 지난 사건을 둔 채 안내와 「다시 시도」를 함께 보인다", async () => {
    let fail = false;
    const load = vi.fn<PanelTimelineLoader>(() =>
      fail ? Promise.reject(new Error("offline")) : Promise.resolve(busyTimeline()),
    );
    const page = withInput(loadSeededPage(), questionInput);
    draw(page, { onLoadTimeline: load });
    await openSummary(targetRun(page).id);
    fail = true;
    draw(withInput(page, { ...questionInput, answered: true }), { onLoadTimeline: load });
    await settle();
    expect(load).toHaveBeenCalledTimes(2);
    expect(runPanel().querySelectorAll("[data-event]").length).toBeGreaterThan(0);
    expect(runPanel().querySelector('[role="status"]')?.textContent).toBe(timeline.failed);
    expect(dialogButton(timeline.retry)).toBeDefined();
  });

  it("런이 바뀌면 다시 읽는다", async () => {
    const load = vi.fn<PanelTimelineLoader>(() => Promise.resolve(emptyTimeline));
    const page = withInput(loadSeededPage(), questionInput);
    draw(page, { onLoadTimeline: load });
    await openSummary(targetRun(page).id);
    expect(load).toHaveBeenCalledTimes(1);
    draw(withInput(page, { ...questionInput, answered: true }), { onLoadTimeline: load });
    await settle();
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("보고 없이 끝난 런은 끝 사건 아래에 '터미널 끝부분 보기 ›' 링크가 있고 런 상세의 로그 탭으로 간다(GAN-125 E3)", async () => {
    const stopped: HomeRun = {
      ...baseRun("run-stopped", "ACME-42"),
      state: "ended",
      agentResult: "ended-without-report",
      prState: "none",
      prReadError: null,
      summary: "failed",
      todoCleared: null,
      endedAt: TIMELINE_NOW,
      endedAgoMs: 60_000,
    };
    draw(
      { ...loadSeededPage(), attention: [{ kind: "run", run: stopped }], endedRecently: [stopped] },
      {
        onLoadTimeline: () =>
          Promise.resolve({
            now: TIMELINE_NOW,
            events: [
              {
                kind: "ended",
                agentResult: "ended-without-report",
                outcome: "failed",
                report: null,
                at: iso(30),
              },
            ],
          }),
      },
    );
    await openSummary(stopped.id);
    const ended = runPanel().querySelector('[data-event="failed"]');
    expect(ended?.textContent).toContain(timeline.ended["ended-without-report"]);
    const link = ended?.querySelector<HTMLAnchorElement>("[data-log-tail-link] a");
    expect(link?.textContent).toBe(`${timeline.logTail} ›`);
    expect(link?.querySelector('[aria-hidden="true"]')?.textContent).toBe(" ›");
    expect(link?.hasAttribute("data-standalone")).toBe(true);
    expect(link?.getAttribute("href")).toMatch(/^\/runs\/run-stopped\?ws=ws-commerce#log$/);
  });

  it("보고를 남기고 실패한 런에는 터미널 링크를 두지 않는다(GAN-125 E3)", async () => {
    const failed: HomeRun = {
      ...baseRun("run-reported", "ACME-43"),
      state: "ended",
      agentResult: "reported-failure",
      prState: "none",
      prReadError: null,
      summary: "failed",
      todoCleared: null,
      endedAt: TIMELINE_NOW,
      endedAgoMs: 60_000,
    };
    draw(
      { ...loadSeededPage(), attention: [{ kind: "run", run: failed }], endedRecently: [failed] },
      {
        onLoadTimeline: () =>
          Promise.resolve({
            now: TIMELINE_NOW,
            events: [
              {
                kind: "ended",
                agentResult: "reported-failure",
                outcome: "failed",
                report: "시험이 깨졌어요.",
                at: iso(30),
              },
            ],
          }),
      },
    );
    await openSummary(failed.id);
    expect(runPanel().querySelector("[data-log-tail-link]")).toBeNull();
  });

  it("Failed 런은 「런」 탭 아래에 「Tickets에서 다시 맡기기」와 「확인했어요」가 그대로 있다", async () => {
    const failed: HomeRun = {
      ...baseRun("run-failed", "ACME-41"),
      state: "ended",
      agentResult: "reported-failure",
      prState: "none",
      prReadError: null,
      summary: "failed",
      todoCleared: null,
      endedAt: TIMELINE_NOW,
      endedAgoMs: 60_000,
    };
    draw(
      { ...loadSeededPage(), attention: [{ kind: "run", run: failed }], endedRecently: [failed] },
      {
        onLoadTimeline: () =>
          Promise.resolve({
            now: TIMELINE_NOW,
            events: [
              {
                kind: "ended",
                agentResult: "reported-failure",
                outcome: "failed",
                report: "테스트 하나를 고치지 못했어요.",
                at: iso(30),
              },
            ],
          }),
      },
    );
    await openSummary(failed.id);
    const panel = runPanel();
    expect(panel.querySelector('[data-event="failed"]')?.textContent).toContain(
      timeline.ended["reported-failure"],
    );
    const timelineBlock = panel.querySelector("[data-run-timeline]");
    const retry = [...panel.querySelectorAll("button")].find(
      (button) => shownText(button) === runJson.failedRun.retry,
    );
    if (timelineBlock === null || retry === undefined) throw new Error("no timeline or retry");
    expect(timelineBlock.compareDocumentPosition(retry) & Node.DOCUMENT_POSITION_FOLLOWING).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    expect(retry.parentElement).toBe(clearButton().parentElement);
  });
});

describe("Dashboard 런 패널 행동(GAN-122)", () => {
  const timeline = sheet.timeline;
  const PANEL_NOW = "2026-11-23T06:00:00.000Z";
  const minutesBefore = (minutes: number) =>
    new Date(Date.parse(PANEL_NOW) - minutes * 60_000).toISOString();
  const started = {
    kind: "started" as const,
    runner: "runner-1",
    agent: toAgentId("claude"),
    waitMs: 60_000,
    branch: "acme/acme-60",
    at: minutesBefore(50),
  };
  const pausedRun: HomeRun = {
    ...baseRun("run-paused", "ACME-61"),
    state: "paused",
    pausedMs: 8 * 60_000,
    pauseSource: "runner",
  };
  const runningRun: HomeRun = { ...baseRun("run-running", "ACME-62"), state: "running" };
  const disconnectedRun: HomeRun = {
    ...baseRun("run-off", "ACME-60"),
    state: "disconnected",
    unreachableMs: 27 * 60_000,
  };

  function drawWith(
    run: HomeRun,
    actions: Partial<HomeScreenProps> = {},
    events: PanelTimelineEvent[] = [started],
  ) {
    const page: HomePage = {
      ...loadSeededPage(),
      attention: run.state === "disconnected" ? [{ kind: "run", run }] : [],
      running: run.state === "disconnected" ? [] : [run],
    };
    draw(page, {
      onLoadTimeline: () => Promise.resolve({ now: PANEL_NOW, events }),
      ...actions,
    });
    return page;
  }

  function runPanel(): HTMLElement {
    return panelOf(tabNamed(sheet.tabs.run));
  }

  function lastEvent(): Element | undefined {
    return [...runPanel().querySelectorAll("[data-event]")].at(-1);
  }

  function actionRow(): HTMLElement {
    const row = runPanel().querySelector<HTMLElement>("[data-run-actions]");
    if (row === null) throw new Error("no action row");
    return row;
  }

  function cancelTrigger(): HTMLElement {
    const trigger = [...actionRow().querySelectorAll<HTMLElement>("button")].find(
      (button) => shownText(button) === runJson.cancel.trigger,
    );
    if (trigger === undefined) throw new Error("no cancel trigger");
    return trigger;
  }

  function follows(first: Element, second: Element): boolean {
    return (
      (first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING) ===
      Node.DOCUMENT_POSITION_FOLLOWING
    );
  }

  it("Disconnected 런 패널은 지나온 일 끝에 연결이 끊긴 꼬리 줄을, 그 아래 Runners에서 보기와 위험 글자 런 취소를 둔다(B2)", async () => {
    drawWith(disconnectedRun);
    await openSummary(disconnectedRun.id);
    const tail = lastEvent();
    expect(tail?.getAttribute("data-event")).toBe("disconnected");
    expect(tail?.textContent).toContain(timeline.disconnectedNow);
    expect(tail?.textContent).not.toContain("27분");
    const runners = [...actionRow().querySelectorAll("a")].find(
      (link) => link.textContent === sheet.viewRunners,
    );
    expect(runners?.getAttribute("href")).toBe("/runners?ws=ws-commerce");
    expect(cancelTrigger().getAttribute("data-variant")).toBe("danger");
    const timelineBlock = runPanel().querySelector("[data-run-timeline]");
    if (timelineBlock === null || runners === undefined) throw new Error("no timeline");
    expect(follows(timelineBlock, actionRow())).toBe(true);
    expect(follows(cancelTrigger(), runners)).toBe(true);
  });

  it("Paused 런 패널 지나온 일에 멈춤·재개 사건과 멈춰 있어요 꼬리 줄, 멈춘 이유가 있다(B11)", async () => {
    drawWith(pausedRun, {}, [
      started,
      { kind: "paused", at: minutesBefore(40) },
      { kind: "unpaused", at: minutesBefore(30) },
      { kind: "paused", at: minutesBefore(8) },
    ]);
    await openSummary(pausedRun.id);
    const events = [...runPanel().querySelectorAll("[data-event]")];
    expect(events.map((event) => event.getAttribute("data-event"))).toEqual([
      "started",
      "paused",
      "started",
      "paused",
      "paused",
    ]);
    expect(events[1]?.textContent).toContain(timeline.paused);
    expect(events[2]?.textContent).toContain(timeline.unpaused);
    const tail = lastEvent();
    expect(tail?.textContent).toContain(timeline.pausedNow);
    expect(tail?.textContent).not.toContain("8분");
    expect(tail?.textContent).toContain(domain.pauseSource.runner);
  });

  it("지나온 일 시각은 렌더 때의 지금이 아니라 서버 now 로 그린다(B13)", async () => {
    drawWith(runningRun, {}, [{ ...started, at: minutesBefore(60) }]);
    await openSummary(runningRun.id);
    const time = runPanel().querySelector('[data-event="started"] time');
    expect(time?.getAttribute("datetime")).toBe(minutesBefore(60));
    expect(time?.textContent).toMatch(/ 05:00$/);
    expect(time?.textContent).not.toContain("11월");
  });

  for (const run of [pausedRun, runningRun]) {
    it(`${run.state} 런 패널은 재개·멈추기와 떨어진 행동 줄 왼쪽 끝에 위험 글자 런 취소를 두고 Run 상세와 같은 확인을 거친다(B3)`, async () => {
      const onCancel = vi.fn<(runId: string) => Promise<void>>(() => Promise.resolve());
      drawWith(run, { onCancel });
      await openSummary(run.id);
      const trigger = cancelTrigger();
      expect(trigger.getAttribute("data-variant")).toBe("danger");
      const control = dialogButton(
        run.state === "paused" ? homeJson.card.resume : homeJson.card.pause,
      );
      expect(follows(trigger, control)).toBe(true);
      expect(control.closest("[data-run-actions]")).toBe(actionRow());
      await press(trigger);
      const confirm = [...document.querySelectorAll<HTMLElement>('[role="dialog"] button')].find(
        (button) => shownText(button) === runJson.cancel.confirm,
      );
      expect(document.body.textContent).toContain(runJson.cancel.title);
      if (confirm === undefined) throw new Error("no confirm");
      expect(onCancel).not.toHaveBeenCalled();
      await press(confirm);
      expect(onCancel).toHaveBeenCalledWith(run.id);
    });
  }

  it("재개하는 동안 포커스는 재개하는 중 버튼에 남고, 재개가 끝나 멈추기가 되면 그 버튼에 그대로 있다(B7, GAN-145 R4)", async () => {
    const page = drawWith(pausedRun, { onControl: () => Promise.resolve("requested") });
    await openSummary(pausedRun.id);
    const resume = dialogButton(homeJson.card.resume);
    resume.focus();
    await press(resume);
    const pending: HomeRun = {
      ...pausedRun,
      control: { control: "resume", status: "pending" },
    };
    draw({ ...page, running: [pending] }, { onControl: () => Promise.resolve("requested") });
    await settle();
    expect(document.activeElement).toBe(resume);
    expect(resume.getAttribute("aria-busy")).toBe("true");
    expect(actionRow().querySelector('[role="status"]')?.textContent).toBe(homeJson.card.resuming);
    draw(
      { ...page, running: [{ ...baseRun("run-paused", "ACME-61"), state: "running" }] },
      { onControl: () => Promise.resolve("requested") },
    );
    await settle();
    expect(document.activeElement).toBe(dialogButton(homeJson.card.pause));
  });

  it("카드로 열고 닫는 동안 늦게 도착한 주소의 run 으로 패널을 다시 열지 않고, 그 뒤 딥링크는 연다(B12)", async () => {
    const onOpenRunChange = vi.fn<(runId: string | undefined) => void>();
    const page = drawWith(runningRun, { onOpenRunChange });
    await openSummary(runningRun.id);
    expect(onOpenRunChange).toHaveBeenLastCalledWith(runningRun.id);
    await press(dialogButton(sheet.close));
    expect(onOpenRunChange).toHaveBeenLastCalledWith(undefined);
    const drawUrl = (openRunId: HomeRun["id"] | undefined) =>
      draw(page, {
        onLoadTimeline: () => Promise.resolve({ now: PANEL_NOW, events: [started] }),
        onOpenRunChange,
        openRunId,
      });
    drawUrl(runningRun.id);
    await settle();
    expect(dialog()?.hasAttribute("data-open")).not.toBe(true);
    drawUrl(undefined);
    await settle();
    drawUrl(runningRun.id);
    await settle();
    expect(dialog()?.hasAttribute("data-open")).toBe(true);
  });

  it("Permission 거절 이유가 비어 있으면 버튼 이름이 이유 없이 거절하기다(B4)", async () => {
    const page = withInput(loadSeededPage(), permissionInput);
    draw(page);
    await openSheet(targetRun(page).id);
    expect(dialogButton(homeJson.permission.sendWithoutReason)).toBeDefined();
    const input = dialog()?.querySelector<HTMLInputElement>('input[name="reason"]');
    if (input === null || input === undefined) throw new Error("no reason input");
    await act(async () => {
      Reflect.set(HTMLInputElement.prototype, "value", "  ", input);
      input.dispatchEvent(new Event("input", { bubbles: true }));
      await Promise.resolve();
    });
    expect(dialogButton(homeJson.permission.sendWithoutReason)).toBeDefined();
    await act(async () => {
      Reflect.set(HTMLInputElement.prototype, "value", "force push 는 안 돼요", input);
      input.dispatchEvent(new Event("input", { bubbles: true }));
      await Promise.resolve();
    });
    expect(dialogButton(homeJson.permission.send)).toBeDefined();
  });

  function confirmButton(name: string): HTMLElement {
    const button = [...document.querySelectorAll<HTMLElement>('[role="dialog"] button')].find(
      (candidate) => shownText(candidate) === name,
    );
    if (button === undefined) throw new Error(`no confirm button ${name}`);
    return button;
  }

  for (const run of [pausedRun, runningRun, disconnectedRun]) {
    it(`${run.state} 런 패널에서 런 취소가 끝나면 포커스가 패널 제목으로 가고 body 에 남지 않는다(GAN-137 H1)`, async () => {
      drawWith(run, { onCancel: () => Promise.resolve() });
      await openSummary(run.id);
      await press(cancelTrigger());
      await press(confirmButton(runJson.cancel.confirm));
      const title = dialog()?.querySelector("[data-sheet-title]");
      expect(title).not.toBeNull();
      expect(document.activeElement).toBe(title);
      expect(document.activeElement).not.toBe(document.body);
    });
  }

  it("런 취소 확인의 물러나기는 Settings 위험 확인과 같은 그대로 두기이고 위험 버튼 이름은 그대로다(GAN-137 H2)", async () => {
    expect(runJson.cancel.dismiss).toBe("그대로 두기");
    expect(runJson.cancel.dismiss).toBe(settingsJson.mobile.phone.cancel);
    expect(runJson.cancel.confirm).toBe("런 취소하기");
    drawWith(pausedRun);
    await openSummary(pausedRun.id);
    await press(cancelTrigger());
    const names = [...document.querySelectorAll('[role="dialog"] button')].map(shownText);
    expect(names).toContain(runJson.cancel.dismiss);
    expect(names).toContain(runJson.cancel.confirm);
    await press(confirmButton(runJson.cancel.dismiss));
    expect(document.body.textContent).not.toContain(runJson.cancel.title);
  });

  it("멈춘 이유가 기본값인 Paused 런은 지나온 일에 멈췄어요가 한 번만 나온다(GAN-137 H3)", async () => {
    const operatorPaused: HomeRun = { ...pausedRun, pauseSource: "operator" };
    drawWith(operatorPaused, {}, [started, { kind: "paused", at: minutesBefore(8) }]);
    await openSummary(operatorPaused.id);
    const timelineText = runPanel().querySelector("[data-run-timeline]")?.textContent ?? "";
    expect(domain.pauseSource.operator).toBe(timeline.paused);
    expect(timelineText.split(timeline.paused).length - 1).toBe(1);
    const tail = lastEvent();
    expect(tail?.textContent).toContain(timeline.pausedNow);
    expect(tail?.textContent).not.toContain("8분");
  });

  function headStatus(): Element | null | undefined {
    return dialog()?.querySelector("[data-sheet-title]")?.parentElement?.previousElementSibling
      ?.firstElementChild;
  }

  it("Disconnected 런 패널 머리에도 다른 상태와 같은 자리, 상태 알약 옆에 닿지 않은 시간이 있다(GAN-137 H5)", async () => {
    drawWith(disconnectedRun);
    await openSummary(disconnectedRun.id);
    const disconnected = [...(headStatus()?.children ?? [])].map((child) => child.textContent);
    expect(disconnected).toEqual([
      expect.any(String),
      sheet.since.unreachable.replace("{elapsed}", "27분"),
    ]);
    await press(dialogButton(sheet.close));
    drawWith(pausedRun);
    await openSummary(pausedRun.id);
    expect([...(headStatus()?.children ?? [])].map((child) => child.textContent)).toEqual([
      expect.any(String),
      sheet.since.paused.replace("{elapsed}", "8분"),
    ]);
  });
});
