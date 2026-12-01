import { describe, expect, it } from "vitest";
import { initialSheetTab, opensAnswer, questionTabDot, sheetTabs } from "./sheet-tabs.js";

describe("런 시트 탭 규칙(웹·모바일 공용)", () => {
  it("Queued 런은 「런」 하나, 그 밖에는 「런」·「질문」·「PR」 순서다", () => {
    expect(sheetTabs("queued")).toEqual(["run"]);
    expect(sheetTabs("running")).toEqual(["run", "question", "pr"]);
    expect(sheetTabs("ended")).toEqual(["run", "question", "pr"]);
  });

  it("기다리는 질문·Permission 은 answer 점, Human Check 는 check 점, 보내면 점이 없다", () => {
    expect(questionTabDot({ kind: "question", answered: false })).toBe("answer");
    expect(questionTabDot({ kind: "permission", denied: false })).toBe("answer");
    expect(questionTabDot({ kind: "human-check", answered: false })).toBe("check");
    expect(questionTabDot({ kind: "question", answered: true })).toBeNull();
    expect(questionTabDot({ kind: "human-check", answered: true })).toBeNull();
    expect(questionTabDot({ kind: "permission", denied: true })).toBeNull();
    expect(questionTabDot({ kind: "unknown" })).toBeNull();
    expect(questionTabDot(null)).toBeNull();
  });

  it("답할 입력이 있을 때만 「질문」으로 연다", () => {
    expect(opensAnswer({ kind: "permission", denied: false })).toBe(true);
    expect(opensAnswer({ kind: "human-check", answered: true })).toBe(false);
    expect(opensAnswer(null)).toBe(false);
  });

  it("answer 모드면 「질문」, 끝난 런의 PR 문제면 「PR」, 그 밖에는 「런」이다", () => {
    expect(initialSheetTab("waiting-for-input", "answer", false)).toBe("question");
    expect(initialSheetTab("queued", "answer", false)).toBe("run");
    expect(initialSheetTab("waiting-for-input", "summary", false)).toBe("run");
    expect(initialSheetTab("paused", "summary", true)).toBe("run");
    expect(initialSheetTab("ended", "summary", true)).toBe("pr");
    expect(initialSheetTab("ended", "summary", false)).toBe("run");
    expect(initialSheetTab("running", "summary", true)).toBe("run");
  });
});
