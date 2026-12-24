// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act } from "react";
import type { ReactNode } from "react";
import Activity from "lucide-react-native/icons/activity";
import Bell from "lucide-react-native/icons/bell";
import Check from "lucide-react-native/icons/check";
import Clock from "lucide-react-native/icons/clock";
import Ellipsis from "lucide-react-native/icons/ellipsis";
import ScanLine from "lucide-react-native/icons/scan-line";
import Server from "lucide-react-native/icons/server";
import Settings from "lucide-react-native/icons/settings";
import { createRoot } from "react-dom/client";
import { SafeAreaInsetsContext, SafeAreaProvider } from "react-native-safe-area-context";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  BrandMascot,
  DEFAULT_MASCOT_ART,
  RESTING_MASCOT_PATHS,
  RestingMascot,
  Wordmark,
} from "./brand";
import {
  AnswerRow,
  BackButton,
  BlockerChip,
  Button,
  Card,
  CardFooter,
  CardInfo,
  CheckList,
  Chip,
  Glass,
  ChoiceChips,
  HistoryEntry,
  HistoryRow,
  TagList,
  LinkButton,
  LinkCard,
  MenuButton,
  NoticeBand,
  PickerButton,
  PressableRow,
  RadioRow,
  SegmentedControl,
  SentStatus,
  SplitButton,
  StepList,
  TextButton,
  Sheet,
  SheetBody,
  SheetEmpty,
  StatusPill,
  SwitchRow,
  TabBar,
  TextField,
  TodoBadge,
  buttonColorsOf,
  pillColorsOf,
} from "./components";
import { ICONS, NextIcon } from "./icons";
import { AccessibilityInfo, Animated, Dimensions, PanResponder, Platform } from "react-native";
import type { PanResponderCallbacks, PanResponderGestureState } from "react-native";

import { KeptScreen } from "../kept-screen";
import { WORDMARK } from "./wordmark";
import { fakeKeyboard } from "../testing/keyboard";
import { onIos, systemSheet } from "../testing/system-sheet";
import { nativePropOf } from "../testing/native-props";
import { Text, toneColorOf } from "./text";
import { colors, floatingBar, glass, radius, screen, size } from "./tokens";

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);

const mounted: Array<() => void> = [];

function mountRerendering(node: ReactNode) {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const rerender = (next: ReactNode) =>
    act(() => {
      root.render(
        <SafeAreaProvider
          initialMetrics={{
            frame: { x: 0, y: 0, width: 390, height: 844 },
            insets: { top: 0, left: 0, right: 0, bottom: 0 },
          }}
        >
          {next}
        </SafeAreaProvider>,
      );
    });
  rerender(node);
  mounted.push(() => {
    act(() => root.unmount());
    host.remove();
  });
  return { host, rerender };
}

function mount(node: ReactNode): HTMLElement {
  return mountRerendering(node).host;
}

