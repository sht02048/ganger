// @vitest-environment jsdom
import { act } from "react";
import type { ReactElement } from "react";
import { createRoot } from "react-dom/client";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { afterEach, describe, expect, it } from "vitest";

import { busySnapshot } from "../demo/data";
import { demoRunDetail, demoRunPort } from "../runs/run-port";
import type { RunPort } from "../runs/run-port";
import type { MobileSnapshot } from "../screen-model";
import { onIos, systemSheet, systemSheets } from "../testing/system-sheet";
import { DashboardScreen, INITIAL_DASHBOARD_VIEW } from "./dashboard-screen";
import type { DashboardRun } from "./model";

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);

const NOW = new Date("2026-11-23T03:00:00.000Z");
const snapshot = busySnapshot(NOW);
const questionRun = snapshot
  .dashboardFor("all")
  .columns.running.todo.find((run) => run.todoTag === "question");

const selectedTab = () =>
  document.body
    .querySelector('[data-testid="segmented"] [role="tab"][aria-selected="true"]')
    ?.getAttribute("aria-label");

function mountScreen() {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  cleanups.push(() => {
    act(() => root.unmount());
    host.remove();
  });
  return (screen: ReactElement) =>
    act(async () => {
      root.render(
        <SafeAreaProvider
          initialMetrics={{
            frame: { x: 0, y: 0, width: 390, height: 844 },
            insets: { top: 0, left: 0, right: 0, bottom: 0 },
          }}
        >
          {screen}
        </SafeAreaProvider>,
      );
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
}

const cleanups: Array<() => void> = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
});

