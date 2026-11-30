// @vitest-environment jsdom
import { AppFrame } from "@ganger/ui";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { IntlProvider } from "use-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_TIME_ZONE } from "@ganger/app/time-zone";
import shell from "../../messages/ko/shell.json" with { type: "json" };
import type { ChannelStatus } from "../change-events/channel";
import { FreshnessProvider, FreshnessStore, LIVE_STATUS } from "../change-events/subscription";
import { appMessages, defaultLocale } from "../i18n";
import { FreshnessNotice, framePending } from "./freshness-notice";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const NOW = Date.parse("2026-11-30T03:00:00Z");
const MINUTE = 60_000;

function status(patch: Partial<ChannelStatus>): ChannelStatus {
  return { ...LIVE_STATUS, lastReadAt: NOW - 3 * MINUTE, ...patch };
}

let container: HTMLDivElement;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
  vi.setSystemTime(NOW);
  container = document.createElement("div");
  document.body.append(container);
});

afterEach(() => {
  container.remove();
  vi.useRealTimers();
});

function mount(store: FreshnessStore): () => void {
  const root = createRoot(container);
  act(() => {
    root.render(
      <IntlProvider locale={defaultLocale} messages={appMessages} timeZone={DEFAULT_TIME_ZONE}>
        <FreshnessProvider store={store}>
          <AppFrame rail={null} notice={<FreshnessNotice />}>
            <h1>Dashboard</h1>
          </AppFrame>
        </FreshnessProvider>
      </IntlProvider>,
    );
  });
  return () => act(() => root.unmount());
}

function notice(): HTMLElement | null {
  return container.querySelector<HTMLElement>("[data-frame-notice]");
}

describe("끊김 띠(GAN-6)", () => {
  it("C2. down 이면 화면 제목 위에 빨간 띠, 마지막으로 읽은 때와 다시 읽기를 보인다", () => {
    const unmount = mount(new FreshnessStore(status({ connection: "down" })));

    const band = notice();
    expect(band?.querySelector('[role="alert"]')?.textContent).toBe(shell.freshness.unreachable);
    expect(band?.textContent).toContain(shell.freshness.unreachable);
    const lastRead = band?.querySelector("[data-last-read]");
    expect(lastRead?.textContent).toBe("3 min ago");
    const readAgain = [...(band?.querySelectorAll("button") ?? [])].at(-1);
    expect(readAgain?.textContent).toBe(shell.freshness.readAgain);
    expect(readAgain?.dataset["variant"]).toBe("secondary");
    const heading = container.querySelector("h1");
    expect(
      band !== null &&
        heading !== null &&
        band.compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    unmount();
  });

  it("C2. server-error 면 서버가 처리하지 못했다고 말한다", () => {
    const unmount = mount(
      new FreshnessStore(status({ connection: "down", reason: "server-error" })),
    );
    expect(notice()?.textContent).toContain(shell.freshness.serverError);
    expect(notice()?.textContent).not.toContain(shell.freshness.unreachable);
    unmount();
  });

  it("C2. 마지막으로 읽은 때는 띠가 있는 동안 흐른다", () => {
    const unmount = mount(new FreshnessStore(status({ connection: "down" })));
    act(() => {
      vi.advanceTimersByTime(2 * MINUTE);
    });
    expect(notice()?.querySelector("[data-last-read]")?.textContent).toContain("5 min ago");
    unmount();
  });

  it("C3. 다시 읽기는 wake 와 같은 동작이다", () => {
    const store = new FreshnessStore(status({ connection: "down" }));
    const wake = vi.fn<() => void>();
    store.follow(wake);
    const unmount = mount(store);

    const buttons = [...(notice()?.querySelectorAll("button") ?? [])];
    const readAgain = buttons.find((button) => button.textContent === shell.freshness.readAgain);
    act(() => readAgain?.click());

    expect(wake).toHaveBeenCalledTimes(1);
    unmount();
  });

  it("C5. live 와 reconnecting(5초 안)에서는 띠가 없고, 상태가 바뀌면 따라간다", () => {
    const store = new FreshnessStore(status({ connection: "reconnecting" }));
    const unmount = mount(store);
    expect(notice()).toBeNull();

    act(() => store.set(status({ connection: "down" })));
    expect(notice()).not.toBeNull();
    act(() => store.set(status({ connection: "live" })));
    expect(notice()).toBeNull();
    unmount();
  });
});

describe("다시 읽기 선(GAN-6 C1)", () => {
  it("다시 읽기가 보일 때만 PendingBar 를 켜고, 화면 이동 문구가 앞선다", () => {
    expect(framePending(false, false).active).toBe(false);
    expect(framePending(false, true)).toEqual({
      active: true,
      label: "freshness.refreshing",
    });
    expect(framePending(true, true)).toEqual({
      active: true,
      label: "navigationPending",
    });
  });
});
