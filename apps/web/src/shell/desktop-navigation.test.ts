import { DESKTOP_NAVIGATION_GLOBAL } from "@ganger/app/shell/nav-shortcuts";
import type { DesktopPage } from "@ganger/app/shell/nav-shortcuts";
import { describe, expect, it } from "vitest";
import { desktopNavigation, listenForWake } from "./desktop-navigation";
import type { WakeScope } from "./desktop-navigation";

describe("데스크톱 앱이 여는 앱 안 페이지(0214)", () => {
  it("트레이가 보낸 페이지 이름은 목록에 있는 것만 넘기고, 듣기를 끊을 수 있다", () => {
    const sent: Array<(value: unknown) => void> = [];
    let off = 0;
    const bridge = desktopNavigation({
      [DESKTOP_NAVIGATION_GLOBAL]: {
        onNavigate: () => () => {},
        onOpenPage: (listener: (value: unknown) => void) => {
          sent.push(listener);
          return () => {
            off += 1;
          };
        },
      },
    });
    if (bridge === null) throw new Error("bridge did not parse");
    const pages: DesktopPage[] = [];
    const stop = bridge.onOpenPage((page) => pages.push(page));
    for (const listener of sent) {
      listener("notifications");
      listener("toString");
      listener(42);
    }
    expect(pages).toEqual(["notifications"]);
    stop();
    expect(off).toBe(1);
  });

  it("onOpenPage 가 없는 예전 다리도 받아들이고 페이지 열기는 하지 않는다", () => {
    const bridge = desktopNavigation({
      [DESKTOP_NAVIGATION_GLOBAL]: { onNavigate: () => () => {} },
    });
    expect(bridge).not.toBeNull();
    const stop = bridge?.onOpenPage(() => {
      throw new Error("not expected");
    });
    stop?.();
  });
});

class FakeEvents {
  readonly listeners = new Map<string, Set<() => void>>();
  visibilityState: DocumentVisibilityState = "visible";

  addEventListener(type: string, listener: () => void): void {
    const set = this.listeners.get(type) ?? new Set();
    set.add(listener);
    this.listeners.set(type, set);
  }

  removeEventListener(type: string, listener: () => void): void {
    this.listeners.get(type)?.delete(listener);
  }

  fire(type: string): void {
    for (const listener of this.listeners.get(type) ?? []) listener();
  }

  get count(): number {
    return [...this.listeners.values()].reduce((sum, set) => sum + set.size, 0);
  }
}

describe("깨어남 신호(GAN-6)", () => {
  it("B2. 브리지가 보낸 깨어남 신호로 wake를 부르고, 듣기를 끊을 수 있다", () => {
    const sent: Array<(value: unknown) => void> = [];
    let off = 0;
    const bridge = desktopNavigation({
      [DESKTOP_NAVIGATION_GLOBAL]: {
        onNavigate: () => () => {},
        onWake: (listener: (value: unknown) => void) => {
          sent.push(listener);
          return () => {
            off += 1;
          };
        },
      },
    });
    const events = new FakeEvents();
    let wakes = 0;
    const stop = listenForWake(
      () => {
        wakes += 1;
      },
      { bridge, window: events, document: events },
    );
    for (const listener of sent) listener(undefined);
    expect(wakes).toBe(1);

    events.fire("online");
    events.fire("visibilitychange");
    expect(wakes).toBe(1);
    stop();
    expect(off).toBe(1);
  });

  it("B3. onWake 가 없는 예전 데스크톱 브리지면 브라우저 신호로 깨어난다", () => {
    const bridge = desktopNavigation({
      [DESKTOP_NAVIGATION_GLOBAL]: { onNavigate: () => () => {} },
    });
    expect(bridge?.onWake).toBeNull();
    const events = new FakeEvents();
    let wakes = 0;
    const stop = listenForWake(
      () => {
        wakes += 1;
      },
      { bridge, window: events, document: events },
    );
    events.fire("online");
    expect(wakes).toBe(1);
    stop();
    expect(events.count).toBe(0);
  });

  it("B3. 브리지가 없으면 online 과 보이게 된 visibilitychange 를 깨어남으로 쓴다", () => {
    const events = new FakeEvents();
    const scope: WakeScope = { bridge: null, window: events, document: events };
    let wakes = 0;
    const stop = listenForWake(() => {
      wakes += 1;
    }, scope);

    events.fire("online");
    expect(wakes).toBe(1);
    events.visibilityState = "hidden";
    events.fire("visibilitychange");
    expect(wakes).toBe(1);
    events.visibilityState = "visible";
    events.fire("visibilitychange");
    expect(wakes).toBe(2);

    stop();
    expect(events.count).toBe(0);
  });
});
