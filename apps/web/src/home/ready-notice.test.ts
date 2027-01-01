import { createTranslator } from "use-intl";
import { describe, expect, it } from "vitest";
import home from "../../messages/ko/home.json" with { type: "json" };
import {
  READY_LABELS_KEY,
  READY_NOTICE_KEY,
  autoAssignLabelNames,
  dismissReadyNotice,
  markSetupFinished,
  readyNoticeLabels,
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

describe("첫 Dashboard 준비 안내의 바로 할당 라벨 이름(GAN-148 U3)", () => {
  const t = createTranslator({ locale: "ko", messages: { home }, namespace: "home.ready" });

  it("설정을 마칠 때 고른 라벨 이름을 남기고, 닫으면 함께 지운다", () => {
    const storage = memoryStorage();
    markSetupFinished(storage, ["ganger", "triage"]);
    expect(readyNoticeLabels(storage)).toEqual(["ganger", "triage"]);
    dismissReadyNotice(storage);
    expect(storage.values.has(READY_LABELS_KEY)).toBe(false);
  });

  it("남은 값이 목록이 아니면 이름 없이 읽는다", () => {
    const storage = memoryStorage();
    storage.setItem(READY_LABELS_KEY, "{oops");
    expect(readyNoticeLabels(storage)).toEqual([]);
    storage.setItem(READY_LABELS_KEY, JSON.stringify({ name: "ganger" }));
    expect(readyNoticeLabels(storage)).toEqual([]);
  });

  it("연결마다 고른 라벨의 이름을 트래커 라벨 목록에서 찾고, 못 찾으면 뺀다", () => {
    const connection = (labelId: string | null, ok: boolean) => ({
      connection: { id: "c", name: "Linear" },
      labelId,
      labels: ok
        ? { ok: true as const, items: [{ id: "lb-1", name: "ganger" }] }
        : { ok: false as const, error: "network" as const },
      repoLabels: [],
      swarmLabelId: null,
    });
    const workspace = {
      labels: [connection("lb-1", true), connection(null, true), connection("lb-1", false)],
    };
    expect(autoAssignLabelNames(workspace)).toEqual(["ganger"]);
    expect(autoAssignLabelNames(null)).toEqual([]);
  });

  it("연결이 하나면 그 라벨 이름을, 여럿이면 첫 이름과 남은 연결 수를 말한다", () => {
    expect(t("labelNamed", { label: "ganger", more: 0 })).toBe(
      "티켓에 ganger 라벨을 붙이면 Ganger가 런을 만들어 이 화면에 보여요.",
    );
    expect(t("labelNamed", { label: "ganger", more: 2 })).toBe(
      "티켓에 ganger 라벨을 붙이면 Ganger가 런을 만들어 이 화면에 보여요. 다른 연결 2개는 그 연결에서 고른 라벨을 붙여요.",
    );
  });
});
