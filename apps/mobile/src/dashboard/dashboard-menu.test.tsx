// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { AccessibilityInfo, Linking } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { afterEach, describe, expect, it, vi } from "vitest";

import { busySnapshot } from "../demo/data";
import { demoRunPort } from "../runs/run-port";
import type { RunPort } from "../runs/run-port";
import type { MobileSnapshot } from "../screen-model";
import { onIos, systemSheet, systemSheets } from "../testing/system-sheet";
import { DashboardScreen, INITIAL_DASHBOARD_VIEW } from "./dashboard-screen";
import type { ColumnKey, DashboardRun } from "./model";

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);

const NOW = new Date("2026-11-23T03:00:00.000Z");
const LINEAR = "https://linear.app/acme/issue/ACME-150/card";

const cleanups: Array<() => void> = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
  vi.restoreAllMocks();
});

async function showDashboard(
  column: ColumnKey,
  port: RunPort,
  snapshot: MobileSnapshot = busySnapshot(NOW),
  todoOnly = false,
) {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  cleanups.push(() => {
    act(() => root.unmount());
    host.remove();
  });
  const render = (current: MobileSnapshot) =>
    root.render(
      <SafeAreaProvider
        initialMetrics={{
          frame: { x: 0, y: 0, width: 390, height: 844 },
          insets: { top: 0, left: 0, right: 0, bottom: 0 },
        }}
      >
        <DashboardScreen
          snapshot={current}
          view={{ ...INITIAL_DASHBOARD_VIEW, column, todoOnly }}
          onViewChange={() => undefined}
          onOpenRunners={() => undefined}
          onOpenSettings={() => undefined}
          port={port}
        />
      </SafeAreaProvider>,
    );
  await act(async () => {
    render(snapshot);
    await Promise.resolve();
  });
  return {
    rerender: (next: MobileSnapshot) =>
      act(async () => {
        render(next);
        await Promise.resolve();
      }),
  };
}