function press(element: Element | null) {
  if (element === null) throw new Error("element not found");
  act(() => {
    element.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
}

afterEach(() => {
  for (const unmount of mounted.splice(0)) unmount();
  vi.restoreAllMocks();
});

describe("Button", () => {
  it("누르면 onPress를 부른다", () => {
    const onPress = vi.fn<() => void>();
    const host = mount(<Button label="재개하기" onPress={onPress} />);
    press(host.querySelector('[role="button"]'));
    expect(onPress).toHaveBeenCalledOnce();
  });

  it("answer는 Question 알약 계열, check는 Human Check 알약 계열 색이다", () => {
    const answer = buttonColorsOf("answer");
    expect(answer.surface).toBe(colors.answerSoft);
    expect(toneColorOf(answer.tone)).toBe(colors.answer);
    expect(answer.surface).toBe(pillColorsOf("question").surface);
    const check = buttonColorsOf("check");
    expect(check.surface).toBe(colors.checkSoft);
    expect(toneColorOf(check.tone)).toBe(colors.check);
    expect(check.surface).toBe(pillColorsOf("human-check").surface);
  });

  it("기존 변형의 색은 그대로다", () => {
    expect(buttonColorsOf("primary").surface).toBe(colors.accent);
    expect(toneColorOf(buttonColorsOf("primary").tone)).toBe(colors.textOnAccent);
    expect(buttonColorsOf("secondary").surface).toBe(colors.bgControl);
    expect(toneColorOf(buttonColorsOf("secondary").tone)).toBe(colors.textPrimary);
    expect(buttonColorsOf("danger").surface).toBe(colors.bgControl);
    expect(toneColorOf(buttonColorsOf("danger").tone)).toBe(colors.problem);
  });

  it("고른 변형을 표시하고, 고르지 않으면 secondary다", () => {
    const host = mount(
      <>
        <Button label="답하기" variant="answer" />
        <Button label="확인하기" variant="check" />
        <Button label="재개하기" />
      </>,
    );
    const ids = [...host.querySelectorAll('[role="button"]')].map((button) =>
      button.getAttribute("data-testid"),
    );
    expect(ids).toEqual(["button-answer", "button-check", "button-secondary"]);
  });

  it("꺼져 있으면 부르지 않는다", () => {
    const onPress = vi.fn<() => void>();
    const host = mount(<Button label="재개하기" disabled onPress={onPress} />);
    press(host.querySelector('[role="button"]'));
    expect(onPress).not.toHaveBeenCalled();
  });
});

describe("TodoBadge", () => {
  it("처리할 일이 없으면 그리지 않는다", () => {
    const host = mount(<TodoBadge count={0} label="처리할 일 0개" />);
    expect(host.querySelector('[data-testid="todo-badge"]')).toBeNull();
  });

  it("처리할 일 수를 보인다", () => {
    const host = mount(<TodoBadge count={3} label="처리할 일 3개" />);
    expect(host.querySelector('[data-testid="todo-badge"]')?.textContent).toBe("3");
  });
});

describe("TabBar", () => {
  const options = [
    {
      value: "queued",
      label: "Queued",
      icon: "queued",
      todoCount: 0,
      todoLabel: "처리할 일 0개",
      accessibilityLabel: "Queued",
    },
    {
      value: "running",
      label: "Running",
      icon: "running",
      todoCount: 2,
      todoLabel: "처리할 일 2개",
      accessibilityLabel: "Running, 처리할 일 2개",
    },
  ] as const;

  it("고른 탭을 알리고 다른 탭을 누르면 값을 넘긴다", () => {
    const onChange = vi.fn<(next: "queued" | "running") => void>();
    const host = mount(
      <TabBar label="런 상태" options={options} value="queued" onChange={onChange} />,
    );
    expect(host.querySelector('[role="tablist"]')?.getAttribute("aria-label")).toBe("런 상태");
    const tabs = host.querySelectorAll('[role="tab"]');
    expect(tabs[0]?.getAttribute("aria-selected")).toBe("true");
    expect(tabs[1]?.getAttribute("aria-selected")).toBe("false");
    expect(tabs[1]?.getAttribute("aria-label")).toBe("Running, 처리할 일 2개");
    press(tabs[1] ?? null);
    expect(onChange).toHaveBeenCalledWith("running");
  });

  it("탭마다 아이콘과 이름을 두고, 처리할 일이 있는 탭 아이콘에만 배지를 붙인다", () => {
    const host = mount(
      <TabBar label="런 상태" options={options} value="queued" onChange={() => {}} />,
    );
    const tabs = [...host.querySelectorAll('[role="tab"]')];
    expect(tabs.map((tab) => tab.querySelector("svg") !== null)).toEqual([true, true]);
    expect(tabs[0]?.querySelector('[data-testid="todo-badge"]')).toBeNull();
    expect(tabs[1]?.querySelector('[data-testid="todo-badge"]')?.textContent).toBe("2");
  });

  it("누르는 곳은 44보다 높다", () => {
    const host = mount(
      <TabBar label="런 상태" options={options} value="queued" onChange={() => {}} />,
    );
    const tab = host.querySelector('[role="tab"]');
    if (!(tab instanceof HTMLElement)) throw new Error("tab not found");
    expect(parseFloat(getComputedStyle(tab).minHeight)).toBeGreaterThanOrEqual(size.touchTarget);
  });
});

describe("MenuButton(GAN-168)", () => {
  const itemsWith = (problemDot: boolean) => {
    const onRunners = vi.fn<() => void>();
    const onSettings = vi.fn<() => void>();
    const items = [
      {
        icon: "runners",
        label: "Runners",
        accessibilityLabel: problemDot ? "Runners, 문제 러너 2대" : "Runners",
        problemDot,
        onPress: onRunners,
      },
      {
        icon: "settings",
        label: "설정",
        accessibilityLabel: "설정",
        problemDot: false,
        onPress: onSettings,
      },
    ] as const;
    return { items, onRunners, onSettings };
  };
  const menuOf = (problemDot: boolean, items: ReturnType<typeof itemsWith>["items"]) => (
    <MenuButton
      accessibilityLabel={problemDot ? "더 보기, 문제 러너 2대" : "더 보기"}
      title="더 보기"
      closeLabel="닫기"
      problemDot={problemDot}
      items={items}
    />
  );

  it("44 글래스 원이고 solid일 때 단색 면이며, 문제가 있으면 빨간 점을 둔다", () => {
    const { items } = itemsWith(true);
    const host = mount(menuOf(true, items));
    const face = getComputedStyle(element(host, '[data-testid="menu-button"]'));
    expect(face.width).toBe(`${size.touchTarget}px`);
    expect(face.height).toBe(`${size.touchTarget}px`);
    expect(face.borderTopLeftRadius).toBe(`${radius.full}px`);
    expect(face.backgroundColor).toBe(cssColor(glass.solidFace));
    const dot = element(host, '[data-testid="menu-button"] [data-testid="problem-dot"]');
    expect(getComputedStyle(dot).backgroundColor).toBe(cssColor(colors.problem));
    expect(
      mount(menuOf(false, itemsWith(false).items)).querySelector('[data-testid="problem-dot"]'),
    ).toBeNull();
  });

  it("웹에서는 누르면 두 줄짜리 시트를 열고, 줄을 누르면 시트를 닫고 부른다", async () => {
    const { items, onRunners } = itemsWith(true);
    const host = mount(menuOf(true, items));
    press(element(host, '[role="button"][aria-label="더 보기, 문제 러너 2대"]'));
    const rows = [...document.body.querySelectorAll('[data-testid="pressable-row"]')];
    expect(rows.map((row) => row.getAttribute("aria-label"))).toEqual([
      "Runners, 문제 러너 2대",
      "설정",
    ]);
    expect(rows.map((row) => row.querySelector('[data-testid="problem-dot"]') !== null)).toEqual([
      true,
      false,
    ]);
    press(rows[0] ?? null);
    expect(onRunners).toHaveBeenCalledOnce();
    await act(async () => {
      for (
        let layer = rows[0]?.parentElement ?? null;
        layer !== null;
        layer = layer.parentElement
      ) {
        layer.dispatchEvent(new Event("webkitAnimationEnd", { bubbles: true }));
      }
      await Promise.resolve();
    });
    expect(document.body.querySelector('[data-testid="pressable-row"]')).toBeNull();
  });

  describe("iPhone 시스템 메뉴", () => {
    onIos();

    const menuItems = (host: HTMLElement) => [
      ...host.querySelectorAll('[data-testid="system-menu-item"]'),
    ];

    it("메뉴와 항목에 이름을 주고, 문제 러너가 있으면 Runners 아이콘 자리에 빨간 점을 둔다", () => {
      const host = mount(menuOf(true, itemsWith(true).items));
      const menu = element(host, '[data-testid="system-menu"]');
      expect(nativePropOf(menu, "modifiers")).toEqual([
        { $type: "accessibilityLabel", label: "더 보기, 문제 러너 2대" },
      ]);
      const [runners, settings] = menuItems(host);
      if (runners === undefined || settings === undefined) throw new Error("items not found");
      expect(nativePropOf(runners, "systemImage")).toBe("circle.fill");
      expect(nativePropOf(runners, "modifiers")).toEqual([
        { $type: "accessibilityLabel", label: "Runners, 문제 러너 2대" },
        { $type: "tint", color: colors.problem },
      ]);
      expect(nativePropOf(settings, "systemImage")).toBe("gearshape");
      expect(document.body.querySelector('[data-testid="system-sheet"]')).toBeNull();
    });

    it("문제 러너가 없으면 서버 아이콘이고, 항목을 누르면 부른다", () => {
      const { items, onRunners, onSettings } = itemsWith(false);
      const host = mount(menuOf(false, items));
      const [runners, settings] = menuItems(host);
      if (runners === undefined || settings === undefined) throw new Error("items not found");
      expect(nativePropOf(runners, "systemImage")).toBe("server.rack");
      press(runners);
      press(settings);
      expect(onRunners).toHaveBeenCalledOnce();
      expect(onSettings).toHaveBeenCalledOnce();
    });
  });
});

function drawnIcons(host: ParentNode): Array<string | null> {
  return [...host.querySelectorAll("svg")].map((svg) => {
    expect(svg.getAttribute("aria-hidden")).toBe("true");
    const name = [...svg.classList].find((item) => item.startsWith("lucide-"));
    return name === undefined ? null : name.slice("lucide-".length);
  });
}

describe("Lucide 아이콘(GAN-34)", () => {
  it("이름마다 대응표의 Lucide 컴포넌트를 고른다", () => {
    expect(ICONS).toEqual({
      notifications: Bell,
      runners: Server,
      settings: Settings,
      queued: Clock,
      running: Activity,
      done: Check,
      qr: ScanLine,
      more: Ellipsis,
    });
  });

  it("더 보기 버튼은 점 셋이고 메뉴 줄은 서버·톱니다", () => {
    const item = { problemDot: false, onPress: () => {} };
    const host = mount(
      <MenuButton
        accessibilityLabel="더 보기"
        title="더 보기"
        closeLabel="닫기"
        items={[
          { ...item, icon: "runners", label: "Runners", accessibilityLabel: "Runners" },
          { ...item, icon: "settings", label: "설정", accessibilityLabel: "설정" },
        ]}
      />,
    );
    expect(drawnIcons(host)).toEqual(["ellipsis"]);
    press(element(host, '[role="button"]'));
    expect(drawnIcons(element(document.body, '[data-testid="sheet"]'))).toEqual([
      "server",
      "settings",
    ]);
  });

  it("Queued·Running·Done·알림 탭은 시계·활동·체크·종이다", () => {
    const tab = { todoCount: 0, todoLabel: "" };
    const host = mount(
      <TabBar
        label="런 상태"
        value="queued"
        onChange={() => {}}
        options={[
          {
            ...tab,
            value: "queued",
            label: "Queued",
            icon: "queued",
            accessibilityLabel: "Queued",
          },
          {
            ...tab,
            value: "running",
            label: "Running",
            icon: "running",
            accessibilityLabel: "Running",
          },
          { ...tab, value: "done", label: "Done", icon: "done", accessibilityLabel: "Done" },
          {
            ...tab,
            value: "notifications",
            label: "알림",
            icon: "notifications",
            accessibilityLabel: "알림",
          },
        ]}
      />,
    );
    expect(drawnIcons(host)).toEqual(["clock", "activity", "check", "bell"]);
  });

  it("바깥 링크·뒤로·QR·펼침·다음도 Lucide 아이콘이다", () => {
    const onPress = () => {};
    const icons = (node: ReactNode) => drawnIcons(mount(node));
    expect(icons(<LinkButton label="열기" onPress={onPress} />)).toEqual(["external-link"]);
    expect(icons(<BackButton label="뒤로" onPress={onPress} />)).toEqual(["chevron-left"]);
    expect(icons(<Button label="QR 읽기" icon="qr" />)).toEqual(["scan-line"]);
    expect(
      icons(<PickerButton label="acme" accessibilityLabel="acme" onPress={onPress} />),
    ).toEqual(["chevron-down"]);
    expect(
      icons(
        <SplitButton
          label="합치기"
          groupLabel="합치기"
          menuLabel="더 보기"
          onPress={onPress}
          onMenuPress={onPress}
        />,
      ),
    ).toEqual(["chevron-down"]);
    expect(icons(<NextIcon color={colors.textTertiary} iconSize={size.chevron} />)).toEqual([
      "chevron-right",
    ]);
  });

  it("작은 기호의 선은 크기와 상관없이 화면에서 전과 같은 굵기다", () => {
    const strokeOf = (node: ReactNode) =>
      Number(mount(node).querySelector("svg path")?.getAttribute("stroke-width"));
    const onPress = () => {};
    expect((strokeOf(<LinkButton label="열기" onPress={onPress} />) * size.menuIcon) / 24).toBe(
      1.875,
    );
    expect(
      (strokeOf(<PickerButton label="acme" accessibilityLabel="acme" onPress={onPress} />) *
        size.chevron) /
        24,
    ).toBe(1.5);
    expect(strokeOf(<BackButton label="뒤로" onPress={onPress} />)).toBe(2);
  });
});

describe("ChoiceChips", () => {
  it("하나만 고른 칩 묶음이고 누르면 값을 넘긴다", () => {
    const onChange = vi.fn<(next: "all" | "todo") => void>();
    const host = mount(
      <ChoiceChips
        label="보일 카드"
        options={[
          { value: "all", label: "전체" },
          { value: "todo", label: "처리할 일만 3", accessibilityLabel: "처리할 일만, 3개" },
        ]}
        value="all"
        onChange={onChange}
      />,
    );
    const radios = [...host.querySelectorAll('[role="radio"]')];
    expect(radios.map((radio) => radio.getAttribute("aria-checked"))).toEqual(["true", "false"]);
    expect(radios[1]?.getAttribute("aria-label")).toBe("처리할 일만, 3개");
    expect(radios[1]?.textContent).toBe("처리할 일만 3");
    press(radios[1] ?? null);
    expect(onChange).toHaveBeenCalledWith("todo");
  });
});

describe("StatusPill", () => {
  it("상태 이름을 보인다", () => {
    const host = mount(<StatusPill status="human-check" label="Human Check" />);
    expect(host.textContent).toBe("Human Check");
  });

  it("색 하나에 뜻 하나다(ADR 0010 5번)", () => {
    expect(pillColorsOf("question").dot).toBe(colors.answer);
    expect(pillColorsOf("permission").dot).toBe(colors.answer);
    expect(pillColorsOf("waiting-for-input").dot).toBe(colors.answer);
    expect(pillColorsOf("human-check").dot).toBe(colors.check);
    for (const status of ["failed", "disconnected", "runner-issue", "offline"] as const) {
      expect(pillColorsOf(status).dot).toBe(colors.problem);
    }
    for (const status of ["running", "online"] as const) {
      expect(pillColorsOf(status).dot).toBe(colors.progress);
    }
    expect(pillColorsOf("succeeded").dot).toBe(colors.merged);
    expect(pillColorsOf("unknown")).toEqual({
      dot: colors.textDisabled,
      surface: colors.bgControl,
    });
    expect(pillColorsOf("resolved")).toEqual({
      dot: colors.textTertiary,
      surface: colors.bgControl,
    });
    for (const status of ["queued", "paused", "canceled"] as const) {
      expect(pillColorsOf(status).dot).toBe(colors.idle);
    }
  });

  it("노랑을 상태 색으로 쓰지 않는다", () => {
    const statuses = [
      "question",
      "permission",
      "waiting-for-input",
      "human-check",
      "failed",
      "disconnected",
      "runner-issue",
      "offline",
      "running",
      "online",
      "succeeded",
      "queued",
      "paused",
      "canceled",
    ] as const;
    for (const status of statuses) expect(pillColorsOf(status).dot).not.toBe(colors.accent);
  });
});

describe("SwitchRow", () => {
  it("줄 전체가 스위치라 줄을 누르면 값이 바뀐다", () => {
    const onChange = vi.fn<(next: boolean) => void>();
    const host = mount(<SwitchRow label="처리할 일만" value={false} onChange={onChange} />);
    const row = host.querySelector('[role="switch"]');
    expect(row?.getAttribute("aria-label")).toBe("처리할 일만");
    expect(row?.getAttribute("aria-checked")).toBe("false");
    press(row);
    expect(onChange).toHaveBeenCalledExactlyOnceWith(true);
  });

  it("스위치 그림을 눌러도 한 번만 바뀌고, 화면 읽기에는 줄 하나만 남는다", () => {
    const onChange = vi.fn<(next: boolean) => void>();
    const host = mount(<SwitchRow label="처리할 일만" value onChange={onChange} />);
    press(host.querySelector('input[type="checkbox"]'));
    expect(onChange).toHaveBeenCalledExactlyOnceWith(false);
    expect(host.querySelectorAll('[aria-label="처리할 일만"]')).toHaveLength(1);
  });

  it("꺼져 있으면 줄을 눌러도 바뀌지 않는다", () => {
    const onChange = vi.fn<(next: boolean) => void>();
    const host = mount(
      <SwitchRow label="처리할 일만" value={false} disabled onChange={onChange} />,
    );
    press(host.querySelector('[role="switch"]'));
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe("Card", () => {
  it("멈춘 기다림은 문제 테두리로 그린다", () => {
    const host = mount(<Card emphasis="problem">내용</Card>);
    expect(host.querySelector('[data-testid="card-problem"]')).not.toBeNull();
  });
});

describe("Chip", () => {
  it("병합·진행 칩은 상태 알약과 같은 색을 쓰고 기본은 무채색이다", () => {
    const host = mount(
      <>
        <Chip label="Merged" tone="merged" />
        <Chip label="CI 통과" tone="progress" />
        <Chip label="Open" />
      </>,
    );
    expect(host.querySelector('[data-testid="chip-merged"]')?.textContent).toBe("Merged");
    expect(host.querySelector('[data-testid="chip-progress"]')?.textContent).toBe("CI 통과");
    expect(host.querySelector('[data-testid="chip-neutral"]')?.textContent).toBe("Open");
    expect(pillColorsOf("succeeded").dot).toBe(colors.merged);
    expect(pillColorsOf("running").dot).toBe(colors.progress);
  });
});

describe("SplitButton", () => {
  const split = (props: { disabled?: boolean; menu?: boolean }) => {
    const onPress = vi.fn<() => void>();
    const onMenuPress = vi.fn<() => void>();
    const host = mount(
      <SplitButton
        label="Squash 머지"
        groupLabel="머지"
        menuLabel="머지 방식 바꾸기"
        disabled={props.disabled ?? false}
        onPress={onPress}
        {...(props.menu === false ? {} : { onMenuPress })}
      />,
    );
    return { host, onPress, onMenuPress };
  };

  it("이름 붙은 묶음 안에 주 버튼과 방식 버튼을 두고 각각 부른다", () => {
    const { host, onPress, onMenuPress } = split({});
    expect(host.querySelector('[aria-label="머지"]')?.getAttribute("role")).toBe("group");
    press(host.querySelector('[aria-label="Squash 머지"]'));
    press(host.querySelector('[aria-label="머지 방식 바꾸기"]'));
    expect(onPress).toHaveBeenCalledOnce();
    expect(onMenuPress).toHaveBeenCalledOnce();
    expect(host.querySelector('[data-testid="split-divider"]')).not.toBeNull();
  });

  it("방식 버튼이 없으면 세로선도 없다", () => {
    const { host } = split({ menu: false });
    expect(host.querySelector('[aria-label="머지 방식 바꾸기"]')).toBeNull();
    expect(host.querySelector('[data-testid="split-divider"]')).toBeNull();
  });

  it("꺼지면 두 버튼 모두 누르지 못한다", () => {
    const { host, onPress, onMenuPress } = split({ disabled: true });
    for (const label of ["Squash 머지", "머지 방식 바꾸기"]) {
      const button = host.querySelector(`[aria-label="${label}"]`);
      expect(button?.getAttribute("aria-disabled")).toBe("true");
      press(button);
    }
    expect(onPress).not.toHaveBeenCalled();
    expect(onMenuPress).not.toHaveBeenCalled();
  });
});

describe("Sheet", () => {
  it("열려 있을 때만 내용을 보이고 바깥을 누르면 닫는다", () => {
    const onClose = vi.fn<() => void>();
    mount(
      <Sheet visible title="Workspace" closeLabel="닫기" onClose={onClose}>
        시트 내용
      </Sheet>,
    );
    expect(document.body.textContent).toContain("시트 내용");
    press(document.body.querySelector('[aria-label="닫기"]'));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("fixed 시트는 내용과 상관없이 화면의 85% 높이이고 본문이 남은 높이를 채운다", () => {
    mount(
      <Sheet visible fixed composed title="런" closeLabel="닫기" onClose={() => {}}>
        <SheetBody>
          <SheetEmpty title="아직 PR이 없어요" detail="에이전트가 PR을 만들면 여기에 보여요" />
        </SheetBody>
      </Sheet>,
    );
    const sheet = document.body.querySelector('[data-testid="sheet"]');
    const body = document.body.querySelector('[data-testid="sheet-body"]');
    const empty = document.body.querySelector('[data-testid="sheet-empty"]');
    if (!(sheet instanceof HTMLElement) || !(body instanceof HTMLElement)) {
      throw new Error("sheet not found");
    }
    if (!(empty instanceof HTMLElement)) throw new Error("sheet-empty not found");
    expect(getComputedStyle(sheet).height).toBe("85%");
    expect(getComputedStyle(body).flexGrow).toBe("1");
    expect(getComputedStyle(empty).justifyContent).toBe("center");
    expect(empty.textContent).toBe("아직 PR이 없어요에이전트가 PR을 만들면 여기에 보여요");
  });

  it("fixed가 아니면 높이를 내용에 맞춘다", () => {
    mount(
      <Sheet visible title="Workspace" closeLabel="닫기" onClose={() => {}}>
        내용
      </Sheet>,
    );
    const sheet = document.body.querySelector('[data-testid="sheet"]');
    if (!(sheet instanceof HTMLElement)) throw new Error("sheet not found");
    expect(getComputedStyle(sheet).height).not.toBe("85%");
  });

  it("닫혀 있으면 내용을 그리지 않는다", () => {
    mount(
      <Sheet visible={false} title="Workspace" closeLabel="닫기" onClose={() => {}}>
        숨은 내용
      </Sheet>,
    );
    expect(document.body.textContent).not.toContain("숨은 내용");
  });

  it("숨겨 둔 화면 안에서는 열린 시트를 그리지 않고, 화면이 돌아오면 그린다", () => {
    const screen = (shown: boolean) => (
      <KeptScreen shown={shown}>
        <Sheet visible title="Workspace" closeLabel="닫기" onClose={() => {}}>
          시트 내용
        </Sheet>
      </KeptScreen>
    );
    const { host, rerender } = mountRerendering(screen(false));
    expect(document.body.textContent).not.toContain("시트 내용");
    expect(host.querySelector('[aria-hidden="true"]')).not.toBeNull();
    rerender(screen(true));
    expect(document.body.textContent).toContain("시트 내용");
  });
});

describe("Sheet (iOS 시스템 시트, GAN-64)", () => {
  onIos();

  it("시스템 시트를 열고 RN Modal 배경을 두지 않는다", () => {
    mount(
      <Sheet visible title="Workspace" closeLabel="닫기" onClose={() => {}}>
        시트 내용
      </Sheet>,
    );
    expect(systemSheet().presented).toBe(true);
    expect(document.body.textContent).toContain("시트 내용");
    expect(document.body.querySelector('[aria-label="닫기"]')).toBeNull();
  });

  it("fixed가 아니면 내용 높이로 열고 그래버를 보인다", () => {
    mount(
      <Sheet visible title="Workspace" closeLabel="닫기" onClose={() => {}}>
        내용
      </Sheet>,
    );
    const sheet = systemSheet();
    expect(sheet.fitToContents).toBe(true);
    expect(sheet.detents).toBeNull();
    expect(sheet.modifiers).toContain("presentationDragIndicator");
    expect(sheet.modifiers).not.toContain("interactiveDismissDisabled");
  });

  it("fixed 시트는 중간·큰 높이를 쓰고 중간에서 열며, 고른 높이를 지닌다", () => {
    mount(
      <Sheet visible fixed composed title="런" closeLabel="닫기" onClose={() => {}}>
        <SheetBody>내용</SheetBody>
      </Sheet>,
    );
    expect(systemSheet().fitToContents).toBe(false);
    expect(systemSheet().detents).toEqual(["medium", "large"]);
    expect(systemSheet().selection).toBe("medium");
    act(() => systemSheet().selectDetent("large"));
    expect(systemSheet().selection).toBe("large");
  });

  it("fill이면 큰 높이로 올리고, 풀리면 고른 높이로 돌아간다", () => {
    const sheet = (fill: boolean) => (
      <Sheet visible fixed composed fill={fill} title="런" closeLabel="닫기" onClose={() => {}}>
        <SheetBody>내용</SheetBody>
      </Sheet>
    );
    const { rerender } = mountRerendering(sheet(false));
    rerender(sheet(true));
    expect(systemSheet().selection).toBe("large");
    rerender(sheet(false));
    expect(systemSheet().selection).toBe("medium");
  });

  it("시스템 쪽 닫힘(그래버·밀기·바깥 탭·VoiceOver escape)이 onClose를 부른다", () => {
    const onClose = vi.fn<() => void>();
    mount(
      <Sheet visible title="Workspace" closeLabel="닫기" onClose={onClose}>
        내용
      </Sheet>,
    );
    act(() => systemSheet().startSystemClose());
    expect(systemSheet().presented).toBe(false);
    expect(onClose).not.toHaveBeenCalled();
    act(() => systemSheet().finishDismiss());
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("닫기를 거절해 visible이 남으면 시스템 시트를 다시 연다", () => {
    mount(
      <Sheet visible title="Workspace" closeLabel="닫기" onClose={() => {}}>
        내용
      </Sheet>,
    );
    act(() => systemSheet().startSystemClose());
    act(() => systemSheet().finishDismiss());
    expect(systemSheet().presented).toBe(true);
  });

  it("onClose가 없으면 밀어서 닫지 못하게 한다", () => {
    mount(
      <Sheet visible title="알림 받기">
        내용
      </Sheet>,
    );
    expect(systemSheet().modifiers).toContain("interactiveDismissDisabled");
  });

  it("KeptScreen으로 숨겼다 돌아와도 고른 높이를 지닌다", () => {
    const screen = (shown: boolean) => (
      <KeptScreen shown={shown}>
        <Sheet visible fixed composed title="런" closeLabel="닫기" onClose={() => {}}>
          <SheetBody>내용</SheetBody>
        </Sheet>
      </KeptScreen>
    );
    const { rerender } = mountRerendering(screen(true));
    act(() => systemSheet().selectDetent("large"));
    rerender(screen(false));
    act(() => systemSheet().finishDismiss());
    rerender(screen(true));
    expect(systemSheet().presented).toBe(true);
    expect(systemSheet().selection).toBe("large");
  });

  it("KeptScreen으로 숨기면 닫힌 상태로 보내고, 돌아오면 다시 연다", () => {
    const onClose = vi.fn<() => void>();
    const screen = (shown: boolean) => (
      <KeptScreen shown={shown}>
        <Sheet visible title="Workspace" closeLabel="닫기" onClose={onClose}>
          시트 내용
        </Sheet>
      </KeptScreen>
    );
    const { rerender } = mountRerendering(screen(true));
    expect(systemSheet().presented).toBe(true);
    rerender(screen(false));
    expect(systemSheet().presented).toBe(false);
    expect(onClose).not.toHaveBeenCalled();
    rerender(screen(true));
    expect(systemSheet().presented).toBe(true);
  });
});

describe("RestingMascot", () => {
  it("브랜드 원본의 그림과 같고 화면 읽기에서 숨는다", () => {
    const source = readFileSync(
      join(import.meta.dirname, "../../../../packages/ui/brand/mascot-resting.svg"),
      "utf8",
    );
    for (const path of Object.values(RESTING_MASCOT_PATHS)) expect(source).toContain(`d="${path}"`);
    const host = mount(<RestingMascot />);
    const mascot = host.querySelector('[data-testid="mascot-resting"]');
    expect(mascot?.getAttribute("aria-hidden")).toBe("true");
  });
});

describe("연결 화면 브랜드와 안내(GAN-13)", () => {
  const brandFile = (name: string) =>
    readFileSync(join(import.meta.dirname, `../../../../packages/ui/brand/${name}`), "utf8");

  it("윙크 마스코트는 브랜드 원본 그림과 같고 화면 읽기에서 숨는다", () => {
    const source = brandFile("mascot-default.svg");
    for (const path of [DEFAULT_MASCOT_ART.body, DEFAULT_MASCOT_ART.brim, DEFAULT_MASCOT_ART.wink])
      expect(source).toContain(`d="${path}"`);
    const { cx, cy, r } = DEFAULT_MASCOT_ART.eye;
    expect(source).toContain(`<circle cx="${cx}" cy="${cy}" r="${r}"`);
    const host = mount(<BrandMascot />);
    expect(host.querySelector('[data-testid="mascot-default"]')?.getAttribute("aria-hidden")).toBe(
      "true",
    );
  });

  it("워드마크는 브랜드 원본 그림과 같고 이름으로 읽힌다", () => {
    const source = brandFile("wordmark.svg");
    expect(source).toContain(`viewBox="0 0 ${WORDMARK.width} ${WORDMARK.height}"`);
    expect(source).toContain(`d="${WORDMARK.path}"`);
    const host = mount(<Wordmark label="Ganger" />);
    const mark = host.querySelector('[data-testid="wordmark"]');
    expect(mark?.getAttribute("aria-label")).toBe("Ganger");
    expect(mark?.getAttribute("role")).toBe("img");
  });

  it("단계 목록은 카드 하나 안의 번호 목록으로 읽힌다", () => {
    const host = mount(<StepList label="순서" steps={["하나", "둘"]} />);
    expect(host.querySelectorAll('[data-testid="card"]')).toHaveLength(1);
    const list = host.querySelector('[data-testid="step-list"]');
    expect(list?.getAttribute("role")).toBe("list");
    expect(list?.getAttribute("aria-label")).toBe("순서");
    const items = host.querySelectorAll('[role="listitem"]');
    expect([...items].map((item) => item.textContent)).toEqual(["1하나", "2둘"]);
    expect([...items].map((item) => item.getAttribute("aria-label"))).toEqual(["1. 하나", "2. 둘"]);
  });

  it("큰 주 버튼은 높이 52에 QR 틀 아이콘을 단다", () => {
    const host = mount(<Button label="QR 읽기" variant="primary" large icon="qr" />);
    const button = host.querySelector<HTMLElement>('[aria-label="QR 읽기"]');
    if (button === null) throw new Error("no button");
    expect(getComputedStyle(button).minHeight).toBe(`${size.primaryAction}px`);
    expect(button.querySelector("svg")).not.toBeNull();
  });

  it("밑줄 글자 버튼은 누르는 곳 44에 흐린 밑줄 글자이고 꺼질 수 있다", () => {
    const onPress = vi.fn<() => void>();
    const host = mount(
      <TextButton label="서버 없이 둘러보기" underline disabled onPress={onPress} />,
    );
    const button = host.querySelector<HTMLElement>('[aria-label="서버 없이 둘러보기"]');
    if (button === null) throw new Error("no button");
    expect(getComputedStyle(button).minHeight).toBe(`${size.touchTarget}px`);
    expect(button.getAttribute("aria-disabled")).toBe("true");
    const label = button.firstElementChild;
    if (label === null) throw new Error("no label");
    const decoration = getComputedStyle(label);
    expect(`${decoration.textDecorationLine} ${decoration.textDecoration}`).toContain("underline");
    expect(getComputedStyle(label).color).toBe(cssColor(colors.textTertiary));
    act(() => {
      button.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(onPress).not.toHaveBeenCalled();
  });
});

function cssColor(token: string): string {
  const probe = document.createElement("div");
  probe.style.backgroundColor = token;
  return probe.style.backgroundColor;
}

describe("LinkButton", () => {
  it("바깥 링크 아이콘과 글을 컨트롤 면 36 높이에 둔다", () => {
    const onPress = vi.fn<() => void>();
    const host = mount(<LinkButton label="Linear에서 열기" onPress={onPress} />);
    const link = host.querySelector('[role="link"]');
    if (!(link instanceof HTMLElement)) throw new Error("link not found");
    expect(link.getAttribute("aria-label")).toBe("Linear에서 열기");
    expect(getComputedStyle(link).minHeight).toBe(`${size.linkButton}px`);
    expect(getComputedStyle(link).backgroundColor).toBe(cssColor(colors.bgControl));
    expect(link.querySelector("svg")).not.toBeNull();
    press(link);
    expect(onPress).toHaveBeenCalledOnce();
  });
});

describe("눌러서 여는 Card", () => {
  it("카드 전체를 덮는 버튼이 접근 이름을 갖고, 안의 버튼은 따로 눌린다", () => {
    const onPress = vi.fn<() => void>();
    const onAction = vi.fn<() => void>();
    const host = mount(
      <Card accessibilityLabel="ACME-1 제목, Question" onPress={onPress}>
        <CardInfo>
          <StatusPill status="question" label="Question" />
        </CardInfo>
        <CardFooter>
          <Button label="답하기" onPress={onAction} />
        </CardFooter>
      </Card>,
    );
    const cardButton = host.querySelector('[aria-label="ACME-1 제목, Question"]');
    expect(cardButton?.getAttribute("role")).toBe("button");
    expect(cardButton?.contains(host.querySelector('[aria-label="답하기"]'))).toBe(false);
    press(host.querySelector('[aria-label="답하기"]'));
    expect(onAction).toHaveBeenCalledOnce();
    expect(onPress).not.toHaveBeenCalled();
    press(cardButton);
    expect(onPress).toHaveBeenCalledOnce();
  });

  it("글은 화면 읽기에서 숨기고 누르기를 뒤의 카드 버튼으로 넘긴다", () => {
    const host = mount(
      <Card accessibilityLabel="ACME-1" onPress={() => {}}>
        <CardInfo>
          <StatusPill status="question" label="Question" />
        </CardInfo>
      </Card>,
    );
    const info = host.querySelector('[data-testid="pill-question"]')?.parentElement;
    if (!(info instanceof HTMLElement)) throw new Error("info not found");
    expect(info.getAttribute("aria-hidden")).toBe("true");
    expect(getComputedStyle(info).pointerEvents).toBe("none");
  });

  it("onPress가 없으면 버튼을 두지 않는다", () => {
    const host = mount(<Card>내용</Card>);
    expect(host.querySelector('[role="button"]')).toBeNull();
  });
});

describe("RadioRow 안의 내용", () => {
  it("고른 선택지 안에 내용을 두고, contentOnly면 줄 없이 내용만 남겨 같은 입력칸을 유지한다", () => {
    const row = (contentOnly: boolean) => (
      <RadioRow label="다르게 답하기" selected onPress={() => {}} contentOnly={contentOnly}>
        <TextField label="답" value="" onChangeText={() => {}} />
      </RadioRow>
    );
    const { host, rerender } = mountRerendering(row(false));
    const field = host.querySelector('[aria-label="답"]');
    const box = host.querySelector('[data-testid="radio-open"]');
    expect(box?.querySelector('[role="radio"]')?.getAttribute("aria-label")).toBe("다르게 답하기");
    expect(box?.contains(field ?? null)).toBe(true);
    rerender(row(true));
    expect(host.querySelector('[role="radio"]')).toBeNull();
    expect(host.querySelector('[aria-label="답"]')).toBe(field);
  });
});

describe("PressableRow", () => {
  it("접근 이름을 가진 버튼 줄이고 누르면 카드와 같은 고른 면을 쓴다", () => {
    const onPress = vi.fn<() => void>();
    const host = mount(
      <PressableRow accessibilityLabel="ACME-1 제목, Succeeded" onPress={onPress}>
        <StatusPill status="succeeded" label="Succeeded" />
      </PressableRow>,
    );
    const row = host.querySelector('[data-testid="pressable-row"]');
    expect(row?.getAttribute("role")).toBe("button");
    expect(row?.getAttribute("aria-label")).toBe("ACME-1 제목, Succeeded");
    press(row);
    expect(onPress).toHaveBeenCalledOnce();
  });
});

describe("LinkCard", () => {
  it("브랜드 마크, 굵은 이름, 설명, 오른쪽 열기 글을 가진 링크 한 덩어리다", () => {
    const onPress = vi.fn<() => void>();
    const host = mount(
      <LinkCard
        mark="linear"
        title="ACME-1"
        caption="Linear · Payments"
        actionLabel="열기 ↗"
        accessibilityLabel="Linear에서 ACME-1 열기"
        onPress={onPress}
      />,
    );
    const card = host.querySelector('[role="link"]');
    expect(card?.getAttribute("aria-label")).toBe("Linear에서 ACME-1 열기");
    expect(card?.querySelector('[data-testid="brand-mark-linear"]')).not.toBeNull();
    expect(card?.textContent).toBe("ACME-1Linear · Payments열기 ↗");
    press(card);
    expect(onPress).toHaveBeenCalledOnce();
  });

  it("꺼지면 누르지 못한다", () => {
    const onPress = vi.fn<() => void>();
    const host = mount(
      <LinkCard
        mark="linear"
        title="ACME-1"
        caption="Linear"
        actionLabel="열기 ↗"
        accessibilityLabel="Linear에서 ACME-1 열기"
        disabled
        onPress={onPress}
      />,
    );
    const card = host.querySelector('[role="link"]');
    expect(card?.getAttribute("aria-disabled")).toBe("true");
    press(card);
    expect(onPress).not.toHaveBeenCalled();
  });
});

describe("CheckList", () => {
  it("줄마다 표시·이름·값을 한 이름으로 읽히고, ✓ 초록·✕ 빨강·• 회색이다", () => {
    const host = mount(
      <CheckList
        items={[
          { key: "ci", label: "CI", value: "통과했어요", mark: "ok" },
          { key: "conflict", label: "충돌", value: "있어요", mark: "bad" },
          { key: "merge", label: "머지", value: "아직 못 해요", mark: "none" },
        ]}
      />,
    );
    const rows = [...host.querySelectorAll('[data-testid^="check-"][aria-label]')];
    expect(rows.map((row) => row.getAttribute("aria-label"))).toEqual([
      "CI, 통과했어요",
      "충돌, 있어요",
      "머지, 아직 못 해요",
    ]);
    const mark = (name: string) => {
      const node = host.querySelector(`[data-testid="check-mark-${name}"]`);
      if (!(node instanceof HTMLElement)) throw new Error(`no mark: ${name}`);
      return [
        drawnIcons(node),
        node.querySelector("svg")?.getAttribute("stroke"),
        getComputedStyle(node).backgroundColor,
      ];
    };
    expect(mark("ok")).toEqual([["check"], colors.progress, cssColor(colors.progressSoft)]);
    expect(mark("bad")).toEqual([["x"], colors.problem, cssColor(colors.problemSoft)]);
    expect(mark("none")).toEqual([["dot"], colors.textTertiary, cssColor(colors.bgSelected)]);
    expect(mount(<CheckList items={[]} />).querySelector('[data-testid="check-list"]')).toBeNull();
  });
});

describe("SegmentedControl", () => {
  it("글자 탭 묶음이고 고른 탭을 알리며, 점은 이름과 함께 읽힌다", () => {
    const onChange = vi.fn<(value: string) => void>();
    mount(
      <SegmentedControl
        label="런 패널 보기"
        options={[
          { value: "run", label: "런" },
          {
            value: "question",
            label: "질문",
            dot: { tone: "check", label: "Human Check를 기다려요" },
          },
          { value: "pr", label: "PR" },
        ]}
        value="run"
        onChange={onChange}
      />,
    );
    const tabs = [...document.body.querySelectorAll('[role="tab"]')];
    expect(tabs.map((tab) => tab.getAttribute("aria-label"))).toEqual([
      "런",
      "질문, Human Check를 기다려요",
      "PR",
    ]);
    expect(tabs[0]?.getAttribute("aria-selected")).toBe("true");
    expect(document.body.querySelector('[data-testid="segment-dot-check"]')).not.toBeNull();
    press(tabs[2] ?? null);
    expect(onChange).toHaveBeenCalledWith("pr");
  });
  it("바깥과 고른 칸 모두 캡슐 모서리다(GAN-64)", () => {
    mount(
      <SegmentedControl
        label="런 패널 보기"
        options={[
          { value: "run", label: "런" },
          { value: "pr", label: "PR" },
        ]}
        value="run"
        onChange={() => {}}
      />,
    );
    const segment = document.body.querySelector('[data-testid="segmented"]');
    const selected = document.body.querySelector('[role="tab"][aria-selected="true"]');
    if (!(segment instanceof HTMLElement) || !(selected instanceof HTMLElement)) {
      throw new Error("segment not found");
    }
    for (const element of [segment, selected]) {
      expect(getComputedStyle(element).borderTopLeftRadius).toBe(`${radius.full}px`);
      expect(getComputedStyle(element).borderBottomRightRadius).toBe(`${radius.full}px`);
    }
  });
});

describe("답 카드와 접힌 띠", () => {
  it("확인 버튼은 청록 면에 어두운 글자다", () => {
    expect(buttonColorsOf("confirm")).toEqual({ surface: colors.check, tone: "onAccent" });
  });
});

describe("질문 탭 부품(GAN-38)", () => {
  it("답 줄은 높이 60 이상, 이름·추천·좋은 점 · 치르는 값을 보이고 누르면 바로 부른다", () => {
    const onPress = vi.fn<() => void>();
    const host = mount(
      <AnswerRow
        label="기록만 남기기"
        badge="추천"
        plus="중복이 없어요"
        minus="로그가 커져요"
        accessibilityLabel="기록만 남기기, 추천"
        onPress={onPress}
      />,
    );
    const row = host.querySelector('[data-testid="answer-row"]');
    if (!(row instanceof HTMLElement)) throw new Error("row not found");
    expect(getComputedStyle(row).minHeight).toBe(`${size.answerRow}px`);
    expect(row.textContent).toBe("기록만 남기기추천중복이 없어요 · 로그가 커져요");
    press(row);
    expect(onPress).toHaveBeenCalledOnce();
  });

  it("지난 질문 줄은 접혀 있으면 마지막 답을, 펼치면 접기를 보인다", () => {
    const row = (expanded: boolean) => (
      <HistoryRow
        kind="human-check"
        label="지난 질문 6"
        last="확인했어요"
        foldLabel="접기"
        expanded={expanded}
        accessibilityLabel="지난 질문 6개, 마지막 답 확인했어요"
        onPress={() => {}}
      />
    );
    const { host, rerender } = mountRerendering(row(false));
    const button = () => host.querySelector('[data-testid="history-row"]');
    expect(button()?.textContent).toBe("지난 질문 6확인했어요");
    expect(button()?.getAttribute("aria-expanded")).toBe("false");
    expect(host.querySelector('[data-testid="kind-icon-human-check"]')).not.toBeNull();
    rerender(row(true));
    expect(button()?.textContent).toBe("지난 질문 6접기");
  });

  it("지난 답 말풍선은 거절·고쳐 주세요가 빨강, 확인했어요가 청록 면이다", () => {
    const host = mount(
      <>
        <HistoryEntry
          kind="permission"
          title="rm -rf"
          code
          answer="거절함"
          tone="problem"
          meta="Permission · 4분 전"
        />
        <HistoryEntry
          kind="human-check"
          title="확인"
          answer="확인했어요"
          tone="check"
          meta="Human Check · 9분 전"
        />
      </>,
    );
    const problem = host.querySelector('[data-testid="answer-bubble-problem"]');
    const check = host.querySelector('[data-testid="answer-bubble-check"]');
    if (!(problem instanceof HTMLElement) || !(check instanceof HTMLElement)) {
      throw new Error("bubble not found");
    }
    expect(getComputedStyle(problem).backgroundColor).toBe(cssColor(colors.problemSoft));
    expect(getComputedStyle(check).backgroundColor).toBe(cssColor(colors.checkSoft));
  });

  it("보낸 답 카드는 전하는 중에만 바쁘다고 알린다", () => {
    const card = (state: "sending" | "delivered" | "unconfirmed") => (
      <SentStatus title="보낸 답" answer="왼쪽" state={state} stateLabel={state} />
    );
    const { host, rerender } = mountRerendering(card("sending"));
    const status = () => host.querySelector('[data-testid="sent-status"]');
    expect(status()?.getAttribute("aria-busy")).toBe("true");
    rerender(card("unconfirmed"));
    expect(status()?.getAttribute("aria-busy")).toBe("false");
    expect(status()?.textContent).toBe("보낸 답왼쪽unconfirmed");
  });
});

describe("Sheet 머리와 키보드", () => {
  it("iOS에서는 키보드가 오르기 시작할 때(keyboardWillShow) 바로 맞춘다", () => {
    const os = Platform.OS;
    Reflect.set(Platform, "OS", "ios");
    try {
      const keyboard = fakeKeyboard();
      mount(
        <Sheet visible title="질문에 답하기" closeLabel="닫기" onClose={() => {}}>
          내용
        </Sheet>,
      );
      const sheet = document.body.querySelector('[data-testid="sheet"]');
      if (!(sheet instanceof HTMLElement)) throw new Error("sheet not found");
      act(() => keyboard.emit("keyboardDidShow"));
      expect(getComputedStyle(sheet).paddingBottom).toBe("16px");
      act(() => keyboard.emit("keyboardWillShow"));
      expect(getComputedStyle(sheet).paddingBottom).toBe("8px");
      act(() => keyboard.emit("keyboardWillHide"));
      expect(getComputedStyle(sheet).paddingBottom).toBe("16px");
    } finally {
      Reflect.set(Platform, "OS", os);
    }
  });

  it("닫기 버튼 없이 eyebrow를 제목 위에, header를 제목 아래에 두고 바깥을 누르면 닫는다", () => {
    const onClose = vi.fn<() => void>();
    mount(
      <Sheet
        visible
        title="결제 재시도"
        eyebrow="ACME-1"
        header="런 질문 PR"
        closeLabel="닫기"
        onClose={onClose}
      >
        내용
      </Sheet>,
    );
    const sheet = document.body.querySelector('[data-testid="sheet"]');
    expect(sheet?.querySelector('[aria-label="닫기"]')).toBeNull();
    expect(sheet?.textContent).not.toContain("✕");
    const closers = document.body.querySelectorAll('[aria-label="닫기"]');
    expect(closers).toHaveLength(1);
    press(closers[0] ?? null);
    expect(onClose).toHaveBeenCalledOnce();
    const text = sheet?.textContent ?? "";
    expect(text.indexOf("ACME-1")).toBeLessThan(text.indexOf("결제 재시도"));
    expect(text.indexOf("결제 재시도")).toBeLessThan(text.indexOf("런 질문 PR"));
  });

  it("닫기를 주지 않으면 뒤 배경을 버튼으로 두지 않아 시트 안의 행동만 남긴다", () => {
    mount(
      <Sheet visible title="알림">
        내용
      </Sheet>,
    );
    expect(document.body.querySelector('[data-testid="sheet"]')).not.toBeNull();
    expect(document.body.querySelectorAll('[role="button"]')).toHaveLength(0);
  });

  it("키보드가 오르면 아래 여백을 줄여 보내기 줄을 키보드 바로 위에 둔다", () => {
    const keyboard = fakeKeyboard();
    mount(
      <Sheet visible title="질문에 답하기" closeLabel="닫기" onClose={() => {}}>
        내용
      </Sheet>,
    );
    const sheet = document.body.querySelector('[data-testid="sheet"]');
    if (!(sheet instanceof HTMLElement)) throw new Error("sheet not found");
    expect(getComputedStyle(sheet).paddingBottom).toBe("16px");
    act(() => keyboard.show());
    expect(getComputedStyle(sheet).paddingBottom).toBe("8px");
    act(() => keyboard.hide());
    expect(getComputedStyle(sheet).paddingBottom).toBe("16px");
  });
});

function element(root: ParentNode, selector: string): HTMLElement {
  const found = root.querySelector(selector);
  if (!(found instanceof HTMLElement)) throw new Error(`${selector} not found`);
  return found;
}

function reduceMotion(enabled: boolean) {
  const listeners: Array<(next: boolean) => void> = [];
  vi.spyOn(AccessibilityInfo, "isReduceMotionEnabled").mockResolvedValue(enabled);
  vi.spyOn(AccessibilityInfo, "addEventListener").mockImplementation((_, listener) => {
    listeners.push(listener);
    return { remove: () => undefined };
  });
  return {
    change: (next: boolean) => {
      for (const listener of listeners) listener(next);
    },
  };
}

async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

describe("Sheet 접근성과 움직임(GAN-39)", () => {
  it("VoiceOver의 escape 동작(두 손가락 Z)으로 onClose를 부른다", () => {
    const onClose = vi.fn<() => void>();
    mount(
      <Sheet visible title="Workspace" closeLabel="닫기" onClose={onClose}>
        내용
      </Sheet>,
    );
    const sheet = element(document.body, '[data-testid="sheet"]');
    expect(nativePropOf(sheet, "onAccessibilityEscape")).toBe(onClose);
    expect(sheet.textContent).not.toContain("닫기");
  });

  it("닫기를 주지 않은 시트는 escape 동작으로 닫히지 않는다", () => {
    mount(
      <Sheet visible title="알림">
        내용
      </Sheet>,
    );
    const sheet = element(document.body, '[data-testid="sheet"]');
    expect(nativePropOf(sheet, "onAccessibilityEscape")).toBeUndefined();
  });

  it("움직임 줄이기면 fade로 열고, 설정이 바뀌면 따라간다", async () => {
    const motion = reduceMotion(true);
    mount(
      <Sheet visible title="Workspace" closeLabel="닫기" onClose={() => {}}>
        내용
      </Sheet>,
    );
    await settle();
    const sheet = element(document.body, '[data-testid="sheet"]');
    expect(nativePropOf(sheet, "animationType")).toBe("fade");
    act(() => motion.change(false));
    expect(nativePropOf(sheet, "animationType")).toBe("slide");
  });

  it("움직임 줄이기를 한 번 읽은 뒤 여는 시트는 첫 화면부터 fade다", async () => {
    reduceMotion(true);
    mount(
      <Sheet visible title="첫 시트" closeLabel="닫기" onClose={() => {}}>
        내용
      </Sheet>,
    );
    await settle();
    mount(
      <Sheet visible title="둘째 시트" closeLabel="닫기" onClose={() => {}}>
        내용
      </Sheet>,
    );
    const sheets = document.body.querySelectorAll('[data-testid="sheet"]');
    const second = sheets[sheets.length - 1];
    if (second === undefined) throw new Error("sheet not found");
    expect(nativePropOf(second, "animationType")).toBe("fade");
  });

  it("움직임 줄이기가 꺼져 있으면 아래에서 밀어 올린다", async () => {
    reduceMotion(false);
    mount(
      <Sheet visible title="Workspace" closeLabel="닫기" onClose={() => {}}>
        내용
      </Sheet>,
    );
    await settle();
    const sheet = element(document.body, '[data-testid="sheet"]');
    expect(nativePropOf(sheet, "animationType")).toBe("slide");
  });
});

function swipeGesture(): {
  release: (gesture: Partial<PanResponderGestureState>) => void;
} {
  let callbacks: PanResponderCallbacks = {};
  const create = PanResponder.create.bind(PanResponder);
  vi.spyOn(PanResponder, "create").mockImplementation((config) => {
    callbacks = config;
    return create(config);
  });
  return {
    release: (gesture) => {
      const state: PanResponderGestureState = {
        stateID: 0,
        moveX: 0,
        moveY: 0,
        x0: 0,
        y0: 0,
        dx: 0,
        dy: 0,
        vx: 0,
        vy: 0,
        numberActiveTouches: 0,
        ...gesture,
      };
      const onRelease = callbacks.onPanResponderRelease;
      if (onRelease === undefined) throw new Error("no release handler");
      act(() => {
        Reflect.apply(onRelease, undefined, [{}, state]);
      });
    },
  };
}

function animations() {
  const timing = vi.spyOn(Animated, "timing").mockImplementation(() => ({
    start: (done) => done?.({ finished: true }),
    stop: () => {},
    reset: () => {},
  }));
  const spring = vi.spyOn(Animated, "spring").mockImplementation(() => ({
    start: () => {},
    stop: () => {},
    reset: () => {},
  }));
  return { timing, spring };
}

describe("Sheet 밀어서 닫기(GAN-39)", () => {
  it("멀리 밀면 되튀지 않고 끝까지 내린 뒤 닫는다", async () => {
    reduceMotion(false);
    const gesture = swipeGesture();
    const motion = animations();
    vi.spyOn(Dimensions, "get").mockReturnValue({
      width: 390,
      height: 844,
      scale: 3,
      fontScale: 1,
    });
    const onClose = vi.fn<() => void>();
    const { rerender } = mountRerendering(
      <Sheet visible title="Workspace" closeLabel="닫기" onClose={onClose}>
        내용
      </Sheet>,
    );
    await settle();
    onClose.mockImplementation(() =>
      rerender(
        <Sheet visible={false} title="Workspace" closeLabel="닫기" onClose={onClose}>
          내용
        </Sheet>,
      ),
    );
    gesture.release({ dy: 400, vy: 1 });
    expect(motion.timing).toHaveBeenCalledOnce();
    expect(motion.timing.mock.calls[0]?.[1].toValue).toBe(844);
    expect(onClose).toHaveBeenCalledOnce();
    expect(motion.spring).not.toHaveBeenCalled();
  });

  it("닫기를 거절하면(보내는 중) 시트를 제자리로 되돌린다", async () => {
    reduceMotion(false);
    const gesture = swipeGesture();
    const motion = animations();
    const onClose = vi.fn<() => void>();
    mount(
      <Sheet visible title="Workspace" closeLabel="닫기" onClose={onClose}>
        내용
      </Sheet>,
    );
    await settle();
    gesture.release({ dy: 400, vy: 1 });
    expect(onClose).toHaveBeenCalledOnce();
    expect(motion.spring).toHaveBeenCalledOnce();
    expect(motion.spring.mock.calls[0]?.[1].toValue).toBe(0);
  });

  it("조금만 밀면 닫지 않고 되돌린다", async () => {
    reduceMotion(false);
    const gesture = swipeGesture();
    const motion = animations();
    const onClose = vi.fn<() => void>();
    mount(
      <Sheet visible title="Workspace" closeLabel="닫기" onClose={onClose}>
        내용
      </Sheet>,
    );
    await settle();
    gesture.release({ dy: 20, vy: 0.1 });
    expect(onClose).not.toHaveBeenCalled();
    expect(motion.timing).not.toHaveBeenCalled();
    expect(motion.spring).toHaveBeenCalledOnce();
  });

  it("움직임 줄이기면 끌어내리는 움직임 없이 바로 닫는다", async () => {
    reduceMotion(true);
    const gesture = swipeGesture();
    const motion = animations();
    const onClose = vi.fn<() => void>();
    mount(
      <Sheet visible title="Workspace" closeLabel="닫기" onClose={onClose}>
        내용
      </Sheet>,
    );
    await settle();
    gesture.release({ dy: 400, vy: 1 });
    expect(motion.timing).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledOnce();
  });
});

describe("TagList 누르는 곳(GAN-39)", () => {
  it("눌리는 칩이 있으면 줄 사이를 벌려 위아래 누르는 곳 44가 옆 줄 칩과 겹치지 않는다", () => {
    const host = mount(
      <TagList
        label="근거"
        items={[
          { text: "https://example.com/a", onPress: () => {} },
          { text: "docs/a.md", onPress: null },
        ]}
      />,
    );
    const list = element(host, '[data-testid="tag-list"]');
    const slop = nativePropOf(element(host, '[role="link"]'), "hitSlop");
    if (typeof slop !== "object" || slop === null) throw new Error("no hitSlop");
    const top: unknown = Reflect.get(slop, "top");
    const bottom: unknown = Reflect.get(slop, "bottom");
    if (typeof top !== "number" || typeof bottom !== "number") throw new Error("bad hitSlop");
    expect(parseFloat(getComputedStyle(list).rowGap)).toBeGreaterThanOrEqual(top + bottom);
  });
});

describe("TextField(GAN-39)", () => {
  it("returnKeyType·keyboardType·autoFocus·spellCheck·onSubmitEditing을 입력에 넘긴다", () => {
    const onSubmitEditing = vi.fn<() => void>();
    const host = mount(
      <TextField
        label="연결 코드"
        value=""
        onChangeText={() => {}}
        returnKeyType="go"
        keyboardType="number-pad"
        autoFocus
        spellCheck={false}
        onSubmitEditing={onSubmitEditing}
      />,
    );
    const input = element(host, "input");
    expect(input.getAttribute("enterkeyhint")).toBe("go");
    expect(input.getAttribute("inputmode")).toBe("numeric");
    expect(input.getAttribute("spellcheck")).toBe("false");
    expect(document.activeElement).toBe(input);
    act(() => {
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    });
    expect(onSubmitEditing).toHaveBeenCalledOnce();
  });

  it("보이는 이름은 화면 읽기에서 숨겨 입력의 접근 이름만 읽힌다", () => {
    const host = mount(<TextField label="연결 코드" value="" onChangeText={() => {}} />);
    const visible = element(host, '[data-testid="text-field-label"]');
    expect(visible.textContent).toBe("연결 코드");
    expect(visible.getAttribute("aria-hidden")).toBe("true");
    expect(element(host, "input").getAttribute("aria-label")).toBe("연결 코드");
  });

  it("안내 글자는 흐린(tertiary) 글자색이다", () => {
    const host = mount(
      <TextField label="연결 코드" value="" placeholder="ganger://" onChangeText={() => {}} />,
    );
    expect(nativePropOf(element(host, "input"), "placeholderTextColor")).toBe(colors.textTertiary);
  });
});

describe("TabBar 굵기와 아래 안전 영역(GAN-39)", () => {
  const options = [
    {
      value: "queued",
      label: "Queued",
      icon: "queued",
      todoCount: 0,
      todoLabel: "처리할 일 0개",
      accessibilityLabel: "Queued",
    },
    {
      value: "running",
      label: "Running",
      icon: "running",
      todoCount: 0,
      todoLabel: "처리할 일 0개",
      accessibilityLabel: "Running",
    },
  ] as const;

  const labelOf = (host: HTMLElement, name: string) => {
    const found = [...host.querySelectorAll('[role="tab"] *')].find(
      (node) => node.textContent === name && node.children.length === 0,
    );
    if (!(found instanceof HTMLElement)) throw new Error(`${name} not found`);
    return found;
  };

  it("고른 탭과 안 고른 탭은 굵기가 같고 색만 다르다", () => {
    const host = mount(
      <TabBar label="런 상태" options={options} value="queued" onChange={() => {}} />,
    );
    const chosen = getComputedStyle(labelOf(host, "Queued"));
    const other = getComputedStyle(labelOf(host, "Running"));
    expect(chosen.fontFamily).toBe(other.fontFamily);
    expect(chosen.fontWeight).toBe(other.fontWeight);
    expect(chosen.color).not.toBe(other.color);
  });

  it("solid일 때 막대는 bgCard 단색 면과 hairline 테두리다", () => {
    const host = mount(
      <TabBar label="런 상태" options={options} value="queued" onChange={() => {}} />,
    );
    const bar = getComputedStyle(element(host, '[data-testid="tab-bar"]'));
    expect(bar.backgroundColor).toBe(cssColor(colors.bgCard));
    expect(bar.borderTopColor).toBe(cssColor(colors.borderDefault));
    expect(parseFloat(bar.borderTopWidth)).toBeGreaterThan(0);
  });
});

describe("떠 있는 TabBar(GAN-62)", () => {
  const options = [
    {
      value: "queued",
      label: "Queued",
      icon: "queued",
      todoCount: 0,
      todoLabel: "처리할 일 0개",
      accessibilityLabel: "Queued",
    },
    {
      value: "running",
      label: "Running",
      icon: "running",
      todoCount: 2,
      todoLabel: "처리할 일 2개",
      accessibilityLabel: "Running, 처리할 일 2개",
    },
  ] as const;

  const renderBar = () =>
    mount(
      <SafeAreaInsetsContext.Provider value={{ top: 47, left: 0, right: 0, bottom: 34 }}>
        <TabBar label="런 상태" options={options} value="running" onChange={() => {}} />
      </SafeAreaInsetsContext.Provider>,
    );

  it("아래 안전 영역과 상관없이 좌우와 화면 아래에서 같은 토큰만큼 떨어지고 캡슐 모서리다(GAN-168)", () => {
    const bar = getComputedStyle(element(renderBar(), '[data-testid="tab-bar"]'));
    expect(bar.position).toBe("absolute");
    for (const gap of [bar.bottom, bar.left, bar.right]) expect(gap).toBe(`${screen.margin}px`);
    expect(bar.height).toBe(`${floatingBar.height}px`);
    expect(floatingBar.radius * 2).toBe(floatingBar.height);
    expect(bar.borderTopLeftRadius).toBe(`${floatingBar.radius}px`);
    expect(bar.borderBottomRightRadius).toBe(`${floatingBar.radius}px`);
    expect(bar.paddingBottom).toBe(`${floatingBar.inset}px`);
  });

  it("고른 칸만 안쪽 밝은 캡슐이고 노란 글자와 배지를 유지한다", () => {
    const host = renderBar();
    const tabs = [...host.querySelectorAll('[role="tab"]')];
    const [queued, running] = tabs;
    if (!(queued instanceof HTMLElement) || !(running instanceof HTMLElement)) {
      throw new Error("tabs not found");
    }
    expect(element(host, '[data-testid="tab-lens"]')).toBe(running);
    const lens = getComputedStyle(running);
    expect(lens.backgroundColor).toBe(cssColor(glass.solidLens));
    expect(lens.borderTopLeftRadius).toBe(`${radius.full}px`);
    expect(getComputedStyle(queued).backgroundColor).not.toBe(cssColor(glass.solidLens));
    const runningLabel = [...running.querySelectorAll("*")].find(
      (node) => node.textContent === "Running" && node.children.length === 0,
    );
    if (!(runningLabel instanceof HTMLElement)) throw new Error("label not found");
    expect(getComputedStyle(runningLabel).color).toBe(cssColor(toneColorOf("accent")));
    expect(running.querySelector('[data-testid="todo-badge"]')?.textContent).toBe("2");
  });

  it("tablist와 tab 역할, 이름을 유지한다", () => {
    const host = renderBar();
    const list = element(host, '[data-testid="tab-bar"]');
    expect(list.getAttribute("role")).toBe("tablist");
    expect(list.getAttribute("aria-label")).toBe("런 상태");
    const tabs = [...list.querySelectorAll('[role="tab"]')];
    expect(tabs.map((tab) => tab.getAttribute("aria-label"))).toEqual([
      "Queued",
      "Running, 처리할 일 2개",
    ]);
    expect(tabs.map((tab) => tab.getAttribute("aria-selected"))).toEqual(["false", "true"]);
  });
});

describe("Glass(GAN-62)", () => {
  it("solid일 때 Glass는 단색 면과 hairline 테두리를 그린다", () => {
    const host = mount(
      <Glass testID="glass" style={{ borderRadius: radius.full }}>
        <Text>안</Text>
      </Glass>,
    );
    const face = getComputedStyle(element(host, '[data-testid="glass"]'));
    expect(face.backgroundColor).toBe(cssColor(glass.solidFace));
    expect(face.borderTopColor).toBe(cssColor(glass.solidBorder));
    expect(parseFloat(face.borderTopWidth)).toBeGreaterThan(0);
    expect(face.borderTopLeftRadius).toBe(`${radius.full}px`);
    expect(face.opacity === "" || face.opacity === "1").toBe(true);
  });
});

describe("글래스 뒤로 버튼과 Workspace 줄(GAN-63, GAN-168)", () => {
  it("BackButton은 44×44 원형이고 solid일 때 단색 면이며 누르면 onPress를 부른다", () => {
    const onPress = vi.fn<() => void>();
    const host = mount(<BackButton label="뒤로" onPress={onPress} />);
    const face = getComputedStyle(element(host, '[data-testid="back-button"]'));
    expect(face.width).toBe(`${size.touchTarget}px`);
    expect(face.height).toBe(`${size.touchTarget}px`);
    expect(face.borderTopLeftRadius).toBe(`${radius.full}px`);
    expect(face.backgroundColor).toBe(cssColor(glass.solidFace));
    expect(face.borderTopColor).toBe(cssColor(glass.solidBorder));
    press(element(host, '[role="button"][aria-label="뒤로"]'));
    expect(onPress).toHaveBeenCalledOnce();
  });

  it("PickerButton은 면 없는 한 줄이고 누르는 곳은 44, 긴 이름은 한 줄에서 말줄임한다", () => {
    const onPress = vi.fn<() => void>();
    const name = "acme-gateway-platform-experiments-with-a-very-long-name";
    const host = mount(
      <PickerButton label={name} accessibilityLabel={`Workspace ${name}`} onPress={onPress} />,
    );
    const button = element(host, `[role="button"][aria-label="Workspace ${name}"]`);
    expect(getComputedStyle(button).minHeight).toBe(`${size.touchTarget}px`);
    expect(getComputedStyle(button).backgroundColor).not.toBe(cssColor(glass.solidFace));
    const label = [...button.querySelectorAll("*")].find(
      (node) => node.textContent === name && node.children.length === 0,
    );
    if (label === undefined) throw new Error("label not found");
    expect(getComputedStyle(label).whiteSpace).toBe("nowrap");
    expect(getComputedStyle(label).textOverflow).toBe("ellipsis");
    press(button);
    expect(onPress).toHaveBeenCalledOnce();
  });
});

describe("읽히는 묶음과 누르는 곳(GAN-39)", () => {
  it("BlockerChip은 키와 상태 이름을 한 요소로 읽는다", () => {
    const host = mount(<BlockerChip state="active" ticketKey="ACME-3" stateName="In Progress" />);
    const chip = element(host, '[data-testid="blocker-chip-active"]');
    expect(chip.getAttribute("aria-label")).toBe("ACME-3 In Progress");
    expect(nativePropOf(chip, "accessible")).toBe(true);
    expect(chip.textContent).not.toContain("In Progress");
  });

  it("TodoBadge는 수 대신 이름으로 읽힌다", () => {
    const host = mount(<TodoBadge count={2} label="처리할 일 2개" />);
    const badge = element(host, '[data-testid="todo-badge"]');
    expect(badge.getAttribute("aria-label")).toBe("처리할 일 2개");
    expect(nativePropOf(badge, "accessible")).toBe(true);
  });

  it("PressableRow는 최소 높이 44이고 스크롤 중 깜박이지 않게 누름을 늦춘다", () => {
    const host = mount(
      <PressableRow accessibilityLabel="ACME-1" onPress={() => {}}>
        <StatusPill status="succeeded" label="Succeeded" />
      </PressableRow>,
    );
    const row = element(host, '[data-testid="pressable-row"]');
    expect(getComputedStyle(row).minHeight).toBe(`${size.touchTarget}px`);
    expect(nativePropOf(row, "unstable_pressDelay")).toBe(100);
  });

  it("눌러서 여는 Card도 누름을 늦춘다", () => {
    const host = mount(
      <Card accessibilityLabel="ACME-1" onPress={() => {}}>
        내용
      </Card>,
    );
    expect(nativePropOf(element(host, '[data-testid="card-press"]'), "unstable_pressDelay")).toBe(
      100,
    );
  });

  it("작은 컨트롤은 높이를 고정하지 않고 최소 높이만 둔다", () => {
    const host = mount(
      <>
        <ChoiceChips
          label="보기"
          options={[{ value: "all", label: "전체" }]}
          value="all"
          onChange={() => {}}
        />
        <SplitButton label="머지" groupLabel="머지" menuLabel="방식" onPress={() => {}} />
        <TodoBadge count={3} label="처리할 일 3개" />
      </>,
    );
    const chip = element(host, '[role="radio"]');
    expect(getComputedStyle(chip).minHeight).toBe(`${size.choiceChip}px`);
    const split = element(host, '[role="group"]');
    expect(getComputedStyle(split).minHeight).toBe(`${size.touchTarget}px`);
    expect(getComputedStyle(element(host, '[data-testid="todo-badge"]')).minHeight).toBe(
      `${size.badge}px`,
    );
  });

  it("고른 세그먼트 칸과 고른 선택지 줄은 밝은 테두리를 두른다", () => {
    const host = mount(
      <>
        <SegmentedControl
          label="런 시트"
          options={[
            { value: "run", label: "런" },
            { value: "pr", label: "PR" },
          ]}
          value="run"
          onChange={() => {}}
        />
        <RadioRow label="squash" selected onPress={() => {}} />
      </>,
    );
    const tabs = host.querySelectorAll('[role="tab"]');
    const radio = element(host, '[role="radio"]');
    const border = cssColor(colors.borderSelected);
    if (!(tabs[0] instanceof HTMLElement) || !(tabs[1] instanceof HTMLElement)) {
      throw new Error("tabs not found");
    }
    expect(getComputedStyle(tabs[0]).borderTopColor).toBe(border);
    expect(getComputedStyle(tabs[1]).borderTopColor).not.toBe(border);
    expect(getComputedStyle(radio).borderTopColor).toBe(border);
  });
});

describe("상태 알림(GAN-39)", () => {
  it("NoticeBand는 나타날 때와 사유가 바뀔 때만 읽고, 설명 시간만 바뀌면 다시 읽지 않는다", () => {
    const announce = vi.spyOn(AccessibilityInfo, "announceForAccessibility");
    const { rerender } = mountRerendering(
      <NoticeBand message="연결이 끊겼어요" detail="마지막으로 읽음 · 3분 전" />,
    );
    expect(announce).toHaveBeenCalledExactlyOnceWith("연결이 끊겼어요, 마지막으로 읽음 · 3분 전");
    rerender(<NoticeBand message="연결이 끊겼어요" detail="마지막으로 읽음 · 4분 전" />);
    expect(announce).toHaveBeenCalledOnce();
    rerender(<NoticeBand message="Host가 거절했어요" detail="마지막으로 읽음 · 4분 전" />);
    expect(announce).toHaveBeenLastCalledWith("Host가 거절했어요, 마지막으로 읽음 · 4분 전");
    expect(announce).toHaveBeenCalledTimes(2);
  });

  it("SentStatus는 전하는 중에서 전달로 바뀔 때 읽어 준다", () => {
    const announce = vi.spyOn(AccessibilityInfo, "announceForAccessibility");
    const { rerender } = mountRerendering(
      <SentStatus title="보낸 답" answer="답 A" state="sending" stateLabel="전하는 중이에요" />,
    );
    expect(announce).not.toHaveBeenCalled();
    rerender(
      <SentStatus title="보낸 답" answer="답 A" state="delivered" stateLabel="전달됐어요" />,
    );
    expect(announce).toHaveBeenCalledExactlyOnceWith("전달됐어요");
  });

  it("처음부터 전달된 상태로 그리면 다시 읽지 않는다", () => {
    const announce = vi.spyOn(AccessibilityInfo, "announceForAccessibility");
    mount(<SentStatus title="보낸 답" answer="답 A" state="delivered" stateLabel="전달됐어요" />);
    expect(announce).not.toHaveBeenCalled();
  });
});
