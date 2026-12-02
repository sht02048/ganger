// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { Linking, Platform } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { afterEach, describe, expect, it, vi } from "vitest";

import { busySnapshot } from "../demo/data";
import { demoRunPort } from "../runs/run-port";
import type { RunPort } from "../runs/run-port";
import type { MobileSnapshot } from "../screen-model";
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

async function finishSlideOut(inside: Element | null) {
  let layer = inside;
  while (layer !== null && layer.parentElement?.parentElement !== document.body) {
    layer = layer.parentElement;
  }
  if (layer === null) throw new Error("no modal layer");
  await act(async () => {
    for (const name of ["animationend", "webkitAnimationEnd"]) {
      layer.dispatchEvent(new Event(name, { bubbles: true }));
    }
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
const openCard = (key: string) => click(`[role="button"][aria-label^="${key} "]`);
const choose = (label: string) => click(`[data-testid="sheet"] [aria-label="${label}"]`);
const inSheet = (label: string) =>
  document.body.querySelector(`[data-testid="sheet"] [aria-label="${label}"]`);
const sheetLabels = () =>
  [...document.body.querySelectorAll('[data-testid="sheet"] [aria-label]')].map((element) =>
    element.getAttribute("aria-label"),
  );

describe("카드를 누르면 나오는 시트", () => {
  it("진행 중인 런은 키·상태·제목, Linear·PR 타일, 런 상세 보기, 따로 둔 런 취소를 보이고 닫기 버튼은 없다", async () => {
    await showDashboard("running", demoRunPort);
    await openCard("ACME-150");
    const sheet = document.body.querySelector('[data-testid="sheet"]');
    expect(sheet?.textContent).toContain("ACME-150");
    expect(sheet?.querySelector('[data-testid="pill-running"]')).not.toBeNull();
    expect(sheet?.querySelector('[data-testid="link-tile-linear"]')).not.toBeNull();
    expect(sheet?.querySelector('[data-testid="link-tile-github"]')?.textContent).toBe(
      "PR #212GitHub ↗",
    );
    expect(sheetLabels()).toEqual([
      "Linear에서 ACME-150 열기",
      "PR #212 GitHub에서 열기",
      "런 상세 보기",
      "런 취소",
    ]);
    expect(sheet?.textContent).not.toContain("닫기");
    expect(sheet?.textContent).not.toContain("✕");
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

  it("시트가 열린 동안 새 데이터가 오면 그 런의 지금 상태로 항목을 다시 고른다", async () => {
    const busy = busySnapshot(NOW);
    const { rerender } = await showDashboard("running", demoRunPort, busy);
    await openCard("ACME-150");
    expect(inSheet("런 취소")).not.toBeNull();
    const cancelling: MobileSnapshot = {
      ...busy,
      dashboardFor: (workspaceId) => {
        const board = busy.dashboardFor(workspaceId);
        if (board === null) return null;
        const { running } = board.columns;
        const rest = running.rest.map((run) =>
          run.ticketKey === "ACME-150" ? { ...run, cancelling: true } : run,
        );
        return { ...board, columns: { ...board.columns, running: { ...running, rest } } };
      },
    };
    await rerender(cancelling);
    expect(document.body.querySelector('[data-testid="link-tile-linear"]')).not.toBeNull();
    expect(inSheet("런 취소")).toBeNull();
  });

  it("런 상세 보기는 런 시트의 「런」 탭을 연다", async () => {
    await showDashboard("running", demoRunPort);
    await openCard("ACME-150");
    await choose("런 상세 보기");
    expect(document.body.querySelector('[data-testid="link-tile-linear"]')).toBeNull();
    expect(selectedTab()).toBe("런");
    expect(document.body.textContent).toContain("에이전트 결과");
  });

  it("카드의 주 버튼은 카드 시트를 열지 않고 런 시트의 「질문」 탭을 연다", async () => {
    await showDashboard("running", demoRunPort);
    await click('[role="button"][aria-label="답하기"]');
    expect(selectedTab()).toBe("질문, 답을 기다려요");
    expect(document.body.textContent).toContain("보내면 되돌릴 수 없어요");
    expect(document.body.querySelector('[data-testid="link-tile-linear"]')).toBeNull();
  });

  it("확인하기는 「질문」 탭의 Human Check 답 카드를 연다", async () => {
    await showDashboard("running", demoRunPort);
    await click('[role="button"][aria-label="확인하기"]');
    expect(selectedTab()).toBe("질문, Human Check를 기다려요");
    expect(document.body.querySelector('[data-testid="answer-dock"]')).not.toBeNull();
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
    expect(selectedTab()).toBe("PR");
  });

  it("iOS에서는 시트가 다 닫힌 뒤 고른 일을 해 다음 시트가 뜨게 한다", async () => {
    const os = Platform.OS;
    Reflect.set(Platform, "OS", "ios");
    try {
      await showDashboard("running", demoRunPort);
      await openCard("ACME-150");
      await choose("런 취소");
      expect(document.body.textContent).not.toContain("이 런을 취소할까요?");
      await finishSlideOut(document.body.querySelector('[data-testid="link-tile-linear"]'));
      expect(document.body.querySelector('[data-testid="link-tile-linear"]')).toBeNull();
      expect(document.body.textContent).toContain("이 런을 취소할까요?");
    } finally {
      Reflect.set(Platform, "OS", os);
    }
  });

  it("Linear에서 열기는 트래커가 준 웹 주소를 그대로 열어 앱이 있으면 앱이 받게 한다", async () => {
    const openURL = vi.spyOn(Linking, "openURL").mockResolvedValue(undefined);
    const ticketLink = vi.fn<RunPort["ticketLink"]>(() =>
      Promise.resolve({ kind: "ok", value: LINEAR }),
    );
    await showDashboard("running", { ...demoRunPort, ticketLink });
    await openCard("ACME-150");
    await choose("Linear에서 ACME-150 열기");
    expect(ticketLink.mock.calls[0]?.[0].ticketKey).toBe("ACME-150");
    expect(openURL).toHaveBeenCalledExactlyOnceWith(LINEAR);
    expect(document.body.querySelector('[data-testid="link-tile-linear"]')).toBeNull();
  });

  it("데모에서는 열지 않고 데모라고 알린다", async () => {
    const openURL = vi.spyOn(Linking, "openURL").mockResolvedValue(undefined);
    await showDashboard("running", demoRunPort);
    await openCard("ACME-150");
    await choose("Linear에서 ACME-150 열기");
    expect(openURL).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain("데모 모드에서는 링크를 열지 않아요");
  });

  it("주소를 읽지 못하면 알림 시트로 말한다", async () => {
    await showDashboard("running", {
      ...demoRunPort,
      ticketLink: () => Promise.resolve({ kind: "unavailable" }),
    });
    await openCard("ACME-150");
    await choose("Linear에서 ACME-150 열기");
    expect(document.body.textContent).toContain("Linear를 열지 못했어요");
  });

  it("런 취소는 취소 확인 시트를 연다", async () => {
    await showDashboard("running", demoRunPort);
    await openCard("ACME-150");
    await choose("런 취소");
    expect(document.body.textContent).toContain("이 런을 취소할까요?");
  });

  it("끝난 런 줄에서 티켓과 GitHub PR을 연다", async () => {
    const openURL = vi.spyOn(Linking, "openURL").mockResolvedValue(undefined);
    await showDashboard("done", {
      ...demoRunPort,
      ticketLink: () => Promise.resolve({ kind: "ok", value: LINEAR }),
    });
    await openCard("ACME-117");
    expect(inSheet("런 취소")).toBeNull();
    await choose("PR #203 GitHub에서 열기");
    expect(openURL).toHaveBeenLastCalledWith("https://example.com/acme/pay/pull/203");
    await openCard("ACME-117");
    await choose("Linear에서 ACME-117 열기");
    expect(openURL).toHaveBeenLastCalledWith(LINEAR);
  });

  it("PR을 열지 못하면 알림 시트로 말한다", async () => {
    vi.spyOn(Linking, "openURL").mockRejectedValue(new Error("no handler"));
    await showDashboard("done", demoRunPort);
    await openCard("ACME-117");
    await choose("PR #203 GitHub에서 열기");
    expect(document.body.textContent).toContain("PR을 열지 못했어요");
  });

  it("주소를 기다리는 동안 Linear에서 열기를 다시 골라도 한 번만 연다", async () => {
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
    await choose("Linear에서 ACME-150 열기");
    await openCard("ACME-150");
    await choose("Linear에서 ACME-150 열기");
    await act(async () => {
      answer({ kind: "ok", value: LINEAR });
      await Promise.resolve();
    });
    expect(ticketLink).toHaveBeenCalledOnce();
    expect(openURL).toHaveBeenCalledOnce();
  });
});

describe("Failed 카드 시트의 확인했어요(0235)", () => {
  it("확인했어요는 clear-todo 쓰기를 보내고 To do에서 뺐다고 읽어 주며, 끝난 런이라 런 취소는 없다", async () => {
    const { AccessibilityInfo } = await import("react-native");
    const announce = vi.spyOn(AccessibilityInfo, "announceForAccessibility");
    const write = vi.fn<RunPort["write"]>(() => Promise.resolve({ kind: "sent" }));
    await showDashboard("done", { ...demoRunPort, write });
    await openCard("ACME-119");
    expect(inSheet("런 취소")).toBeNull();
    await choose("확인했어요");
    expect(write.mock.calls.map(([run, request]) => [run.ticketKey, request])).toEqual([
      ["ACME-119", { action: "clear-todo" }],
    ]);
    expect(announce).toHaveBeenCalledWith("To do에서 뺐어요");
  });

  it("서버가 거절하면 알림 시트로 말한다", async () => {
    await showDashboard("done", {
      ...demoRunPort,
      write: () => Promise.resolve({ kind: "refused", reason: "state-changed" }),
    });
    await openCard("ACME-119");
    await choose("확인했어요");
    expect(document.body.textContent).toContain("To do에서 빼지 못했어요");
    expect(document.body.textContent).toContain("런의 상태가 그사이 바뀌었어요");
  });

  it("데모에서는 보내지 않고 데모라고 알린다", async () => {
    await showDashboard("done", demoRunPort);
    await openCard("ACME-119");
    await choose("확인했어요");
    expect(document.body.textContent).toContain("데모 모드에서는 보내지 않아요");
  });

  it("PR 이 병합돼 To do에서 빠진 Failed 줄은 PR 병합됨을 보이고, 메뉴에 확인했어요 대신 다시 맡기기를 둔다", async () => {
    await showDashboard("done", demoRunPort);
    expect(document.body.textContent).toContain("PR #199 병합됨");
    await openCard("ACME-115");
    expect(inSheet("확인했어요")).toBeNull();
    await choose("다시 맡기기");
    expect(document.body.textContent).toContain("다시 맡길까요?");
  });
});