async function click(selector: string) {
  const element = document.body.querySelector(selector);
  if (element === null) throw new Error(`no element: ${selector}`);
  await act(async () => {
    element.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

async function finishSlideIn(inside: Element | null) {
  await act(async () => {
    for (let layer = inside?.parentElement ?? null; layer !== null; layer = layer.parentElement) {
      layer.dispatchEvent(new Event("webkitAnimationEnd", { bubbles: true }));
    }
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

const selectedTab = () =>
  document.body
    .querySelector('[data-testid="segmented"] [role="tab"][aria-selected="true"]')
    ?.getAttribute("aria-label");
const openCard = (key: string) => click(`[role="button"][aria-label*="${key}"]`);
const press = (label: string) => click(`[data-testid="sheet"] [aria-label="${label}"]`);
const inSheet = (label: string) =>
  document.body.querySelector(`[data-testid="sheet"] [aria-label="${label}"]`);
const sheetText = () => document.body.querySelector('[data-testid="sheet"]')?.textContent ?? "";

describe("카드를 누르면 런 시트(GAN-37)", () => {
  it("카드 몸통을 누르면 카드 시트 없이 런 시트의 「런」 탭을 바로 연다", async () => {
    await showDashboard("running", demoRunPort);
    await openCard("ACME-150");
    expect(document.body.querySelectorAll('[data-testid="sheet"]')).toHaveLength(1);
    expect(selectedTab()).toBe("런");
    expect(document.body.querySelector('[data-testid^="link-tile-"]')).toBeNull();
    expect(inSheet("런 상세 보기")).toBeNull();
    expect(inSheet("Linear에서 ACME-150 열기")).not.toBeNull();
    expect(sheetText()).toContain("에이전트 결과");
  });

  it("PR 문제로 끝난 런도 카드를 누르면 「런」 탭을 연다", async () => {
    const busy = busySnapshot(NOW);
    const withCiFailure: MobileSnapshot = {
      ...busy,
      dashboardFor: (workspaceId) => {
        const board = busy.dashboardFor(workspaceId);
        if (board === null) return null;
        const failed = (run: DashboardRun): DashboardRun =>
          run.state === "ended" && run.todoTag === "failed"
            ? {
                ...run,
                prState: "open",
                pullRequest: {
                  displayId: "#97",
                  url: "https://example.com/acme/pay/pull/97",
                  problems: [{ kind: "ci-failed" }],
                },
              }
            : run;
        const { done } = board.columns;
        return {
          ...board,
          columns: { ...board.columns, done: { ...done, todo: done.todo.map(failed) } },
        };
      },
    };
    await showDashboard("done", demoRunPort, withCiFailure);
    await openCard("ACME-119");
    expect(selectedTab()).toBe("런");
  });

  it("바깥을 누르면 닫힌다", async () => {
    await showDashboard("running", demoRunPort);
    await openCard("ACME-150");
    await click('[role="button"][aria-label="닫기"]');
    expect(document.body.querySelector('[data-testid="sheet"]')).toBeNull();
  });

  it("뒤로 가면 닫힌다", async () => {
    await showDashboard("running", demoRunPort);
    await openCard("ACME-150");
    await finishSlideIn(document.body.querySelector('[data-testid="sheet"]'));
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent("keyup", { key: "Escape" }));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(document.body.querySelector('[data-testid="sheet"]')).toBeNull();
  });

  it("답하기는 런 시트의 「질문」 탭을 연다", async () => {
    await showDashboard("running", demoRunPort);
    await click('[role="button"][aria-label="답하기"]');
    expect(selectedTab()).toBe("질문, 답을 기다려요");
    expect(document.body.textContent).toContain("다르게 답하기");
    expect(document.body.querySelector('[data-testid^="link-tile-"]')).toBeNull();
  });

  it("확인하기는 「질문」 탭의 Human Check 답 카드를 연다", async () => {
    await showDashboard("running", demoRunPort);
    await click('[role="button"][aria-label="확인하기"]');
    expect(selectedTab()).toBe("질문, Human Check를 기다려요");
    expect(
      document.body.querySelector('[data-testid="sheet-footer"] [aria-label="확인했어요"]'),
    ).not.toBeNull();
  });

  it("Done 탭 전체 보기는 소제목 없이 끝난 줄을 Failed To do 카드 아래에 알약과 함께 보인다", async () => {
    await showDashboard("done", demoRunPort);
    const text = document.body.textContent ?? "";
    expect(text).not.toContain("처리할 일 없이 끝났어요");
    const todo = text.indexOf("ACME-119");
    expect(todo).toBeGreaterThanOrEqual(0);
    for (const settled of ["ACME-115", "ACME-117", "ACME-112"])
      expect(text.indexOf(settled)).toBeGreaterThan(todo);
    const pills = [...text.matchAll(/Succeeded|Failed|Canceled/g)].map((match) => match[0]);
    expect(pills).toEqual(expect.arrayContaining(["Succeeded", "Failed", "Canceled"]));
  });

  it("Done 탭 처리할 일만 보기는 끝난 줄을 보이지 않는다", async () => {
    await showDashboard("done", demoRunPort, busySnapshot(NOW), true);
    const text = document.body.textContent ?? "";
    expect(text).toContain("ACME-119");
    for (const settled of ["ACME-115", "ACME-117", "ACME-112"]) expect(text).not.toContain(settled);
  });

  it("실패한 런의 런 상세는 「런」 탭을, PR 문제로 끝났으면 「PR」 탭을 연다", async () => {
    await showDashboard("done", demoRunPort);
    await click('[role="button"][aria-label="런 상세"]');
    expect(selectedTab()).toBe("런");
    cleanups.splice(0).forEach((cleanup) => cleanup());

    const busy = busySnapshot(NOW);
    const withCiFailure: MobileSnapshot = {
      ...busy,
      dashboardFor: (workspaceId) => {
        const board = busy.dashboardFor(workspaceId);
        if (board === null) return null;
        const failed = (run: DashboardRun): DashboardRun =>
          run.state === "ended" && run.todoTag === "failed"
            ? {
                ...run,
                prState: "open",
                pullRequest: {
                  displayId: "#97",
                  url: "https://example.com/acme/pay/pull/97",
                  problems: [{ kind: "ci-failed" }],
                },
              }
            : run;
        const { done } = board.columns;
        return {
          ...board,
          columns: { ...board.columns, done: { ...done, todo: done.todo.map(failed) } },
        };
      },
    };
    await showDashboard("done", demoRunPort, withCiFailure);
    await click('[role="button"][aria-label="런 상세"]');
    expect(selectedTab()).toBe("PR, PR에 문제가 있어요");
  });

  it("런 탭의 Linear 카드는 트래커가 준 웹 주소를 그대로 열어 앱이 있으면 앱이 받게 한다", async () => {
    const openURL = vi.spyOn(Linking, "openURL").mockResolvedValue(undefined);
    const ticketLink = vi.fn<RunPort["ticketLink"]>(() =>
      Promise.resolve({ kind: "ok", value: LINEAR }),
    );
    await showDashboard("running", { ...demoRunPort, ticketLink });
    await openCard("ACME-150");
    await press("Linear에서 ACME-150 열기");
    expect(ticketLink.mock.calls[0]?.[0].ticketKey).toBe("ACME-150");
    expect(openURL).toHaveBeenCalledExactlyOnceWith(LINEAR);
  });

  it("데모에서는 열지 않고 데모라고 알린다", async () => {
    const openURL = vi.spyOn(Linking, "openURL").mockResolvedValue(undefined);
    await showDashboard("running", demoRunPort);
    await openCard("ACME-150");
    await press("Linear에서 ACME-150 열기");
    expect(openURL).not.toHaveBeenCalled();
    expect(sheetText()).toContain("데모 모드에서는 링크를 열지 않아요");
  });

  it("주소를 읽지 못하면 시트 안에서 말한다", async () => {
    await showDashboard("running", {
      ...demoRunPort,
      ticketLink: () => Promise.resolve({ kind: "unavailable" }),
    });
    await openCard("ACME-150");
    await press("Linear에서 ACME-150 열기");
    expect(sheetText()).toContain("Linear 티켓을 열지 못했어요");
  });

  it("주소를 기다리는 동안 Linear 카드를 다시 눌러도 한 번만 연다", async () => {
    const openURL = vi.spyOn(Linking, "openURL").mockResolvedValue(undefined);
    let answer: (link: { kind: "ok"; value: string }) => void = () => undefined;
    const ticketLink = vi.fn<RunPort["ticketLink"]>(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    await showDashboard("running", { ...demoRunPort, ticketLink });
    await openCard("ACME-150");
    await press("Linear에서 ACME-150 열기");
    await press("Linear에서 ACME-150 열기");
    await act(async () => {
      answer({ kind: "ok", value: LINEAR });
      await Promise.resolve();
    });
    expect(ticketLink).toHaveBeenCalledOnce();
    expect(openURL).toHaveBeenCalledOnce();
  });

  it("런 탭의 런 취소는 취소 확인 시트를 연다", async () => {
    await showDashboard("running", demoRunPort);
    await openCard("ACME-150");
    await press("런 취소");
    expect(document.body.textContent).toContain("이 런을 취소할까요?");
  });

  it("끝난 런 줄에서 PR 탭의 GitHub에서 열기로 PR을 연다", async () => {
    const openURL = vi.spyOn(Linking, "openURL").mockResolvedValue(undefined);
    await showDashboard("done", demoRunPort);
    await openCard("ACME-117");
    expect(inSheet("런 취소")).toBeNull();
    await press("PR");
    await press("GitHub에서 열기");
    expect(openURL).toHaveBeenLastCalledWith("https://example.com/acme/pay/pull/203");
  });

  it("PR을 열지 못하면 시트 안에서 말한다", async () => {
    vi.spyOn(Linking, "openURL").mockRejectedValue(new Error("no handler"));
    await showDashboard("done", demoRunPort);
    await openCard("ACME-117");
    await press("PR");
    await press("GitHub에서 열기");
    expect(sheetText()).toContain("GitHub에서 PR을 열지 못했어요");
  });
});

describe("런 탭의 확인했어요(0235, GAN-37)", () => {
  const controls = () =>
    [
      ...document.body.querySelectorAll(
        '[data-testid="sheet"] [data-testid^="button-"][role="button"]',
      ),
    ].map((button) => button.getAttribute("aria-label"));

  it("To do 의 Failed 런은 런 제어에 다시 맡기기 다음 확인했어요를 두고, 끝난 런이라 런 취소는 없다", async () => {
    await showDashboard("done", demoRunPort);
    await openCard("ACME-119");
    expect(controls()).toEqual(["다시 맡기기", "확인했어요"]);
  });

  it("확인했어요는 clear-todo 쓰기를 보내고 To do에서 뺐다고 읽어 주며 버튼을 치운다", async () => {
    const announce = vi.spyOn(AccessibilityInfo, "announceForAccessibility");
    const write = vi.fn<RunPort["write"]>(() => Promise.resolve({ kind: "sent" }));
    await showDashboard("done", { ...demoRunPort, write });
    await openCard("ACME-119");
    await press("확인했어요");
    expect(write.mock.calls.map(([run, request]) => [run.ticketKey, request])).toEqual([
      ["ACME-119", { action: "clear-todo" }],
    ]);
    expect(announce).toHaveBeenCalledWith("To do에서 뺐어요");
    expect(inSheet("확인했어요")).toBeNull();
  });

  it("서버가 거절하면 시트 안에서 이유를 말한다", async () => {
    await showDashboard("done", {
      ...demoRunPort,
      write: () => Promise.resolve({ kind: "refused", reason: "state-changed" }),
    });
    await openCard("ACME-119");
    await press("확인했어요");
    expect(sheetText()).toContain("런의 상태가 그사이 바뀌었어요");
  });

  it("데모에서는 보내지 않고 데모라고 알린다", async () => {
    await showDashboard("done", demoRunPort);
    await openCard("ACME-119");
    await press("확인했어요");
    expect(sheetText()).toContain("데모 모드에서는 보내지 않아요");
  });

  it("PR 이 병합돼 To do에서 빠진 Failed 줄은 PR 병합됨을 보이고, 런 탭에 확인했어요 대신 다시 맡기기를 둔다", async () => {
    await showDashboard("done", demoRunPort);
    expect(document.body.textContent).toContain("PR #199 병합됨");
    await openCard("ACME-115");
    expect(inSheet("확인했어요")).toBeNull();
    await press("다시 맡기기");
    expect(document.body.textContent).toContain("다시 맡길까요?");
  });
});

describe("시스템이 닫은 시트를 카드 버튼으로 다시 열기(GAN-169)", () => {
  onIos();

  afterEach(() => {
    vi.useRealTimers();
  });

  const startSystemClose = () => act(() => systemSheet().startSystemClose());
  const waitLong = () =>
    act(() => {
      vi.advanceTimersByTime(60_000);
    });
  const waitReopen = () =>
    act(() => {
      vi.advanceTimersByTime(200);
    });
  const pressCard = (label: string) => {
    const button = document.body.querySelector(`[role="button"][aria-label="${label}"]`);
    if (button === null) throw new Error(`no button: ${label}`);
    return act(async () => {
      button.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      await Promise.resolve();
    });
  };

  it.each(["확인하기", "답하기"])(
    "onDismiss가 오지 않아도 쓸어 닫은 직후 누른 「%s」가 시트를 열고 그대로 둔다",
    async (next) => {
      await showDashboard("running", demoRunPort);
      vi.useFakeTimers();
      await pressCard("확인하기");
      expect(systemSheets()).toBe(1);
      startSystemClose();
      expect(systemSheets()).toBe(0);
      await pressCard(next);
      waitReopen();
      expect(systemSheets()).toBe(1);
      waitLong();
      expect(systemSheets()).toBe(1);
    },
  );

  it.each(["확인하기", "답하기"])(
    "onDismiss가 끝내 오지 않은 뒤에 누른 「%s」도 시트를 연다",
    async (next) => {
      await showDashboard("running", demoRunPort);
      vi.useFakeTimers();
      await pressCard("확인하기");
      startSystemClose();
      waitLong();
      expect(systemSheets()).toBe(0);
      await pressCard(next);
      expect(systemSheets()).toBe(1);
    },
  );

  it("닫는 중에 다시 연 시트는 버튼이 고른 탭과 중간 높이로 연다", async () => {
    await showDashboard("running", demoRunPort);
    await pressCard("답하기");
    await press("런");
    act(() => systemSheet().selectDetent("large"));
    startSystemClose();
    await pressCard("답하기");
    expect(selectedTab()).toBe("질문, 답을 기다려요");
    expect(systemSheet().selection).toBe("medium");
  });

  it("안내 시트를 쓸어 닫은 직후 다시 누른 「재개하기」의 안내도 보인다", async () => {
    await showDashboard("running", demoRunPort);
    vi.useFakeTimers();
    await pressCard("재개하기");
    expect(systemSheets()).toBe(1);
    startSystemClose();
    await pressCard("재개하기");
    expect(systemSheets()).toBe(1);
    waitLong();
    expect(systemSheets()).toBe(1);
  });

  it("쓸어 닫은 안내는 그 직후 연 런 시트를 닫아도 다시 나오지 않는다", async () => {
    await showDashboard("running", demoRunPort);
    await pressCard("재개하기");
    startSystemClose();
    await pressCard("확인하기");
    expect(systemSheets()).toBe(1);
    startSystemClose();
    act(() => systemSheet().finishDismiss());
    expect(systemSheets()).toBe(0);
  });

  it("다시 연 뒤에 늦게 온 onDismiss가 새 시트를 닫지 않는다", async () => {
    await showDashboard("running", demoRunPort);
    vi.useFakeTimers();
    await pressCard("확인하기");
    startSystemClose();
    await pressCard("확인하기");
    waitReopen();
    act(() => systemSheet().finishDismiss());
    waitLong();
    expect(systemSheets()).toBe(1);
  });

  it("닫힘과 다시 누르기가 한 묶음에 오면 네이티브가 볼 만큼 닫힌 값을 둔 뒤 다시 연다", async () => {
    await showDashboard("running", demoRunPort);
    vi.useFakeTimers();
    await pressCard("확인하기");
    const button = document.body.querySelector('[role="button"][aria-label="확인하기"]');
    act(() => {
      const sheet = systemSheet();
      sheet.startSystemClose();
      sheet.finishDismiss();
      button?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    act(() => {
      vi.advanceTimersByTime(48);
    });
    expect(systemSheets()).toBe(0);
    waitReopen();
    expect(systemSheets()).toBe(1);
    waitLong();
    expect(systemSheets()).toBe(1);
  });

  it.each(["확인하기", "답하기"])(
    "닫히는 중에 누른 「%s」와 onDismiss가 한 묶음에 와도 시트를 연다",
    async (next) => {
      await showDashboard("running", demoRunPort);
      vi.useFakeTimers();
      await pressCard("확인하기");
      startSystemClose();
      const button = document.body.querySelector(`[role="button"][aria-label="${next}"]`);
      act(() => {
        const sheet = systemSheet();
        button?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
        sheet.finishDismiss();
      });
      waitLong();
      expect(systemSheets()).toBe(1);
    },
  );

  it("카드 버튼을 빠르게 두 번 눌러도 뜨는 시트를 내리지 않는다", async () => {
    await showDashboard("running", demoRunPort);
    vi.useFakeTimers();
    await pressCard("확인하기");
    await pressCard("확인하기");
    expect(systemSheets()).toBe(1);
    act(() => {
      vi.advanceTimersByTime(48);
    });
    expect(systemSheets()).toBe(1);
    waitLong();
    expect(systemSheets()).toBe(1);
  });

  it("앱은 열려 있다고 알지만 네이티브 시트가 없으면 카드 버튼이 다시 띄운다", async () => {
    await showDashboard("running", demoRunPort);
    vi.useFakeTimers();
    await pressCard("확인하기");
    waitLong();
    act(() => systemSheet().losePresentation());
    expect(systemSheets()).toBe(0);
    await pressCard("확인하기");
    waitReopen();
    expect(systemSheets()).toBe(1);
  });
});
