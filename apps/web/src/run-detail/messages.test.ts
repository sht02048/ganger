import { describe, expect, it } from "vitest";
import domain from "../../messages/ko/domain.json" with { type: "json" };
import home from "../../messages/ko/home.json" with { type: "json" };
import onboarding from "../../messages/ko/onboarding.json" with { type: "json" };
import question from "../../messages/ko/question.json" with { type: "json" };
import runs from "../../messages/ko/runs.json" with { type: "json" };
import run from "../../messages/ko/run.json" with { type: "json" };
import runners from "../../messages/ko/runners.json" with { type: "json" };
import settings from "../../messages/ko/settings.json" with { type: "json" };

function sentencesOf(messages: unknown): string[] {
  if (typeof messages === "string") return [messages];
  if (typeof messages !== "object" || messages === null) return [];
  return Object.values(messages).flatMap(sentencesOf);
}

describe("런 문구(GAN-123)", () => {
  it.each([
    ["run", run],
    ["home", home],
    ["question", question],
    ["runs", runs],
    ["domain", domain],
    ["runners", runners],
    ["settings", settings],
    ["onboarding", onboarding],
  ])("%s 한국어 화면 문장에 worker 가 나오지 않는다(C3, GAN-140 M7)", (_name, messages) => {
    const sentences = sentencesOf(messages);
    expect(sentences.length).toBeGreaterThan(0);
    expect(sentences.filter((sentence) => /worker/i.test(sentence))).toEqual([]);
  });

  it("처리할 일에서 뺀 토스트와 누르는 동안 글은 문장 안에서 처리할 일을 쓴다(C2)", () => {
    expect(home.sheetSent.cleared).toBe("{key} 런을 처리할 일에서 뺐어요");
    expect(home.sheet.clearingTodo).toBe("보내는 중…");
    expect(sentencesOf(home).filter((sentence) => sentence.includes("To do에서"))).toEqual([]);
  });
});
