// @vitest-environment jsdom
import type { AppDashboard } from "@ganger/api";
import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { SafeAreaInsetsContext, SafeAreaProvider } from "react-native-safe-area-context";
import { afterEach, describe, expect, it, vi } from "vitest";

import { busySnapshot, emptySnapshot } from "../demo/data";
import { floatingBar, space, topChrome } from "../design/tokens";
import { InputHandled, snapshotWithHandled, useHandledInputs } from "../runs/handled-inputs";
import { demoRunDetail, demoRunPort } from "../runs/run-port";
import type { RunPort, RunWriteOutcome } from "../runs/run-port";
import type { MobileSnapshot } from "../screen-model";
import { DashboardScreen, INITIAL_DASHBOARD_VIEW } from "./dashboard-screen";
import type { DashboardView } from "./dashboard-screen";
import type { ColumnKey } from "./model";

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);

const NOW = new Date("2026-11-23T03:00:00.000Z");
const busy = busySnapshot(NOW);

function withDone(rest: AppDashboard["columns"]["done"]["rest"]): MobileSnapshot {
  return {
    ...busy,
    dashboardFor: (workspaceId) => {
      const dashboard = busy.dashboardFor(workspaceId);
      if (dashboard === null) return null;
      return {
        ...dashboard,
        columns: { ...dashboard.columns, done: { ...dashboard.columns.done, rest } },
      };
    },
  };
}

const busyDone = busy.dashboardFor("all")?.columns.done.rest ?? [];
const sixEnded = [
  ...busyDone,
  ...busyDone.slice(0, 1).map((run) => ({ ...run, id: `${run.id}-more`, ticketKey: "ACME-999" })),
];

const cleanups: Array<() => void> = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
  vi.restoreAllMocks();
});

function Harness({
  snapshot,
  column,
  port,
  bottomInset,
  todoOnly,
}: {
  snapshot: MobileSnapshot;
  column: ColumnKey;
  port: RunPort;
  bottomInset: number;
  todoOnly: boolean;
}) {
  const [view, setView] = useState<DashboardView>({
    ...INITIAL_DASHBOARD_VIEW,
    column,
    todoOnly,
  });
  const handled = useHandledInputs({ dashboards: snapshot, notifications: snapshot });
  return (
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 0, left: 0, right: 0, bottom: 0 },
      }}
    >
      <SafeAreaInsetsContext.Provider value={{ top: 0, left: 0, right: 0, bottom: bottomInset }}>
        <InputHandled.Provider value={handled.mark}>
          <DashboardScreen
            snapshot={snapshotWithHandled(snapshot, handled)}
            view={view}
            onViewChange={setView}
            onOpenRunners={() => undefined}
            onOpenSettings={() => undefined}
            port={port}
          />
        </InputHandled.Provider>
      </SafeAreaInsetsContext.Provider>
    </SafeAreaProvider>
  );
}

