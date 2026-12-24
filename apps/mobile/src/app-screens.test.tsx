// @vitest-environment jsdom
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { act } from "react";
import type { ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { Linking } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AppScreens } from "./app-screens";
import { DashboardScreen, INITIAL_DASHBOARD_VIEW } from "./dashboard/dashboard-screen";
import { busySnapshot } from "./demo/data";
import { screen, topChrome } from "./design/tokens";

vi.mock("react-native", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-native")>();
  const { createElement } = await import("react");
  return {
    ...actual,
    RefreshControl: ({
      refreshing,
      onRefresh,
      progressViewOffset,
      children,
    }: {
      refreshing: boolean;
      onRefresh?: () => void;
      progressViewOffset?: number;
      children?: ReactNode;
    }) =>
      createElement(
        "div",
        {
          "data-testid": "pull-refresh",
          "aria-busy": refreshing,
          "data-offset": progressViewOffset,
        },
        createElement("button", { "aria-label": "pull", onClick: onRefresh }),
        children,
      ),
  };
});

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);

const NOW = new Date(2026, 10, 23, 12, 0, 0);
const mounted: Array<() => void> = [];

function mountApp(deviceNotifications = true): HTMLElement {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  act(() => {
    root.render(
      <SafeAreaProvider
        initialMetrics={{
          frame: { x: 0, y: 0, width: 390, height: 844 },
          insets: { top: 0, left: 0, right: 0, bottom: 0 },
        }}
      >
        <AppScreens now={NOW} deviceNotifications={deviceNotifications} />
      </SafeAreaProvider>,
    );
  });
  mounted.push(() => {
    act(() => root.unmount());
    host.remove();
  });
  return host;
}

