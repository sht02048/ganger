import { describe, expect, it } from "vitest";
import { WAKE_CHANNEL } from "../shared/view.js";
import { forwardWake } from "./wake-signal.js";
import type { WakeEvent, WakeTarget } from "./wake-signal.js";

class FakePower {
  readonly listeners = new Map<string, Array<() => void>>();

  on(event: WakeEvent, listener: () => void): this {
    this.listeners.set(event, [...(this.listeners.get(event) ?? []), listener]);
    return this;
  }

  emit(event: string): void {
    for (const listener of this.listeners.get(event) ?? []) listener();
  }
}

function fakeWindow(): WakeTarget & { sent: string[]; destroyed: boolean } {
  const window = {
    sent: [] as string[],
    destroyed: false,
    isDestroyed: () => window.destroyed,
    webContents: {
      send: (channel: string) => {
        window.sent.push(channel);
      },
    },
  };
  return window;
}

describe("깨어남 신호를 창에 보내기(GAN-6)", () => {
  it("B1. 잠에서 깨거나 화면 잠금이 풀리면 창에 깨어남 신호를 보낸다", () => {
    const power = new FakePower();
    const window = fakeWindow();
    forwardWake(power, WAKE_CHANNEL, () => window);

    power.emit("resume");
    power.emit("unlock-screen");
    power.emit("suspend");
    power.emit("lock-screen");

    expect(window.sent).toEqual([WAKE_CHANNEL, WAKE_CHANNEL]);
  });

  it("창이 없거나 닫혔으면 보내지 않는다", () => {
    const power = new FakePower();
    const window = fakeWindow();
    let current: WakeTarget | undefined;
    forwardWake(power, WAKE_CHANNEL, () => current);

    power.emit("resume");
    current = window;
    window.destroyed = true;
    power.emit("resume");

    expect(window.sent).toEqual([]);
  });
});
