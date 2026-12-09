import { describe, expect, it } from "vitest";

import { chromeMaterialOf, watchChromeMaterial } from "./chrome-material";
import type { ChromeMaterial, ChromeSettings, ChromeSource } from "./chrome-material";

const glassReady: ChromeSettings = {
  web: false,
  glassAvailable: true,
  reduceTransparency: false,
  increaseContrast: false,
};

describe("크롬 재질 판단", () => {
  it("글래스를 쓸 수 있고 설정을 모두 껐으면 glass", () => {
    expect(chromeMaterialOf(glassReady)).toBe("glass");
  });

  it("글래스를 쓸 수 없으면 solid", () => {
    expect(chromeMaterialOf({ ...glassReady, glassAvailable: false })).toBe("solid");
  });

  it("투명도 줄이기를 켰으면 solid", () => {
    expect(chromeMaterialOf({ ...glassReady, reduceTransparency: true })).toBe("solid");
  });

  it("대비 높이기를 켰으면 solid", () => {
    expect(chromeMaterialOf({ ...glassReady, increaseContrast: true })).toBe("solid");
  });

  it("웹은 늘 solid", () => {
    expect(chromeMaterialOf({ ...glassReady, web: true })).toBe("solid");
  });
});

function fakeSource(overrides: Partial<ChromeSource> = {}) {
  const listeners = {
    reduce: new Set<(enabled: boolean) => void>(),
    contrast: new Set<(enabled: boolean) => void>(),
  };
  const subscribe = (set: Set<(enabled: boolean) => void>) => (listener: (e: boolean) => void) => {
    set.add(listener);
    return { remove: () => set.delete(listener) };
  };
  const source: ChromeSource = {
    web: false,
    glassAvailable: () => true,
    reduceTransparency: () => Promise.resolve(false),
    increaseContrast: () => Promise.resolve(false),
    onReduceTransparencyChange: subscribe(listeners.reduce),
    onIncreaseContrastChange: subscribe(listeners.contrast),
    ...overrides,
  };
  const emit = (kind: "reduce" | "contrast", enabled: boolean) => {
    for (const listener of listeners[kind]) listener(enabled);
  };
  return { source, emit, listeners };
}

function watch(source: ChromeSource) {
  const seen: ChromeMaterial[] = [];
  const stop = watchChromeMaterial(source, (material) => seen.push(material));
  const latest = () => seen.at(-1);
  return { stop, latest };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("크롬 재질 설정 변경", () => {
  it("처음 읽은 설정으로 정하고, 설정 변경 이벤트를 받으면 바로 바뀐다", async () => {
    const { source, emit } = fakeSource();
    const { latest, stop } = watch(source);
    await settle();
    expect(latest()).toBe("glass");

    emit("reduce", true);
    expect(latest()).toBe("solid");
    emit("reduce", false);
    expect(latest()).toBe("glass");

    emit("contrast", true);
    expect(latest()).toBe("solid");
    emit("contrast", false);
    expect(latest()).toBe("glass");
    stop();
  });

  it("처음부터 투명도 줄이기가 켜져 있으면 solid로 읽는다", async () => {
    const { source } = fakeSource({ reduceTransparency: () => Promise.resolve(true) });
    const { latest } = watch(source);
    await settle();
    expect(latest()).toBe("solid");
  });

  it("처음 읽기가 끝나기 전에 받은 설정 변경을 처음 읽은 값으로 덮지 않는다", async () => {
    let resolveReduce: (enabled: boolean) => void = () => undefined;
    const { source, emit } = fakeSource({
      reduceTransparency: () =>
        new Promise<boolean>((resolve) => {
          resolveReduce = resolve;
        }),
    });
    const { latest } = watch(source);
    emit("reduce", true);
    resolveReduce(false);
    await settle();
    expect(latest()).toBe("solid");
  });

  it("처음 읽기가 실패하면 재질을 바꾸지 않아 처음 값 solid에 머문다", async () => {
    const { source } = fakeSource({ increaseContrast: () => Promise.reject(new Error("no")) });
    const { latest } = watch(source);
    await settle();
    expect(latest()).toBeUndefined();
  });

  it("멈추면 이벤트를 더 받지 않는다", async () => {
    const { source, emit, listeners } = fakeSource();
    const { latest, stop } = watch(source);
    await settle();
    stop();
    emit("reduce", true);
    expect(latest()).toBe("glass");
    expect(listeners.reduce.size + listeners.contrast.size).toBe(0);
  });

  it("웹이나 글래스를 쓸 수 없는 기기는 설정을 읽지 않고 solid", () => {
    for (const overrides of [{ web: true }, { glassAvailable: () => false }]) {
      const { source, listeners } = fakeSource(overrides);
      const { latest } = watch(source);
      expect(latest()).toBe("solid");
      expect(listeners.reduce.size + listeners.contrast.size).toBe(0);
    }
  });
});