function press(element: Element | null | undefined) {
  if (element === null || element === undefined) throw new Error("element not found");
  act(() => {
    element.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
}

const title = (host: ParentNode) =>
  host.querySelector('[data-testid="dashboard-header"] [role="heading"]')?.textContent;
const chipNames = (host: ParentNode) =>
  [...host.querySelectorAll('[aria-label="보일 카드"] [role="radio"]')].map(
    (chip) => chip.textContent,
  );
function openFromMenu(host: HTMLElement, item: string) {
  press(host.querySelector('[role="button"][aria-label^="더 보기"]'));
  press(byLabel(document.body, item));
}
const RUNNERS = "Runners, 문제 러너 2대";

const byLabel = (host: ParentNode, label: string) => host.querySelector(`[aria-label="${label}"]`);
const tab = (host: HTMLElement, name: string) =>
  [...host.querySelectorAll('[role="tab"]')].find((item) => item.textContent?.endsWith(name));

afterEach(() => {
  for (const unmount of mounted.splice(0)) unmount();
});

describe("Dashboard 데모", () => {
  it("처리할 일이 있는 Running 탭부터 열고, 아래 탭 아이콘의 노란 배지로 수를 보인다", () => {
    const host = mountApp();
    expect(tab(host, "Running")?.getAttribute("aria-selected")).toBe("true");
    expect(tab(host, "Running")?.querySelector('[data-testid="todo-badge"]')?.textContent).toBe(
      "4",
    );
    expect(tab(host, "Queued")?.querySelector('[data-testid="todo-badge"]')).toBeNull();
    expect(title(host)).toBe("Running");
    expect(chipNames(host)).toEqual(["전체 8", "처리할 일만 4"]);
  });

  it("탭 막대는 목록 아래, 화면 맨 아래에 있고 탭을 누르면 큰 제목이 바뀐다", () => {
    const host = mountApp();
    const screen = host.querySelector('[data-testid="dashboard-screen"]');
    const bar = host.querySelector('[data-testid="tab-bar"]');
    const root = bar?.parentElement;
    expect(screen?.contains(bar ?? null)).toBe(true);
    expect(root?.lastElementChild).toBe(bar);
    press(tab(host, "Queued"));
    expect(title(host)).toBe("Queued");
    expect(chipNames(host)).toEqual([]);
  });

  it("위쪽에는 Workspace 줄과 큰 제목, 「더 보기」 버튼만 둔다(GAN-168)", () => {
    const host = mountApp();
    expect(byLabel(host, "Workspace 고르기, 모든 Workspace")?.textContent).toBe("모든 Workspace");
    const more = byLabel(host, "더 보기, 문제 러너 2대");
    expect(more?.textContent).toBe("");
    expect(more?.querySelector('[data-testid="problem-dot"]')).not.toBeNull();
    expect(byLabel(host, RUNNERS)).toBeNull();
    expect(byLabel(host, "설정")).toBeNull();
    expect(host.textContent).not.toContain("Dashboard");
  });

  it("기기 알림을 쓸 수 없으면(웹 데모) 알림 칸 없이 세 칸이다(GAN-168)", () => {
    const host = mountApp(false);
    const names = [...host.querySelectorAll('[data-testid="tab-bar"] [role="tab"]')].map((item) =>
      item.getAttribute("aria-label"),
    );
    expect(names).toEqual(["Queued", "Running, 처리할 일 4개", "Done, 처리할 일 1개"]);
  });

  it("Running 칸에 확인해 주세요 묶음과 카드 행동을 보인다", () => {
    const host = mountApp();
    const text = host.textContent ?? "";
    expect(text.indexOf("확인해 주세요")).toBeLessThan(text.indexOf("ACME-138"));
    for (const label of ["확인하기", "답하기", "거절", "재개하기"]) {
      expect(byLabel(host, label)).not.toBeNull();
    }
    expect(text).toContain("Ganger에서 멈춤");
    expect(text).toContain("보고 없이 멈춤");
    expect(text).toContain("취소 중");
    expect(text).toContain("CI 실패");
    expect(text).toContain("+1");
  });

  it("Queued 칸은 이유와 선행 티켓 칩, 멈춘 기다림 테두리를 보인다", () => {
    const host = mountApp();
    press(tab(host, "Queued"));
    const text = host.textContent ?? "";
    expect(text).toContain("빈 러너를 기다려요");
    expect(text).toContain("선행 티켓이 취소됐어요");
    expect(text).toContain("ACME-120");
    expect(host.querySelectorAll('[data-testid="card-problem"]')).toHaveLength(1);
  });

  it("Done 칸은 Failed 카드를 위에, 나머지를 한 줄 묶음으로 보인다", () => {
    const host = mountApp();
    press(tab(host, "Done"));
    const text = host.textContent ?? "";
    expect(byLabel(host, "런 상세")).not.toBeNull();
    expect(byLabel(host, "다시 맡기기")).not.toBeNull();
    expect(text).not.toContain("처리할 일 없이 끝났어요");
    expect(text.indexOf("ACME-119")).toBeLessThan(text.indexOf("ACME-117"));
    expect(text).toContain("Succeeded");
    expect(text).toContain("Canceled");
    expect(text).toContain("PR #199 병합됨");
  });

  it("[처리할 일만 N] 칩을 고르면 꼬리표 없는 카드를 숨기고, [전체]로 돌아온다", () => {
    const host = mountApp();
    const chip = (label: string) => host.querySelector(`[role="radio"][aria-label="${label}"]`);
    expect(chip("전체, 8개")?.getAttribute("aria-checked")).toBe("true");
    expect(chip("처리할 일만, 4개")?.textContent).toBe("처리할 일만 4");
    expect(host.textContent).toContain("ACME-150");
    press(chip("처리할 일만, 4개"));
    expect(chip("처리할 일만, 4개")?.getAttribute("aria-checked")).toBe("true");
    expect(host.textContent).not.toContain("ACME-150");
    expect(host.textContent).toContain("ACME-138");
    press(chip("전체, 8개"));
    expect(host.textContent).toContain("ACME-150");
  });

  it("Workspace를 고르면 그 Workspace의 런만 남는다", () => {
    const host = mountApp();
    press(byLabel(host, "Workspace 고르기, 모든 Workspace"));
    press(byLabel(document.body, "Growth"));
    expect(host.textContent).toContain("ACME-131");
    expect(host.textContent).not.toContain("ACME-138");
  });

  it("재개하기는 데모에서 보내지 않고 안내만 한다", async () => {
    const host = mountApp();
    await act(async () => {
      byLabel(host, "재개하기")?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      await Promise.resolve();
    });
    expect(document.body.textContent).toContain("데모 모드에서는 보내지 않아요");
  });
});

describe("당겨서 새로고침(GAN-7)", () => {
  function mountDashboard(onRefresh?: () => Promise<void>): HTMLElement {
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    act(() => {
      root.render(
        <SafeAreaProvider
          initialMetrics={{
            frame: { x: 0, y: 0, width: 390, height: 844 },
            insets: { top: 0, left: 0, right: 0, bottom: 0 },
          }}
        >
          <DashboardScreen
            snapshot={busySnapshot(NOW)}
            view={INITIAL_DASHBOARD_VIEW}
            onViewChange={() => undefined}
            onOpenRunners={() => undefined}
            onOpenSettings={() => undefined}
            {...(onRefresh === undefined ? {} : { onRefresh })}
          />
        </SafeAreaProvider>,
      );
    });
    mounted.push(() => {
      act(() => root.unmount());
      host.remove();
    });
    return host;
  }

  it("Dashboard를 당기면 다시 읽기를 부르고, 끝날 때까지 새로고침 표시를 보인다", async () => {
    let finish: () => void = () => undefined;
    const onRefresh = vi.fn<() => Promise<void>>(
      () => new Promise<void>((resolve) => (finish = resolve)),
    );
    const host = mountDashboard(onRefresh);
    const control = () => host.querySelector('[data-testid="pull-refresh"]');
    expect(control()?.getAttribute("aria-busy")).toBe("false");
    press(byLabel(host, "pull"));
    expect(onRefresh).toHaveBeenCalledOnce();
    expect(control()?.getAttribute("aria-busy")).toBe("true");
    await act(async () => {
      finish();
      await Promise.resolve();
    });
    expect(control()?.getAttribute("aria-busy")).toBe("false");
  });

  it("Dashboard 새로고침 표시는 콘텐츠가 시작하는 높이에 나온다(GAN-168)", () => {
    const host = mountDashboard(vi.fn<() => Promise<void>>(() => Promise.resolve()));
    expect(host.querySelector('[data-testid="pull-refresh"]')?.getAttribute("data-offset")).toBe(
      String(topChrome.contentTop),
    );
  });

  it("다시 읽을 곳이 없는 데모 Dashboard는 당겨서 새로고침을 달지 않는다", () => {
    const host = mountDashboard();
    expect(host.querySelector('[data-testid="pull-refresh"]')).toBeNull();
  });
});

describe("화면 오가기", () => {
  it("Runners에 다녀와도 고른 칸과 Workspace가 남는다", () => {
    const host = mountApp();
    press(byLabel(host, "Workspace 고르기, 모든 Workspace"));
    press(byLabel(document.body, "Growth"));
    press(tab(host, "Queued"));
    openFromMenu(host, RUNNERS);
    press(byLabel(host, "뒤로"));
    expect(tab(host, "Queued")?.getAttribute("aria-selected")).toBe("true");
    expect(byLabel(host, "Workspace 고르기, Growth")).not.toBeNull();
  });

  it.each([
    [RUNNERS, "Runners"],
    ["설정", "설정"],
  ])("「⋯」에서 %s 화면을 열고, 뒤로 가면 보던 칸·Workspace로 돌아온다(GAN-168)", (item, name) => {
    const host = mountApp();
    press(byLabel(host, "Workspace 고르기, 모든 Workspace"));
    press(byLabel(document.body, "Growth"));
    press(tab(host, "Done"));
    openFromMenu(host, item);
    const header = host.querySelector('[data-testid="screen-header"]');
    expect(header?.querySelector('[role="heading"]')?.textContent).toBe(name);
    press(byLabel(host, "뒤로"));
    expect(host.querySelector('[data-testid="screen-header"]')).toBeNull();
    expect(tab(host, "Done")?.getAttribute("aria-selected")).toBe("true");
    expect(byLabel(host, "Workspace 고르기, Growth")).not.toBeNull();
  });

  it.each([RUNNERS, "설정"])(
    "%s 화면 머리는 뒤로 버튼과 큰 제목이 다른 줄이다(GAN-168)",
    (item) => {
      const host = mountApp();
      openFromMenu(host, item);
      const header = host.querySelector('[data-testid="screen-header"]');
      const back = header?.querySelector('[data-testid="back-button"]');
      const titleRow = header?.querySelector('[data-testid="screen-title"]');
      if (!header || !back || !titleRow) throw new Error("screen header not found");
      expect([...header.children]).toEqual([back, titleRow]);
      expect(titleRow.contains(byLabel(header, "뒤로"))).toBe(false);
      expect(getComputedStyle(header).flexDirection).toBe("column");
      expect(getComputedStyle(header).paddingLeft).toBe(`${screen.margin}px`);
      expect(getComputedStyle(header).paddingRight).toBe(`${screen.margin}px`);
    },
  );

  it("설정에서 끈 알림 종류가 다시 들어가도 꺼져 있다", () => {
    const host = mountApp();
    openFromMenu(host, "설정");
    const permission = () => host.querySelector('[role="switch"][aria-label="Permission"]');
    press(permission());
    expect(permission()?.getAttribute("aria-checked")).toBe("false");
    press(byLabel(host, "뒤로"));
    openFromMenu(host, "설정");
    expect(permission()?.getAttribute("aria-checked")).toBe("false");
  });
});

describe("알림 칸 데모(GAN-52, GAN-168)", () => {
  async function settle(element: Element | null | undefined) {
    if (element === null || element === undefined) throw new Error("element not found");
    await act(async () => {
      element.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }

  const selectedSheetTab = () =>
    document.body
      .querySelector('[data-testid="segmented"] [role="tab"][aria-selected="true"]')
      ?.getAttribute("aria-label");

  const notificationCard = (host: ParentNode, key: string) =>
    host.querySelector(`[role="button"][aria-label*="${key}"]`);

  const sectionOf = (host: HTMLElement, title: string) =>
    [...host.querySelectorAll('[role="heading"]')].find((heading) => heading.textContent === title)
      ?.parentElement;

  function openNotifications() {
    const host = mountApp();
    press(byLabel(host, "알림, 처리할 일 5개"));
    return host;
  }

  it("알림 탭을 누르면 알림 본문이 같은 화면에 보이고, 막대가 남으며, 뒤로 버튼 있는 화면 머리가 없다", () => {
    const host = openNotifications();
    const screenRoot = host.querySelector('[data-testid="dashboard-screen"]');
    expect(screenRoot?.getAttribute("aria-hidden")).not.toBe("true");
    expect(screenRoot?.querySelector('[data-testid="notifications-panel"]')).not.toBeNull();
    expect(title(host)).toBe("알림");
    expect(tab(host, "알림")?.getAttribute("aria-selected")).toBe("true");
    expect(host.querySelector('[data-testid="screen-header"]')).toBeNull();
    expect(byLabel(host, "뒤로")).toBeNull();
    press(tab(host, "Running"));
    expect(title(host)).toBe("Running");
    expect(host.querySelector('[data-testid="notifications-panel"]')).toBeNull();
  });

  it("처리할 일은 최신순으로 「처리할 일 N」 묶음에 둔다", () => {
    const host = openNotifications();
    const todo = sectionOf(host, "처리할 일 5");
    const keys = [...(todo?.querySelectorAll('[role="button"]') ?? [])].map(
      (card) => /ACME-\d+/.exec(card.getAttribute("aria-label") ?? "")?.[0],
    );
    expect(keys).toEqual(["ACME-131", "ACME-142", "ACME-138", "ACME-127", "ACME-119"]);
    expect(todo?.textContent).toContain("Growth · acme-runner");
    expect(todo?.textContent).toContain("3분 전");
  });

  it("질문 카드는 그 런 시트 「질문」 탭을 연다", async () => {
    const host = openNotifications();
    await settle(notificationCard(sectionOf(host, "처리할 일 5") ?? host, "ACME-138"));
    expect(selectedSheetTab()).toBe("질문, 답을 기다려요");
    expect(title(host)).toBe("알림");
  });

  it.each([
    ["Human Check", "ACME-142", "질문, Human Check를 기다려요"],
    ["Permission", "ACME-131", "질문, 답을 기다려요"],
    ["Failed", "ACME-119", "런"],
    ["Disconnected", "ACME-127", "런"],
  ])("%s 카드는 그 런 시트의 맞는 탭을 연다", async (_kind, key, selected) => {
    const host = openNotifications();
    await settle(notificationCard(sectionOf(host, "처리할 일 5") ?? host, key));
    expect(selectedSheetTab()).toBe(selected);
  });

  it("러너 알림은 「러너」 묶음에 있고 처리할 일 수에 세지 않으며, 누르면 Runners를 연다", () => {
    const host = openNotifications();
    const runners = sectionOf(host, "러너");
    expect(runners?.textContent).toContain("studio");
    expect(runners?.textContent).toContain("Offline");
    expect(
      sectionOf(host, "처리할 일 5")?.querySelector('[data-testid="pill-offline"]'),
    ).toBeNull();
    expect(sectionOf(host, "처리할 일 5")?.querySelectorAll('[role="button"]')).toHaveLength(5);
    press(runners?.querySelector('[role="button"]'));
    expect(host.textContent).toContain("고치기는 Ganger 웹이나 데스크톱 앱의 Runners에서 해요");
    press(byLabel(host, "뒤로"));
    expect(sectionOf(host, "러너")).not.toBeUndefined();
    expect(tab(host, "알림")?.getAttribute("aria-selected")).toBe("true");
  });

  it("지난 알림은 회색 알약과 「해결됨 · 시각」을 보이고, 런이 있으면 그 런 시트를 연다", async () => {
    const host = openNotifications();
    const history = sectionOf(host, "지난 알림 · 7일");
    expect(history?.textContent).toContain("해결됨 · 1시간 전");
    expect(history?.querySelectorAll('[data-testid="pill-resolved"]')).toHaveLength(3);
    expect(notificationCard(history ?? host, "ACME-120")).toBeNull();
    expect(
      history?.querySelector('[aria-label*="ACME-120"]')?.getAttribute("aria-label"),
    ).toContain("해결됨 · 1시간 전");
    await settle(notificationCard(history ?? host, "ACME-117"));
    expect(selectedSheetTab()).toBe("런");
  });

  it("알림이 하나도 없으면 빈 화면 문구를 보인다", () => {
    const host = mountApp();
    openFromMenu(host, "설정");
    press(host.querySelector('[role="switch"][aria-label="빈 화면 미리 보기"]'));
    press(byLabel(host, "뒤로"));
    press(byLabel(host, "알림"));
    expect(host.textContent).toContain(
      "받은 알림이 없어요. 에이전트가 묻거나 멈추면 여기에 모아 둘게요.",
    );
  });
});

describe("Runners 데모", () => {
  it("「⋯」 메뉴에서 연 화면에서 고치는 곳을 안내한다", () => {
    const host = mountApp();
    openFromMenu(host, RUNNERS);
    const text = host.textContent ?? "";
    expect(text).toContain("고치기는 Ganger 웹이나 데스크톱 앱의 Runners에서 해요");
    expect(text).toContain("GitHub 인증을 다시 해야 해요");
    expect(text).toContain("Claude 5시간 한도에 닿았어요");
    expect(text).toContain("사용량을 읽지 못했어요");
    expect(text).toContain("Claude 주간");
    expect(host.querySelectorAll('[role="progressbar"]').length).toBeGreaterThan(0);
    press(byLabel(host, "뒤로"));
    expect(tab(host, "Running")?.getAttribute("aria-selected")).toBe("true");
  });
});

describe("설정 데모", () => {
  it("알림 종류를 데스크톱과 같은 5묶음으로 보인다", () => {
    const host = mountApp();
    openFromMenu(host, "설정");
    for (const kind of [
      "Question",
      "Permission",
      "Human Check",
      "Failed · Disconnected",
      "Runner Issue",
    ]) {
      expect(host.textContent).toContain(kind);
    }
    expect(host.textContent).toContain("Expo Push");
    expect(host.textContent).toContain("앱 버전");
  });

  it("빈 화면 미리 보기를 켜면 Dashboard에 쉬는 마스코트가 나온다", () => {
    const host = mountApp();
    openFromMenu(host, "설정");
    const switches = host.querySelectorAll('input[type="checkbox"]');
    press(switches[switches.length - 1]);
    press(byLabel(host, "뒤로"));
    expect(host.querySelector('[data-testid="mascot-resting"]')).not.toBeNull();
    expect(host.textContent).toContain("에이전트가 묻거나 멈추면 알려 줄게요.");
    expect(host.textContent).toContain("처리할 일도, 진행 중인 런도 없어요.");
  });
});

describe("데모 표시와 외부 링크(GAN-11)", () => {
  const demoChips = (root: ParentNode | null | undefined) =>
    [...(root?.querySelectorAll('[data-testid="chip-neutral"]') ?? [])].filter(
      (chip) => chip.textContent === "데모",
    );
  const dashboardTop = (host: HTMLElement) =>
    host.querySelector('[data-testid="dashboard-header"]');

  async function settle(element: Element | null | undefined) {
    if (element === null || element === undefined) throw new Error("element not found");
    await act(async () => {
      element.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
  const inSheet = (label: string) =>
    document.body.querySelector(`[data-testid="sheet"] [aria-label="${label}"]`);

  it("Dashboard 머리에 Workspace 줄 옆에 데모 칩을 두고 글래스 원에는 두지 않는다", () => {
    const host = mountApp();
    expect(demoChips(dashboardTop(host))).toHaveLength(1);
    const workspace = byLabel(host, "Workspace 고르기, 모든 Workspace");
    expect(demoChips(workspace?.parentElement)).toHaveLength(1);
    expect(demoChips(workspace)).toHaveLength(0);
    expect(demoChips(host.querySelector('[data-testid="dashboard-more"]'))).toHaveLength(0);
  });

  it("Runners와 설정 머리에도 데모 칩을 둔다", () => {
    const host = mountApp();
    openFromMenu(host, RUNNERS);
    expect(demoChips(host.querySelector('[data-testid="screen-header"]'))).toHaveLength(1);
    press(byLabel(host, "뒤로"));
    openFromMenu(host, "설정");
    expect(demoChips(host.querySelector('[data-testid="screen-header"]'))).toHaveLength(1);
  });

  it("연결한 Dashboard에는 데모 칩이 없다", () => {
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    act(() => {
      root.render(
        <SafeAreaProvider
          initialMetrics={{
            frame: { x: 0, y: 0, width: 390, height: 844 },
            insets: { top: 0, left: 0, right: 0, bottom: 0 },
          }}
        >
          <DashboardScreen
            snapshot={busySnapshot(NOW)}
            view={INITIAL_DASHBOARD_VIEW}
            onViewChange={() => undefined}
            onOpenRunners={() => undefined}
            onOpenSettings={() => undefined}
          />
        </SafeAreaProvider>,
      );
    });
    mounted.push(() => {
      act(() => root.unmount());
      host.remove();
    });
    expect(demoChips(host)).toHaveLength(0);
  });

  it("런 탭의 Linear 카드는 데모에서 열지 않고 안내한다", async () => {
    const openURL = vi.spyOn(Linking, "openURL").mockResolvedValue(undefined);
    const host = mountApp();
    await settle(host.querySelector('[role="button"][aria-label*="ACME-150"]'));
    await settle(inSheet("Linear에서 ACME-150 열기"));
    expect(openURL).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain("데모 모드에서는 링크를 열지 않아요");
    openURL.mockRestore();
  });

  it("PR 탭의 GitHub에서 열기도 데모에서 열지 않고 안내한다", async () => {
    const openURL = vi.spyOn(Linking, "openURL").mockResolvedValue(undefined);
    const host = mountApp();
    await settle(host.querySelector('[role="button"][aria-label*="ACME-150"]'));
    await settle(inSheet("PR, PR에 문제가 있어요"));
    await settle(inSheet("GitHub에서 열기"));
    expect(openURL).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain("데모 모드에서는 링크를 열지 않아요");
    openURL.mockRestore();
  });
});

describe("제품 앱 경계", () => {
  it("저장소의 demo 패키지를 import 하지 않는다", () => {
    const root = join(import.meta.dirname, "..");
    const files = [
      join(root, "index.ts"),
      ...readdirSync(join(root, "src"), { recursive: true, encoding: "utf8" })
        .filter((file) => /\.tsx?$/.test(file) && !file.includes(".test."))
        .map((file) => join(root, "src", file)),
    ];
    expect(files.length).toBeGreaterThan(10);
    for (const file of files) {
      expect(readFileSync(file, "utf8")).not.toMatch(/from "(?:\.\.\/)+demo\/src|@ganger\/demo/);
    }
  });
});
