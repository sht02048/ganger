import { describe, expect, it } from "vitest";

import { clearTaskFailureOf, parseBadgeSync } from "./push-diagnostics";

describe("기기에 남긴 아이콘 숫자 맞춤 결과 읽기(GAN-49)", () => {
  const sync = {
    before: 1,
    target: 0,
    ok: false,
    after: 1,
    at: "2026-12-05T00:07:00.000Z",
    failure: "badge-off",
  };

  it("남긴 결과를 그대로 읽는다", () => {
    expect(parseBadgeSync(JSON.stringify(sync))).toEqual(sync);
  });

  it.each([null, "", "not json", JSON.stringify({ ...sync, failure: "unknown" })])(
    "%j 는 남긴 결과가 없다고 본다",
    (text) => {
      expect(parseBadgeSync(text)).toBeNull();
    },
  );
});

describe("무음 정리 작업 실패 기록(GAN-49)", () => {
  it("단계·시각·오류 문구를 남긴다", () => {
    const at = new Date("2026-12-05T00:07:00.000Z");
    expect(clearTaskFailureOf("register", new Error("no entitlement"), at)).toEqual({
      stage: "register",
      at: "2026-12-05T00:07:00.000Z",
      message: "no entitlement",
    });
    expect(clearTaskFailureOf("task", "boom", at).message).toBe("boom");
  });
});
