import { describe, expect, it } from "vitest";
import {
  READY_NOTICE_KEY,
  dismissReadyNotice,
  markSetupFinished,
  readyNoticeShown,
} from "./ready-notice";

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    values,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
    removeItem: (key: string) => {
      values.delete(key);
    },
  };
}

describe("첫 Dashboard 준비 안내(GAN-142 P6)", () => {
  it("설정을 마치기 전에는 보이지 않는다", () => {
    expect(readyNoticeShown(memoryStorage(), false)).toBe(false);
  });

  it("설정을 마치면 몇 번을 다시 읽어도 남아 있다", () => {
    const storage = memoryStorage();
    markSetupFinished(storage);
    expect(readyNoticeShown(storage, false)).toBe(true);
    expect(readyNoticeShown(storage, false)).toBe(true);
    expect(storage.values.get(READY_NOTICE_KEY)).toBe("1");
  });

  it("사용자가 닫으면 다시 보이지 않는다", () => {
    const storage = memoryStorage();
    markSetupFinished(storage);
    dismissReadyNotice(storage);
    expect(readyNoticeShown(storage, false)).toBe(false);
  });

  it("첫 런이 생기면 지우고, 런이 다시 없어져도 보이지 않는다", () => {
    const storage = memoryStorage();
    markSetupFinished(storage);
    expect(readyNoticeShown(storage, true)).toBe(false);
    expect(readyNoticeShown(storage, false)).toBe(false);
    expect(storage.values.has(READY_NOTICE_KEY)).toBe(false);
  });
});
