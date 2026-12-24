// @vitest-environment jsdom
import type { AppDashboard } from "@ganger/api";
import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { SafeAreaInsetsContext, SafeAreaProvider } from "react-native-safe-area-context";
import { afterEach, describe, expect, it, vi } from "vitest";

import { busySnapshot, emptySnapshot } from "../demo/data";
import { floatingBar, screen, size, topChrome } from "../design/tokens";
import { InputHandled, snapshotWithHandled, useHandledInputs } from "../runs/handled-inputs";
import { demoRunDetail, demoRunPort } from "../runs/run-port";
import type { RunPort, RunWriteOutcome } from "../runs/run-port";
import type { MobileSnapshot } from "../screen-model";
import { DashboardScreen, INITIAL_DASHBOARD_VIEW } from "./dashboard-screen";
import type { DashboardTab, DashboardView } from "./dashboard-screen";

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
  now = () => NOW.getTime(),
}: {
  snapshot: MobileSnapshot;
  column: DashboardTab;
  port: RunPort;
  bottomInset: number;
  todoOnly: boolean;
  now?: () => number;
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
            now={now}
          />
        </InputHandled.Provider>
      </SafeAreaInsetsContext.Provider>
    </SafeAreaProvider>
  );
}

async function mountRendering({
  snapshot = busy,
  column = "running",
  port = demoRunPort,
  bottomInset = 0,
  todoOnly = true,
  now = () => NOW.getTime(),
}: {
  snapshot?: MobileSnapshot;
  column?: DashboardTab;
  port?: RunPort;
  bottomInset?: number;
  todoOnly?: boolean;
  now?: () => number;
} = {}) {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  cleanups.push(() => {
    act(() => root.unmount());
    host.remove();
  });
  const render = (next: MobileSnapshot) =>
    act(async () => {
      root.render(
        <Harness
          snapshot={next}
          column={column}
          port={port}
          bottomInset={bottomInset}
          todoOnly={todoOnly}
          now={now}
        />,
      );
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  await render(snapshot);
  return { host, render };
}

async function mount(options: Parameters<typeof mountRendering>[0] = {}) {
  return (await mountRendering(options)).host;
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

const allChip = () => document.body.querySelector('[role="radio"][aria-label^="전체, "]');

const tabNames = () =>
  [...document.body.querySelectorAll('[data-testid="tab-bar"] [role="tab"]')].map((item) =>
    item.getAttribute("aria-label"),
  );

const byLabel = (label: string) => document.body.querySelector(`[aria-label="${label}"]`);

const contentOf = (host: HTMLElement) => {
  const content = host.querySelector('[data-testid="dashboard-header"]')?.parentElement;
  if (!(content instanceof HTMLElement)) throw new Error("scroll content not found");
  return content;
};

const found = (host: ParentNode, selector: string): HTMLElement => {
  const element = host.querySelector(selector);
  if (!(element instanceof HTMLElement)) throw new Error(`${selector} not found`);
  return element;
};

const withoutIssues: MobileSnapshot = {
  ...busy,
  dashboardFor: (workspaceId) => {
    const dashboard = busy.dashboardFor(workspaceId);
    return dashboard === null
      ? null
      : { ...dashboard, summary: { ...dashboard.summary, runnerIssues: 0 } };
  },
};

describe("떠 있는 막대와 스크롤 아래 여백(GAN-62, GAN-168)", () => {
  it("막대의 좌우·아래 거리와 콘텐츠 좌우 여백은 같은 토큰이고, 콘텐츠 아래 여백은 막대를 넘어 마지막 카드가 덮이지 않는다", async () => {
    const host = await mount({ column: "running", bottomInset: 34 });
    const bar = getComputedStyle(found(host, '[data-testid="tab-bar"]'));
    const content = getComputedStyle(contentOf(host));
    for (const gap of [
      bar.left,
      bar.right,
      bar.bottom,
      content.paddingLeft,
      content.paddingRight,
    ]) {
      expect(gap).toBe(`${screen.margin}px`);
    }
    const covered = parseFloat(bar.bottom) + parseFloat(bar.height);
    expect(covered).toBe(floatingBar.height + screen.margin);
    expect(parseFloat(content.paddingBottom)).toBe(covered + screen.margin);
  });

  it("막대 뒤 아래 가장자리에 누름을 받지 않는 페이드를 깐다", async () => {
    const fade = getComputedStyle(found(await mount(), '[data-testid="bottom-edge-fade"]'));
    expect(fade.bottom).toBe("0px");
    expect(fade.pointerEvents).toBe("none");
  });
});

describe("Workspace 줄과 큰 제목, 「⋯」 원(GAN-168)", () => {
  it("위쪽 고정 요소는 「더 보기」 버튼 하나이고 알림·Runners·설정 버튼 묶음이 없다", async () => {
    const host = await mount({ snapshot: withoutIssues });
    const more = found(host, '[data-testid="dashboard-more"]');
    const buttons = [...more.querySelectorAll('[role="button"]')];
    expect(buttons.map((button) => button.getAttribute("aria-label"))).toEqual(["더 보기"]);
    expect(more.querySelector('[data-testid="problem-dot"]')).toBeNull();
    for (const label of ["Runners", "설정"]) expect(byLabel(label)).toBeNull();
    const place = getComputedStyle(more);
    expect(place.position).toBe("absolute");
    expect(place.right).toBe(`${screen.margin}px`);
    expect(place.top).toBe(`${topChrome.actionTop}px`);
    expect(contentOf(host).contains(more)).toBe(false);
  });

  it("문제 러너가 있으면 이름이 「더 보기, 문제 러너 N대」이고 빨간 점이 있다", async () => {
    await mount();
    const more = byLabel("더 보기, 문제 러너 2대");
    expect(more?.getAttribute("role")).toBe("button");
    expect(more?.querySelector('[data-testid="problem-dot"]')).not.toBeNull();
  });

  it("Workspace 줄은 큰 제목 위에서 콘텐츠와 함께 스크롤되고 누르는 곳은 44다", async () => {
    const host = await mount();
    const header = found(host, '[data-testid="dashboard-header"]');
    const workspace = found(
      header,
      '[role="button"][aria-label="Workspace 고르기, 모든 Workspace"]',
    );
    expect(workspace.textContent).toBe("모든 Workspace");
    expect(getComputedStyle(workspace).minHeight).toBe(`${size.touchTarget}px`);
    const title = found(header, '[role="heading"]');
    expect(title.textContent).toBe("Running");
    expect(
      workspace.compareDocumentPosition(title) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(getComputedStyle(contentOf(host)).paddingTop).toBe(`${topChrome.contentTop}px`);
  });

  it("런이 하나도 없어도 Workspace 줄과 칸 이름 큰 제목, 막대가 같다", async () => {
    const host = await mount({ snapshot: emptySnapshot() });
    const header = found(host, '[data-testid="dashboard-header"]');
    expect(header.querySelector('[aria-label="Workspace 고르기, 모든 Workspace"]')).not.toBeNull();
    expect(header.querySelector('[role="heading"]')?.textContent).toBe("Running");
    expect(tabNames()).toEqual(["Queued", "Running", "Done", "알림"]);
  });

  it("위 가장자리 페이드는 맨 위에서는 보이지 않고 스크롤하면 나타난다", async () => {
    const host = await mount();
    const fade = found(host, '[data-testid="top-edge-fade"]');
    expect(getComputedStyle(fade).pointerEvents).toBe("none");
    expect(getComputedStyle(fade).height).toBe(`${topChrome.fadeHeight}px`);
    expect(getComputedStyle(fade).opacity).toBe("0");
    const scroller = found(host, '[data-testid="dashboard-scroll"]');
    await act(async () => {
      Reflect.set(scroller, "scrollTop", 200);
      scroller.dispatchEvent(new Event("scroll"));
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    expect(getComputedStyle(fade).opacity).toBe("1");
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

  it("개수 줄은 없고 칩이 「전체 N」·「처리할 일만 N」으로 센다(GAN-168)", async () => {
    const host = await mount({ column: "running" });
    const chips = [...host.querySelectorAll('[aria-label="보일 카드"] [role="radio"]')];
    expect(chips.map((chip) => chip.textContent)).toEqual(["전체 8", "처리할 일만 4"]);
    expect(chips.map((chip) => chip.getAttribute("aria-label"))).toEqual([
      "전체, 8개",
      "처리할 일만, 4개",
    ]);
    expect(host.textContent).not.toContain("개 · 처리할 일");
  });

  it("Done에 끝난 런이 5개를 넘으면 목록 끝에 「최근 5개만 보여요」를 두고 개수는 전체를 센다", async () => {
    const host = await mount({ snapshot: withDone(sixEnded), column: "done" });
    await press(byLabel("전체, 7개"));
    expect(host.textContent).toContain("최근 5개만 보여요");
    expect(byLabel("전체, 7개")?.textContent).toBe("전체 7");
  });

  it("Done에 끝난 런이 5개 이하이면 「최근 5개만 보여요」를 두지 않는다", async () => {
    const host = await mount({ snapshot: withDone(busyDone), column: "done" });
    await press(allChip());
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
    await press(allChip());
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

describe("알림 칸(GAN-168)", () => {
  const bell = () => tab("알림");

  it("기기 알림을 지원하면 탭이 넷이고 알림 탭 이름은 「알림, 처리할 일 5개」, 배지는 5다", async () => {
    await mount();
    expect(tabNames()).toEqual([
      "Queued",
      "Running, 처리할 일 4개",
      "Done, 처리할 일 1개",
      "알림, 처리할 일 5개",
    ]);
    expect(bell()?.querySelector('[data-testid="todo-badge"]')?.textContent).toBe("5");
    expect(byLabel("런 상태와 알림")?.getAttribute("role")).toBe("tablist");
  });

  it("처리할 일이 0이면 이름이 「알림」이고 배지가 없다", async () => {
    await mount({
      snapshot: {
        ...busy,
        notifications: { supported: true, todoCount: 0, todo: [], runners: [], history: [] },
      },
    });
    expect(bell()?.getAttribute("aria-label")).toBe("알림");
    expect(bell()?.querySelector('[data-testid="todo-badge"]')).toBeNull();
  });

  it("배지는 칸 수의 합이 아니라 서버 todoCount를 쓴다", async () => {
    const overview = busy.notifications.supported ? busy.notifications : null;
    if (overview === null) throw new Error("demo overview missing");
    await mount({ snapshot: { ...busy, notifications: { ...overview, todoCount: 12 } } });
    expect(bell()?.querySelector('[data-testid="todo-badge"]')?.textContent).toBe("12");
  });

  it("지원하지 않으면 탭이 셋이고, 알림 칸을 보던 중이면 처음 여는 칸으로 옮긴다", async () => {
    const host = await mount({
      snapshot: { ...busy, notifications: { supported: false } },
      column: "notifications",
    });
    expect(tabNames()).toEqual(["Queued", "Running, 처리할 일 4개", "Done, 처리할 일 1개"]);
    expect(tab("Running")?.getAttribute("aria-selected")).toBe("true");
    expect(host.querySelector('[data-testid="notifications-panel"]')).toBeNull();
    expect(byLabel("런 상태")?.getAttribute("role")).toBe("tablist");
  });

  it("알림 칸은 Workspace 줄 없이 큰 제목 「알림」만 두고, 고른 Workspace와 상관없이 모든 알림을 보인다", async () => {
    const host = await mount();
    await press(byLabel("Workspace 고르기, 모든 Workspace"));
    await press(byLabel("Growth"));
    await press(bell());
    const header = found(host, '[data-testid="dashboard-header"]');
    expect(header.textContent).toBe("알림");
    expect(found(header, '[role="heading"]').textContent).toBe("알림");
    const panel = found(host, '[data-testid="notifications-panel"]');
    expect(panel.textContent).toContain("처리할 일 5");
    expect(panel.textContent).toContain("Payments");
  });

  it("아직 알림을 읽지 못했으면 알림 칸을 남겨 두고 배지 없이 불러오는 중으로 보인다", async () => {
    const host = await mount({
      snapshot: { ...busy, notifications: null },
      column: "notifications",
    });
    expect(tabNames()).toHaveLength(4);
    expect(bell()?.getAttribute("aria-label")).toBe("알림");
    expect(bell()?.getAttribute("aria-selected")).toBe("true");
    expect(host.textContent).toContain("불러오는 중이에요");
  });

  it("알림이 바뀌지 않아도 지난 시간은 1분마다 다시 센다", async () => {
    let at = NOW.getTime();
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      const host = await mount({ column: "notifications", now: () => at });
      expect(host.textContent).toContain("해결됨 · 1시간 전");
      at += 60 * 60_000;
      await act(async () => {
        await vi.advanceTimersByTimeAsync(60_000);
      });
      expect(host.textContent).not.toContain("해결됨 · 1시간 전");
      expect(host.textContent).toContain("해결됨 · 2시간 전");
    } finally {
      vi.useRealTimers();
    }
  });

  it("알림을 다시 읽으면 지난 시간도 그때를 기준으로 다시 센다", async () => {
    const overview = busy.notifications.supported ? busy.notifications : null;
    if (overview === null) throw new Error("demo overview missing");
    let at = NOW.getTime();
    const { host, render } = await mountRendering({ column: "notifications", now: () => at });
    expect(host.textContent).toContain("해결됨 · 1시간 전");
    at += 60 * 60_000;
    await render({ ...busy, notifications: { ...overview } });
    expect(host.textContent).not.toContain("해결됨 · 1시간 전");
    expect(host.textContent).toContain("해결됨 · 2시간 전");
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
  const bellBadge = () => tab("알림")?.querySelector('[data-testid="todo-badge"]')?.textContent;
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
    const { render } = await mountRendering({ port, todoOnly: false });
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