describe("알림 본문으로 런 시트 열기(M22)", () => {
  it("새 Dashboard 를 읽을 때까지 기다렸다가 「질문」 탭을 연다", async () => {
    if (questionRun === undefined) throw new Error("데모에 Question 런이 없다");
    const openRun = { id: questionRun.id };
    let handled = 0;
    const onHandled = () => {
      handled += 1;
    };
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    cleanups.push(() => {
      act(() => root.unmount());
      host.remove();
    });
    const render = (settled: boolean) => (
      <SafeAreaProvider
        initialMetrics={{
          frame: { x: 0, y: 0, width: 390, height: 844 },
          insets: { top: 0, left: 0, right: 0, bottom: 0 },
        }}
      >
        <DashboardScreen
          snapshot={snapshot}
          view={{ ...INITIAL_DASHBOARD_VIEW, column: "running" }}
          onViewChange={() => undefined}
          onOpenRunners={() => undefined}
          onOpenSettings={() => undefined}
          openRun={openRun}
          openRunSettled={settled}
          onOpenRunHandled={onHandled}
        />
      </SafeAreaProvider>
    );
    await act(async () => {
      root.render(render(false));
      await Promise.resolve();
    });
    expect(handled).toBe(0);

    await act(async () => {
      root.render(render(true));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(handled).toBe(1);
    expect(document.body.textContent).toContain("다르게 답하기");
  });

  it("캐시에 런이 있으면 새 Dashboard 전에 「런」 탭을 먼저 보이고, 읽은 뒤 「질문」 탭으로 바꾼다", async () => {
    if (questionRun === undefined) throw new Error("데모에 Question 런이 없다");
    const cachedDetail = demoRunDetail(questionRun);
    const port: RunPort = {
      ...demoRunPort,
      cachedDetail: () => ({ data: cachedDetail, fetchedAt: NOW.getTime() }),
      detail: () => Promise.resolve({ kind: "ok", value: cachedDetail }),
    };
    const openRun = { id: questionRun.id };
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    cleanups.push(() => {
      act(() => root.unmount());
      host.remove();
    });
    const render = (settled: boolean) => (
      <SafeAreaProvider
        initialMetrics={{
          frame: { x: 0, y: 0, width: 390, height: 844 },
          insets: { top: 0, left: 0, right: 0, bottom: 0 },
        }}
      >
        <DashboardScreen
          snapshot={snapshot}
          view={{ ...INITIAL_DASHBOARD_VIEW, column: "running" }}
          onViewChange={() => undefined}
          onOpenRunners={() => undefined}
          onOpenSettings={() => undefined}
          port={port}
          openRun={openRun}
          openRunSettled={settled}
        />
      </SafeAreaProvider>
    );
    await act(async () => {
      root.render(render(false));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(selectedTab()).toBe("런");
    expect(document.body.textContent).not.toContain("다르게 답하기");

    await act(async () => {
      root.render(render(true));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(document.body.textContent).toContain("다르게 답하기");
  });

  it("행동이 꺼져 있으면 캐시 상세를 보이고, 연결이 돌아오면 「질문」 탭으로 바꾼다", async () => {
    if (questionRun === undefined) throw new Error("데모에 Question 런이 없다");
    const cachedDetail = demoRunDetail(questionRun);
    let online = false;
    let handled = 0;
    const port: RunPort = {
      ...demoRunPort,
      cachedDetail: () => ({ data: cachedDetail, fetchedAt: NOW.getTime() }),
      detail: () =>
        Promise.resolve(online ? { kind: "ok", value: cachedDetail } : { kind: "unavailable" }),
    };
    const openRun = { id: questionRun.id };
    const onHandled = () => {
      handled += 1;
    };
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    cleanups.push(() => {
      act(() => root.unmount());
      host.remove();
    });
    const render = (actionsDisabled: boolean) => (
      <SafeAreaProvider
        initialMetrics={{
          frame: { x: 0, y: 0, width: 390, height: 844 },
          insets: { top: 0, left: 0, right: 0, bottom: 0 },
        }}
      >
        <DashboardScreen
          snapshot={snapshot}
          view={{ ...INITIAL_DASHBOARD_VIEW, column: "running" }}
          onViewChange={() => undefined}
          onOpenRunners={() => undefined}
          onOpenSettings={() => undefined}
          actionsDisabled={actionsDisabled}
          port={port}
          openRun={openRun}
          openRunSettled
          onOpenRunHandled={onHandled}
        />
      </SafeAreaProvider>
    );
    await act(async () => {
      root.render(render(true));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(handled).toBe(0);
    expect(document.body.textContent).toContain("런 내용을 새로 읽지 못했어요");
    expect(document.body.textContent).not.toContain("다르게 답하기");

    online = true;
    await act(async () => {
      root.render(render(false));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(handled).toBe(1);
    expect(document.body.textContent).toContain("다르게 답하기");
  });

  const allRuns = () => {
    const board = snapshot.dashboardFor("all");
    if (board === null) throw new Error("데모 Dashboard 가 없다");
    const { running, done } = board.columns;
    return [...running.todo, ...running.rest, ...done.todo, ...done.rest];
  };
  const answeredCheck = (): DashboardRun => {
    const run = allRuns().find((candidate) => candidate.todoTag === "human-check");
    if (run?.state !== "waiting-for-input" || run.input?.kind !== "human-check") {
      throw new Error("데모에 Human Check 런이 없다");
    }
    return { ...run, input: { ...run.input, answered: true } };
  };
  const failedRun = (): Extract<DashboardRun, { state: "ended" }> => {
    const run = allRuns().find((candidate) => candidate.todoTag === "failed");
    if (run?.state !== "ended") throw new Error("데모에 실패한 런이 없다");
    return run;
  };

  it.each([
    ["답한 Human Check", () => answeredCheck(), "런"],
    [
      "PR 문제로 끝난 런",
      (): DashboardRun => ({
        ...failedRun(),
        prState: "open",
        pullRequest: {
          displayId: "#9",
          url: "https://example.com/pull/9",
          problems: [{ kind: "ci-failed" }],
        },
      }),
      "PR, PR에 문제가 있어요",
    ],
    ["끝난 런", () => failedRun(), "런"],
  ] as const)("%s 알림을 누르면 맞는 탭을 연다", async (_name, make, tab) => {
    const target = make();
    const swap = (list: DashboardRun[]) => list.map((run) => (run.id === target.id ? target : run));
    const changed: MobileSnapshot = {
      ...snapshot,
      dashboardFor: (workspaceId) => {
        const board = snapshot.dashboardFor(workspaceId);
        if (board === null) return null;
        const { queued, running, done } = board.columns;
        return {
          ...board,
          columns: {
            queued,
            running: { todo: swap(running.todo), rest: swap(running.rest) },
            done: { todo: swap(done.todo), rest: swap(done.rest) },
          },
        };
      },
    };
    const render = mountScreen();
    await render(
      <DashboardScreen
        snapshot={changed}
        view={{ ...INITIAL_DASHBOARD_VIEW, column: "running" }}
        onViewChange={() => undefined}
        onOpenRunners={() => undefined}
        onOpenSettings={() => undefined}
        openRun={{ id: target.id }}
        openRunSettled
      />,
    );
    expect(selectedTab()).toBe(tab);
  });
});

describe("알림과 시스템 시트(GAN-169)", () => {
  onIos();

  const showQuestionRun = () => {
    if (questionRun === undefined) throw new Error("데모에 Question 런이 없다");
    const cachedDetail = demoRunDetail(questionRun);
    const port: RunPort = {
      ...demoRunPort,
      cachedDetail: () => ({ data: cachedDetail, fetchedAt: NOW.getTime() }),
      detail: () => Promise.resolve({ kind: "ok", value: cachedDetail }),
    };
    const render = mountScreen();
    const show = (openRun: { id: string } | null, settled: boolean) =>
      render(
        <DashboardScreen
          snapshot={snapshot}
          view={{ ...INITIAL_DASHBOARD_VIEW, column: "running" }}
          onViewChange={() => undefined}
          onOpenRunners={() => undefined}
          onOpenSettings={() => undefined}
          port={port}
          openRun={openRun}
          openRunSettled={settled}
        />,
      );
    return { show, run: questionRun };
  };

  const click = (selector: string) => {
    const element = document.body.querySelector(selector);
    if (element === null) throw new Error(`no element: ${selector}`);
    return act(async () => {
      element.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  };

  it("닫는 중에 새 Dashboard를 읽어도 닫힌 채로 두고, 카드 버튼은 시트를 다시 연다", async () => {
    const { show, run } = showQuestionRun();
    const openRun = { id: run.id };
    await show(openRun, false);
    expect(systemSheets()).toBe(1);
    act(() => systemSheet().startSystemClose());
    await show(openRun, true);
    expect(systemSheets()).toBe(0);
    await click('[role="button"][aria-label="답하기"]');
    await act(() => new Promise((resolve) => setTimeout(resolve, 200)));
    expect(systemSheets()).toBe(1);
  });

  it("카드로 연 시트에서 답을 쓰는 중에 같은 런의 알림을 눌러도 쓰던 답이 남는다", async () => {
    const { show, run } = showQuestionRun();
    await show(null, true);
    await click(`[role="button"][aria-label*="${run.ticketKey}"]`);
    expect(selectedTab()).toBe("런");
    await click('[data-testid="segmented"] [role="tab"][aria-label^="질문"]');
    await click('[aria-label="다르게 답하기"]');
    const field = document.body.querySelector("textarea");
    if (field === null) throw new Error("no textarea");
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(
        field,
        "쓰던 답",
      );
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const openRun = { id: run.id };
    await show(openRun, false);
    expect(document.body.querySelector("textarea")?.value).toBe("쓰던 답");
    await show(openRun, true);
    expect(document.body.querySelector("textarea")?.value).toBe("쓰던 답");
  });
});
