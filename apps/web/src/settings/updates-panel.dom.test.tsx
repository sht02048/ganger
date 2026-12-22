// @vitest-environment jsdom
import { DEFAULT_TIME_ZONE } from "@ganger/app/time-zone";
import type { UpdateView } from "@ganger/app/updates/view";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { IntlProvider } from "use-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import settings from "../../messages/ko/settings.json" with { type: "json" };
import { appMessages, defaultLocale } from "../i18n";
import { settingsMessages } from "./messages";
import { DesktopUpdates } from "./updates-panel";

let container: HTMLDivElement;
let root: Root;

function view(overrides: Partial<UpdateView> = {}): UpdateView {
  return {
    appVersion: "0.2.0",
    server: { kind: "app", version: "0.2.0" },
    autoUpdate: true,
    lastCheckedAt: null,
    latest: null,
    check: { kind: "latest" },
    toast: null,
    ...overrides,
  };
}

function draw(value: UpdateView, act_: (action: string) => void = () => {}) {
  act(() => {
    root.render(
      <IntlProvider
        locale={defaultLocale}
        messages={{ ...appMessages, ...settingsMessages }}
        timeZone={DEFAULT_TIME_ZONE}
      >
        <DesktopUpdates view={value} act={act_} />
      </IntlProvider>,
    );
  });
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("Settings 업데이트 줄(브라우저 DOM)", () => {
  it.each([
    ["idle", { kind: "idle" }, ""],
    ["latest", { kind: "latest" }, " · 새 버전이 없어요"],
    [
      "manual",
      {
        kind: "manual",
        version: "0.3.0",
        notesUrl: "https://github.com/acme/ganger/releases/tag/v0.3.0",
        reason: "outside-applications",
      },
      " · 새 버전 0.3.0이 있어요",
    ],
  ] as const)(
    "%s 확인 줄은 화면에 붙은 뒤 마지막으로 확인한 때를 시간만 보이고 뜻은 숨긴 글에 둔다(0216, F18)",
    (_kind, check, rest) => {
      const at = new Date(Date.now() - 5 * 60_000 - 1000).toISOString();
      draw(view({ lastCheckedAt: at, check }));
      const time = container.querySelector("time");
      const label = settings.updates.checkedLabel;
      expect(time?.getAttribute("datetime")).toBe(at);
      expect(time?.getAttribute("title")).toBe(label);
      expect(time?.textContent).toBe(`${label} 5분 전`);
      expect(container.textContent).toContain(`${label} 5분 전${rest}`);
      expect(container.textContent).not.toContain("5분 전 확인");
    },
  );

  it("시간이 흐르면 다시 그리지 않아도 마지막 확인 때를 1분마다 고친다(F18)", () => {
    vi.useFakeTimers();
    const at = new Date(Date.now() - 5 * 60_000 - 1000).toISOString();
    draw(view({ lastCheckedAt: at, check: { kind: "idle" } }));
    expect(container.querySelector("time")?.textContent).toContain("5분 전");
    act(() => {
      vi.advanceTimersByTime(60_000);
    });
    expect(container.querySelector("time")?.textContent).toContain("6분 전");
  });

  it("자동 업데이트 스위치는 바꾸면 저장하는 중, 바뀐 값이 오면 저장했어요를 줄에 보인다(F1)", () => {
    const acts: string[] = [];
    draw(view({ autoUpdate: true }), (action) => acts.push(action));
    const toggle = container.querySelector<HTMLElement>('[role="switch"]');
    act(() => toggle?.click());
    expect(acts).toEqual(["auto-off"]);
    expect(container.querySelector("[data-save-state]")?.textContent).toBe(settings.status.saving);
    draw(view({ autoUpdate: false }), (action) => acts.push(action));
    expect(container.querySelector('[data-save-state="saved"]')?.textContent).toBe(
      settings.status.saved,
    );
  });
});