async function mount({
  snapshot = busy,
  column = "running",
  port = demoRunPort,
  bottomInset = 0,
  todoOnly = true,
}: {
  snapshot?: MobileSnapshot;
  column?: ColumnKey;
  port?: RunPort;
  bottomInset?: number;
  todoOnly?: boolean;
} = {}) {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  cleanups.push(() => {
    act(() => root.unmount());
    host.remove();
  });
  await act(async () => {
    root.render(
      <Harness
        snapshot={snapshot}
        column={column}
        port={port}
        bottomInset={bottomInset}
        todoOnly={todoOnly}
      />,
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  return host;
}

async function press(element: Element | null | undefined) {
  if (element === null || element === undefined) throw new Error("element not found");
  await act(async () => {
    element.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

const tab = (name: string) =>
  [...document.body.querySelectorAll('[data-testid="tab-bar"] [role="tab"]')].find((item) =>
    item.textContent.includes(name),
  );

const byLabel = (label: string) => document.body.querySelector(`[aria-label="${label}"]`);

const scrollContentOf = (host: HTMLElement, heading: string) => {
  const title = [...host.querySelectorAll('[role="heading"]')].find(
    (node) => node.textContent === heading,
  );
  const content = title?.parentElement?.parentElement;
  if (!(content instanceof HTMLElement)) throw new Error("scroll content not found");
  return content;
};

describe("떠 있는 막대와 스크롤 아래 여백(GAN-62)", () => {
  it("막대가 있으면 아래 여백은 막대 높이와 띄움 간격, 안전 영역을 더한 값이라 마지막 카드가 덮이지 않는다", async () => {
    const host = await mount({ column: "running", bottomInset: 34 });
    expect(host.querySelector('[data-testid="tab-bar"]')).not.toBeNull();
    const content = getComputedStyle(scrollContentOf(host, "Running"));
    const covered = floatingBar.height + floatingBar.float + 34;
    expect(content.paddingBottom).toBe(`${covered}px`);
    const bar = getComputedStyle(host.querySelector('[data-testid="tab-bar"]') ?? host);
    expect(parseFloat(bar.bottom) + parseFloat(bar.height)).toBe(covered);
  });

  it("막대가 없으면 지금처럼 안전 영역에 16을 더한다", async () => {
    const host = await mount({ snapshot: emptySnapshot(), bottomInset: 34 });
    expect(host.querySelector('[data-testid="tab-bar"]')).toBeNull();
    const content = getComputedStyle(scrollContentOf(host, "Dashboard"));
    expect(content.paddingBottom).toBe(`${34 + space.s4}px`);
  });
});

describe("떠 있는 글래스 머리(GAN-63)", () => {
  it("알림·Runners·설정 버튼은 한 묶음 안에 있고 이름과 배지·점은 그대로다", async () => {
    const host = await mount();
    const group = host.querySelector('[data-testid="dashboard-actions"]');
    if (group === null) throw new Error("actions group not found");
    const buttons = [...group.querySelectorAll('[role="button"]')];
    expect(buttons.map((button) => button.getAttribute("aria-label"))).toEqual([
      "알림, 처리할 일 5개",
      "Runners, 문제 러너 2대",
      "설정",
    ]);
    expect(buttons[0]?.querySelector('[data-testid="todo-badge"]')?.textContent).toBe("5");
    expect(buttons[1]?.querySelector('[data-testid="problem-dot"]')).not.toBeNull();
    expect(group.querySelector('[aria-label^="Workspace"]')).toBeNull();
  });

  it("머리는 읽는 순서로 스크롤 내용 앞이고 화면에서는 그 위에 떠 있으며 스크롤 내용의 첫 줄은 머리 아래에서 시작한다", async () => {
    const host = await mount();
    const header = host.querySelector('[data-testid="dashboard-header"]');
    if (header === null) throw new Error("header not found");
    const headerStyle = getComputedStyle(header);
    expect(headerStyle.position).toBe("absolute");
    expect(headerStyle.top).toBe("0px");
    expect(headerStyle.minHeight).toBe(`${topChrome.height}px`);
    const content = scrollContentOf(host, "Running");
    expect(content.contains(header)).toBe(false);
    expect(header.compareDocumentPosition(content) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(Number(headerStyle.zIndex)).toBeGreaterThan(0);
    expect(headerStyle.pointerEvents).toBe("none");
    const workspace = host.querySelector('[data-testid="picker-capsule"]')?.parentElement;
    if (!(workspace instanceof HTMLElement)) throw new Error("workspace slot not found");
    expect(getComputedStyle(workspace).pointerEvents).toBe("none");
    expect(getComputedStyle(content).paddingTop).toBe(`${topChrome.height}px`);
  });

  it("머리 뒤 위 가장자리에 머리보다 조금 긴 페이드를 깐다", async () => {
    const host = await mount({ snapshot: emptySnapshot() });
    const fade = host.querySelector('[data-testid="top-edge-fade"]');
    if (fade === null) throw new Error("fade not found");
    const style = getComputedStyle(fade);
    expect(style.position).toBe("absolute");
    expect(style.top).toBe("0px");
    expect(style.height).toBe(`${topChrome.height + topChrome.fadeExtent}px`);
    expect(style.pointerEvents).toBe("none");
  });
});

describe("Dashboard 탭과 목록(GAN-40)", () => {
  it("Queued에서는 「처리할 일만」 칩을 숨기고 처리할 일만 골라 둔 필터도 적용하지 않는다", async () => {
    const host = await mount({ column: "queued" });
    expect(host.textContent).not.toContain("처리할 일만");
    expect(host.querySelector('[role="radiogroup"][aria-label="보일 카드"]')).toBeNull();
    expect(host.textContent).not.toContain("처리할 일이 없어요");
    expect(host.textContent).toContain("ACME-");
  });

  it("Running에서는 「처리할 일만」 칩을 보인다", async () => {
    const host = await mount({ column: "running" });
    expect(host.querySelector('[role="radiogroup"][aria-label="보일 카드"]')).not.toBeNull();
  });

  it("Done에 끝난 런이 5개를 넘으면 목록 끝에 「최근 5개만 보여요」를 두고 개수는 전체를 센다", async () => {
    const host = await mount({ snapshot: withDone(sixEnded), column: "done" });
    await press(byLabel("전체"));
    expect(host.textContent).toContain("최근 5개만 보여요");
    expect(host.querySelector('[data-testid="dashboard-count-row"]')?.textContent).toContain("7개");
  });

  it("Done에 끝난 런이 5개 이하이면 「최근 5개만 보여요」를 두지 않는다", async () => {
    const host = await mount({ snapshot: withDone(busyDone), column: "done" });
    await press(byLabel("전체"));
    expect(host.textContent).not.toContain("최근 5개만 보여요");
  });

  it("탭을 바꾸거나 고른 탭을 다시 누르면 목록을 맨 위로 보낸다", async () => {
    const scroll = vi.fn<(options: ScrollToOptions) => void>();
    Reflect.set(HTMLElement.prototype, "scroll", scroll);
    cleanups.push(() => Reflect.deleteProperty(HTMLElement.prototype, "scroll"));
    await mount({ column: "running" });
    await press(tab("Done"));
    expect(scroll).toHaveBeenLastCalledWith(expect.objectContaining({ top: 0 }));
    expect(tab("Done")?.getAttribute("aria-selected")).toBe("true");
    scroll.mockClear();
    await press(tab("Done"));
    expect(scroll).toHaveBeenCalledWith(expect.objectContaining({ top: 0 }));
  });

  it("끝난 런 줄의 접근 이름에 PR 문제를 넣는다", async () => {
    const first = busyDone[0];
    if (first?.pullRequest === undefined || first.pullRequest === null) {
      throw new Error("데모의 첫 끝난 런에 PR이 없다");
    }
    const failing = {
      ...first,
      pullRequest: { ...first.pullRequest, problems: [{ kind: "ci-failed" as const }] },
    };
    const host = await mount({
      snapshot: withDone([failing, ...busyDone.slice(1)]),
      column: "done",
    });
    await press(byLabel("전체"));
    const row = [...host.querySelectorAll("[aria-label]")].find((element) =>
      (element.getAttribute("aria-label") ?? "").startsWith(first.ticketKey),
    );
    expect(row?.getAttribute("aria-label")).toContain("CI 실패");
  });
});

describe("Dashboard Workspace 고르기(GAN-40)", () => {
  it("시트는 라디오 목록이고 지금 고른 Workspace가 checked다", async () => {
    await mount();
    await press(byLabel("Workspace 고르기, 모든 Workspace"));
    const group = document.body.querySelector('[role="radiogroup"][aria-label="Workspace 고르기"]');
    if (group === null) throw new Error("no workspace radio group");
    const radios = [...group.querySelectorAll('[role="radio"]')];
    expect(radios.map((radio) => radio.getAttribute("aria-label"))).toEqual([
      "모든 Workspace",
      "Payments",
      "Growth",
    ]);
    expect(radios.map((radio) => radio.getAttribute("aria-checked"))).toEqual([
      "true",
      "false",
      "false",
    ]);
    await press(radios[1]);
    await press(byLabel("Workspace 고르기, Payments"));
    const checked = document.body.querySelector(
      '[role="radiogroup"][aria-label="Workspace 고르기"] [role="radio"][aria-checked="true"]',
    );
    expect(checked?.getAttribute("aria-label")).toBe("Payments");
  });
});

describe("Dashboard 첫 로딩(GAN-40)", () => {
  it("받은 Dashboard가 없으면 도는 표시와 함께 불러오는 중이라고 보인다", async () => {
    const host = await mount({ snapshot: { ...busy, dashboardFor: () => null } });
    expect(host.querySelector('[data-testid="busy-text"]')?.textContent).toBe("불러오는 중이에요");
  });
});

describe("Dashboard 종 아이콘(GAN-52)", () => {
  const bell = () =>
    [...document.body.querySelectorAll('[role="button"][aria-label]')].find((button) =>
      (button.getAttribute("aria-label") ?? "").startsWith("알림"),
    );

  it("처리할 일이 5면 Runners 왼쪽 종 아이콘에 노란 배지 5를 단다", async () => {
    await mount();
    expect(busy.notifications.supported && busy.notifications.todoCount).toBe(5);
    expect(bell()?.getAttribute("aria-label")).toBe("알림, 처리할 일 5개");
    expect(bell()?.querySelector('[data-testid="todo-badge"]')?.textContent).toBe("5");
    expect(bell()?.nextElementSibling?.getAttribute("aria-label")).toBe("Runners, 문제 러너 2대");
  });

  it("처리할 일이 0이면 종 아이콘에 숫자를 달지 않는다", async () => {
    await mount({
      snapshot: {
        ...busy,
        notifications: { supported: true, todoCount: 0, todo: [], runners: [], history: [] },
      },
    });
    expect(bell()?.getAttribute("aria-label")).toBe("알림");
    expect(bell()?.querySelector('[data-testid="todo-badge"]')).toBeNull();
  });

  it("종 숫자는 Dashboard 칸 수가 아니라 서버 todoCount를 쓴다", async () => {
    const overview = busy.notifications.supported ? busy.notifications : null;
    if (overview === null) throw new Error("demo overview missing");
    await mount({ snapshot: { ...busy, notifications: { ...overview, todoCount: 12 } } });
    expect(bell()?.querySelector('[data-testid="todo-badge"]')?.textContent).toBe("12");
  });

  it("예전 서버(계약 8 이하)면 종 아이콘이 없다", async () => {
    await mount({ snapshot: { ...busy, notifications: { supported: false } } });
    expect(bell()).toBeUndefined();
    expect(byLabel("Runners, 문제 러너 2대")).not.toBeNull();
  });
});

describe("답을 보내면 처리할 일을 먼저 내린다(GAN-69)", () => {
  const question = busy
    .dashboardFor("all")
    ?.columns.running.todo.find((run) => run.todoTag === "question");
  if (question === undefined) throw new Error("question run not found");
  const others = (busy.dashboardFor("all")?.columns.running.todo.length ?? 0) - 1;
  const bellCount = busy.notifications.supported ? busy.notifications.todoCount : 0;

  const portWith = (outcome: RunWriteOutcome) => {
    const write = vi.fn<RunPort["write"]>(() => Promise.resolve(outcome));
    const port: RunPort = {
      ...demoRunPort,
      detail: (run) => Promise.resolve({ kind: "ok", value: demoRunDetail(run) }),
      write,
    };
    return { port, write };
  };
  const cardHead = () =>
    [...document.body.querySelectorAll('[data-testid="card-head"]')].find((head) =>
      head.textContent.includes(question.ticketKey),
    );
  const card = () => cardHead()?.parentElement?.parentElement;
  const bellBadge = () =>
    document.body
      .querySelector('[data-testid="dashboard-actions"] [role="button"]')
      ?.querySelector('[data-testid="todo-badge"]')?.textContent;
  const runningTodo = () =>
    tab("Running")?.querySelector('[data-testid="todo-badge"]')?.textContent ?? null;

  const answeredOnServer = (): MobileSnapshot => {
    const answered = <T extends AppDashboard["columns"]["running"]["todo"][number]>(run: T): T =>
      run.id === question.id && run.state === "waiting-for-input" && run.input?.kind === "question"
        ? { ...run, input: { ...run.input, answered: true } }
        : run;
    return {
      ...busy,
      dashboardFor: (workspaceId) => {
        const dashboard = busy.dashboardFor(workspaceId);
        if (dashboard === null) return null;
        const { running } = dashboard.columns;
        return {
          ...dashboard,
          columns: {
            ...dashboard.columns,
            running: { ...running, todo: running.todo.map(answered) },
          },
        };
      },
      notifications: busy.notifications.supported
        ? {
            ...busy.notifications,
            todo: busy.notifications.todo.map((item) => ({ ...item, run: answered(item.run) })),
          }
        : busy.notifications,
    };
  };

  async function answerFirstChoice() {
    await press(card()?.querySelector('[role="button"][aria-label="답하기"]'));
    await press(document.body.querySelector('[data-testid="answer-row"]'));
  }

  it("보내기가 성공하면 서버 갱신 전에 그 카드의 Question 배지를 떼고 처리할 일 숫자와 종 숫자를 1 내린다", async () => {
    const { port, write } = portWith({ kind: "sent" });
    await mount({ port, todoOnly: false });
    expect(cardHead()?.querySelector('[data-testid="pill-question"]')).not.toBeNull();
    expect(runningTodo()).toBe(String(others + 1));
    expect(bellBadge()).toBe(String(bellCount));
    await answerFirstChoice();
    expect(write).toHaveBeenCalledOnce();
    expect(cardHead()?.querySelector('[data-testid^="pill-"]')).toBeNull();
    expect(card()?.textContent).toContain("답을 보냈어요");
    expect(card()?.querySelector('[aria-label="답하기"]')).toBeNull();
    expect(runningTodo()).toBe(others === 0 ? null : String(others));
    expect(bellBadge()).toBe(String(bellCount - 1));
  });

  it("처리할 일만 볼 때는 보낸 카드가 처리할 일 묶음에서 빠진다", async () => {
    const { port } = portWith({ kind: "sent" });
    await mount({ port });
    expect(cardHead()).not.toBeUndefined();
    await answerFirstChoice();
    await press(byLabel("닫기"));
    expect(cardHead()).toBeUndefined();
  });

  it("보내기가 실패하면 카드 배지와 숫자를 그대로 두고 오류를 보인다", async () => {
    const { port, write } = portWith({ kind: "failed", cause: "unreachable" });
    await mount({ port, todoOnly: false });
    await answerFirstChoice();
    expect(write).toHaveBeenCalledOnce();
    expect(document.body.textContent).toContain(
      "서버에 닿지 않아 보내지 못했어요. 다시 보내 주세요.",
    );
    expect(cardHead()?.querySelector('[data-testid="pill-question"]')).not.toBeNull();
    expect(runningTodo()).toBe(String(others + 1));
    expect(bellBadge()).toBe(String(bellCount));
  });

  it("서버가 답을 기록했지만 아직 처리할 일로 두면 내린 숫자를 지키고, 답하지 않았다고 하면 서버 값으로 덮는다", async () => {
    const { port } = portWith({ kind: "sent" });
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    cleanups.push(() => {
      act(() => root.unmount());
      host.remove();
    });
    const render = (snapshot: MobileSnapshot) =>
      act(async () => {
        root.render(
          <Harness
            snapshot={snapshot}
            column="running"
            port={port}
            bottomInset={0}
            todoOnly={false}
          />,
        );
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
    await render(busy);
    await answerFirstChoice();
    expect(bellBadge()).toBe(String(bellCount - 1));
    await render(answeredOnServer());
    expect(bellBadge()).toBe(String(bellCount - 1));
    expect(cardHead()?.querySelector('[data-testid^="pill-"]')).toBeNull();
    expect(runningTodo()).toBe(others === 0 ? null : String(others));
    await render({ ...busy });
    expect(bellBadge()).toBe(String(bellCount));
    expect(cardHead()?.querySelector('[data-testid="pill-question"]')).not.toBeNull();
  });
});
