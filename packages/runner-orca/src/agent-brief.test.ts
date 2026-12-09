import { describe, expect, test } from "vitest";
import { ASK_GUIDE } from "./agent-brief.js";
import { ScriptedExec, runnerWith } from "./test-support.js";

describe("ASK_GUIDE", () => {
  test("is the protocol the Orca runner adds to every agent brief", () => {
    expect(runnerWith(new ScriptedExec()).agentProtocol).toBe(ASK_GUIDE);
    expect(ASK_GUIDE.startsWith("## 운영자에게 물을 때")).toBe(true);
  });

  test("tells the agent to pass choices through ask --options, not inside the question", () => {
    expect(ASK_GUIDE).toContain('--options "<선택지1>,<선택지2>"');
    expect(ASK_GUIDE).toContain("질문 문장에는 선택지를 다시 쓰지 않는다");
    expect(ASK_GUIDE).toContain("한 선택지 안에는 쉼표를 쓰지 않는다");
  });

  test("tells the agent to put the recommended choice first with a marker", () => {
    expect(ASK_GUIDE).toContain("첫 선택지로 두고 끝에 ` (추천)`을 붙인다");
  });

  test("tells the agent to write the question as headline, Why, Effects and Refs in that order", () => {
    const order = [
      "질문 한 문장(60자 안팎)",
      "`Why:` 아래에 왜 묻는지를 `- ` 줄로 최대 2줄",
      "`Effects:` 아래에 선택지마다 `- <선택지>: <좋은 점> / <치르는 값>`",
      "`Refs:` 뒤에 근거를 쉼표로 나눠 쓴다",
    ].map((part) => ASK_GUIDE.indexOf(part));
    expect(order.every((index) => index >= 0)).toBe(true);
    expect(order).toEqual(order.toSorted((a, b) => a - b));
  });

  test("keeps the labels in English and the body in Korean", () => {
    expect(ASK_GUIDE).toContain(
      "라벨 `Why:` `Effects:` `Refs:`는 영어 그대로 줄 맨 앞에 쓰고, 본문은 한국어로 쓴다",
    );
  });

  test("asks for two to four choices and points long logs to Refs", () => {
    expect(ASK_GUIDE).toContain("선택지는 2~4개로 둔다");
    expect(ASK_GUIDE).toContain(
      "긴 로그·diff 설명은 본문에 옮기지 않고 파일 경로나 링크로 `Refs:`에 남긴다",
    );
  });

  test("tells the agent to ask with options instead of escalating when blocked", () => {
    expect(ASK_GUIDE).toContain("`escalation`을 보내지 않고 `ask`로 묻는다");
    expect(ASK_GUIDE).toContain("다음 행동을 `--options`로 단다");
  });

  test("tells the agent to send a decision_gate and keep its turn open until the reply", () => {
    expect(ASK_GUIDE).toContain("orca orchestration send --type decision_gate");
    expect(ASK_GUIDE).toContain("orca orchestration check --wait");
    expect(ASK_GUIDE).toContain("차례를 끝내지 않고");
  });

  test("accepts only the reply threaded to this request, so an old answer cannot confirm a new one", () => {
    expect(ASK_GUIDE).toContain("출력의 `messageId`를 기억한다");
    expect(ASK_GUIDE).toContain("check --wait --full --json");
    expect(ASK_GUIDE).toContain("`thread_id`가 기억한 `messageId`인 메일만 이 요청의 답이다");
  });

  test("tells the agent to write a Human Check as headline, description, Status, Check, Effect, Undo and Refs", () => {
    const section = ASK_GUIDE.slice(ASK_GUIDE.indexOf("## 사람의 확인을 요청할 때"));
    const order = [
      "첫 줄에 무엇을 확인할지 짧은 한 줄 제목",
      "둘째 줄에 짧은 설명 한 줄(선택). 제목을 되풀이하지 않는다",
      "`Status:` 뒤에 판정·필수 CI·독립 리뷰 결과",
      "`Check:` 아래에 사람이 볼 것만 `- ` 줄로 쓴다",
      "`Effect:` 뒤에 이 일이 끝나면 무엇이 바뀌는지",
      "`Undo:` 뒤에 되돌리는 법",
      "`Refs:` 뒤에 링크·파일 경로",
    ].map((part) => section.indexOf(part));
    expect(order.every((index) => index >= 0)).toBe(true);
    expect(order).toEqual(order.toSorted((a, b) => a - b));
    expect(section).toContain(
      "라벨 `Status:` `Check:` `Effect:` `Undo:` `Refs:`는 영어 그대로 줄 맨 앞에 쓰고",
    );
    expect(section).not.toContain("`Risk:`");
  });

  test("keeps risk out of Check, results in Status and degree words out of the body", () => {
    const section = ASK_GUIDE.slice(ASK_GUIDE.indexOf("## 사람의 확인을 요청할 때"));
    expect(section).toContain("`Effect:` `Undo:`에만 쓰고 `Check:`에 다시 쓰지 않는다");
    expect(section).toContain(
      "판정·필수 CI·독립 리뷰 결과는 설명이나 `Check:`가 아니라 `Status:`에 쓴다",
    );
    expect(section).toContain(
      "쉬워요/어려워요, 영향 큼 같은 정도 표현은 쓰지 않는다. 바뀌는 것과 되돌리는 법만 쓴다",
    );
  });

  test("tells the agent to ask instead of sending a Human Check while a failure remains", () => {
    expect(ASK_GUIDE).toContain(
      "실패가 남아 있으면 Human Check를 보내지 않고 질문(`ask`)으로 묻는다",
    );
  });

  test("shows one Human Check body example that the screen splits into sections", () => {
    const section = ASK_GUIDE.slice(ASK_GUIDE.indexOf("## 사람의 확인을 요청할 때"));
    const example = /- 확인 본문 예:\n\n {2}```\n([\s\S]*?)\n {2}```/.exec(section)?.[1];
    const lines = (example ?? "").split("\n").map((line) => line.replace(/^ {2}/, ""));
    const body = lines.join("\n");
    expect(lines.slice(0, 2)).toEqual(["PR #12 설정 화면 확인", "설정 화면과 알림 연결 이전"]);
    expect(lines.filter((line) => /^(Status|Effect|Undo|Refs): \S/.test(line))).toHaveLength(4);
    expect(lines).toContain("Check:");
    expect(lines.filter((line) => line.startsWith("- "))).toHaveLength(2);
    expect(body).toMatch(/^Status: .*, head [0-9a-f]{7}$/m);
    expect(body).toContain("https://github.com/acme/app/pull/12");
    expect(body).not.toMatch(/^Risk:/m);
    expect(body).not.toMatch(/쉬워요|어려워요|영향 큼/);
  });

  test("does not ask the agent to spell out what each answer does", () => {
    expect(ASK_GUIDE).toContain("답을 고르면 무엇을 할지는 본문에 따로 쓰지 않는다");
    expect(ASK_GUIDE).not.toMatch(/확인했어요(면| →)/);
  });

  test("says how to send a Human Check but not what needs one", () => {
    expect(ASK_GUIDE).not.toMatch(/머지|one-way/);
  });
});
