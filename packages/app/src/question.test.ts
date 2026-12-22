import { ASK_GUIDE } from "@ganger/runner-orca/agent-brief";
import { describe, expect, test } from "vitest";
import {
  paragraphsOf,
  questionSummary,
  humanCheckRiskOf,
  humanCheckStatusKind,
  linkName,
  readHumanCheck,
  readQuestion,
  sentAnswerOf,
  shortRefName,
} from "./question.js";

const OPERATOR_QUESTION =
  "02 작업 전제인 01(시계 adapter 하나로 합치기, KanbanRunnerTimers·KanbanSchedulerTimers 합침)이 main(48619dac1)과 원격 브랜치 어디에도 없어요. 어떻게 할까요? (A) 01 이 머지될 때까지 기다린다 — 01 브랜치/PR 을 알려 주면 그 위에서 시작 (B) 지금 main 의 KanbanSchedulerTimers 를 그대로 받는 run-pulse 로 02 를 먼저 하고, 01 이 들어오면 맞춘다(충돌 가능). 기본 제안은 B 예요.";

describe("readQuestion with ask options", () => {
  test("uses the options as they are and keeps the body as the question", () => {
    const read = readQuestion("Which cache?\n\nIt runs on every tick.", [
      "SQLite (추천)",
      "In memory",
    ]);
    expect(read).toEqual({
      lead: ["Which cache?", "It runs on every tick."],
      choices: [
        { marker: null, text: "SQLite (추천)", answer: "SQLite (추천)" },
        { marker: null, text: "In memory", answer: "In memory" },
      ],
      after: [],
    });
  });

  test("does not split the body even when it also lists choices", () => {
    const read = readQuestion("Pick one? (A) left (B) right", ["Left", "Right"]);
    expect(read.lead).toEqual(["Pick one? (A) left (B) right"]);
    expect(read.choices.map((choice) => choice.answer)).toEqual(["Left", "Right"]);
  });
});

describe("readQuestion without options", () => {
  test("splits the operator's inline (A) (B) question and keeps the recommendation apart", () => {
    const read = readQuestion(OPERATOR_QUESTION, []);
    expect(read.lead).toEqual([
      "02 작업 전제인 01(시계 adapter 하나로 합치기, KanbanRunnerTimers·KanbanSchedulerTimers 합침)이 main(48619dac1)과 원격 브랜치 어디에도 없어요. 어떻게 할까요?",
    ]);
    expect(read.choices).toEqual([
      {
        marker: "A",
        text: "01 이 머지될 때까지 기다린다 — 01 브랜치/PR 을 알려 주면 그 위에서 시작",
        answer: "(A) 01 이 머지될 때까지 기다린다 — 01 브랜치/PR 을 알려 주면 그 위에서 시작",
      },
      {
        marker: "B",
        text: "지금 main 의 KanbanSchedulerTimers 를 그대로 받는 run-pulse 로 02 를 먼저 하고, 01 이 들어오면 맞춘다(충돌 가능).",
        answer:
          "(B) 지금 main 의 KanbanSchedulerTimers 를 그대로 받는 run-pulse 로 02 를 먼저 하고, 01 이 들어오면 맞춘다(충돌 가능).",
      },
    ]);
    expect(read.after).toEqual(["기본 제안은 B 예요."]);
  });

  test("splits inline A) B) C) markers", () => {
    const read = readQuestion(
      "어느 쪽으로 할까요? A) 지금 고친다 B) 다음 티켓으로 미룬다 C) 둘 다 안 한다",
      [],
    );
    expect(read.choices.map((choice) => [choice.marker, choice.text])).toEqual([
      ["A", "지금 고친다"],
      ["B", "다음 티켓으로 미룬다"],
      ["C", "둘 다 안 한다"],
    ]);
  });

  test("splits a numbered list on its own lines and keeps the text after it", () => {
    const read = readQuestion(
      "Tests fail on main.\n\nWhat should I do?\n1. Fix them in this PR\n2. Skip them\n   and open a follow-up ticket\n\nI will wait for your answer.",
      [],
    );
    expect(read.lead).toEqual(["Tests fail on main.", "What should I do?"]);
    expect(read.choices).toEqual([
      { marker: "1", text: "Fix them in this PR", answer: "(1) Fix them in this PR" },
      {
        marker: "2",
        text: "Skip them and open a follow-up ticket",
        answer: "(2) Skip them and open a follow-up ticket",
      },
    ]);
    expect(read.after).toEqual(["I will wait for your answer."]);
  });

  test("splits (a) (b) lines separated by blank lines", () => {
    const read = readQuestion("Which one?\n\n(a) keep\n\n(b) drop", []);
    expect(read.choices.map((choice) => choice.answer)).toEqual(["(a) keep", "(b) drop"]);
    expect(read.after).toEqual([]);
  });

  test("keeps the text whole when the list is not a choice between answers", () => {
    const body = "I did this:\n1. Read the code\n2. Ran the tests\nAll passed.";
    expect(readQuestion(body, [])).toEqual({ lead: [body], choices: [], after: [] });
  });

  test("keeps the text whole when the question comes only after the list", () => {
    const body = "다음을 했어요.\n1. 빌드\n2. 테스트\n이대로 머지할까요?";
    expect(readQuestion(body, [])).toEqual({ lead: [body], choices: [], after: [] });
    expect(questionSummary(body, [])).toBe(body);
  });

  test("keeps the text whole when numbered words come later in a sentence after the question", () => {
    const body = "Is this OK? I checked step 1) the db and 2) the cache already.";
    expect(readQuestion(body, [])).toEqual({ lead: [body], choices: [], after: [] });
  });

  test("splits choices introduced with a colon after the question", () => {
    const read = readQuestion("Which cache should I use? Options: (A) SQLite (B) memory", []);
    expect(read.choices.map((choice) => choice.answer)).toEqual(["(A) SQLite", "(B) memory"]);
  });

  test("finds a choice marker right after another marker", () => {
    const read = readQuestion("Which? (A) foo, see (a) (B) bar", []);
    expect(read.choices.map((choice) => choice.marker)).toEqual(["A", "B"]);
  });

  test("skips a done list and splits the choice list after the question", () => {
    const read = readQuestion("Plan:\n1. a\n2. b\n\nWhich?\nA. x\nB. y", []);
    expect(read.lead).toEqual(["Plan:\n1. a\n2. b", "Which?"]);
    expect(read.choices.map((choice) => choice.answer)).toEqual(["(A) x", "(B) y"]);
  });

  test("keeps the text whole when the markers are not in order", () => {
    const body = "Which plan? (B) later (A) now";
    expect(readQuestion(body, [])).toEqual({ lead: [body], choices: [], after: [] });
  });

  test("keeps the text whole when there is only one marker", () => {
    const body = "Should I go with plan (A) as written?";
    expect(readQuestion(body, []).choices).toEqual([]);
  });

  test("keeps paragraphs and line breaks of a plain question", () => {
    expect(readQuestion("First line\nsecond line\n\n\nNew paragraph?", [])).toEqual({
      lead: ["First line\nsecond line", "New paragraph?"],
      choices: [],
      after: [],
    });
  });
});

describe("questionSummary", () => {
  test("drops the choices so a card shows only the question", () => {
    expect(questionSummary(OPERATOR_QUESTION, [])).toBe(
      "02 작업 전제인 01(시계 adapter 하나로 합치기, KanbanRunnerTimers·KanbanSchedulerTimers 합침)이 main(48619dac1)과 원격 브랜치 어디에도 없어요. 어떻게 할까요?",
    );
  });

  test("keeps the body when it has no choices in it", () => {
    expect(questionSummary("Proceed?", [])).toBe("Proceed?");
  });
});

describe("paragraphsOf", () => {
  test("drops empty paragraphs", () => {
    expect(paragraphsOf("  \n\n")).toEqual([]);
  });
});

const STRUCTURED = [
  "리뷰 지적을 고칠까요, 티켓대로 머지할까요?",
  "",
  "Why:",
  "- 독립 리뷰: 브라우저 선택기가 잠그지 않은 빌드 4개에도 보여요",
  "- 지금 구현은 티켓(A5)대로예요. 기본값이 chrome이라 안 고르면 동작은 같아요",
  "",
  "Effects:",
  "- 티켓대로 두고 근거를 PR에 남겨 머지: 바로 머지 / 잠그지 않은 빌드에 선택기가 보여요",
  "- ui 스위치를 더해 퍼블릭에서만 보이기: 리뷰 지적이 풀려요 / 스위치 작업 + 다시 리뷰",
  "",
  "Refs: https://github.com/acme/app/pull/918, AGENTS.md, 티켓 A5",
].join("\n");

const STRUCTURED_OPTIONS = [
  "ui 스위치를 더해 퍼블릭에서만 보이기 (추천)",
  "티켓대로 두고 근거를 PR에 남겨 머지",
];

describe("readQuestion with Why, Effects and Refs labels", () => {
  test("reads the headline, reasons, per-choice effects and refs", () => {
    const read = readQuestion(STRUCTURED, STRUCTURED_OPTIONS);
    expect(read.structure).toEqual({
      headline: "리뷰 지적을 고칠까요, 티켓대로 머지할까요?",
      reasons: [
        "독립 리뷰: 브라우저 선택기가 잠그지 않은 빌드 4개에도 보여요",
        "지금 구현은 티켓(A5)대로예요. 기본값이 chrome이라 안 고르면 동작은 같아요",
      ],
      refs: [
        {
          text: "https://github.com/acme/app/pull/918",
          href: "https://github.com/acme/app/pull/918",
          name: { kind: "pull-request", number: "918" },
        },
        { text: "AGENTS.md", href: null, name: { kind: "text", text: "AGENTS.md" } },
        { text: "티켓 A5", href: null, name: { kind: "text", text: "티켓 A5" } },
      ],
      source: STRUCTURED,
    });
    expect(read.choices).toEqual([
      {
        marker: null,
        text: "ui 스위치를 더해 퍼블릭에서만 보이기",
        answer: "ui 스위치를 더해 퍼블릭에서만 보이기 (추천)",
        recommended: true,
        plus: "리뷰 지적이 풀려요",
        minus: "스위치 작업 + 다시 리뷰",
      },
      {
        marker: null,
        text: "티켓대로 두고 근거를 PR에 남겨 머지",
        answer: "티켓대로 두고 근거를 PR에 남겨 머지",
        recommended: false,
        plus: "바로 머지",
        minus: "잠그지 않은 빌드에 선택기가 보여요",
      },
    ]);
  });

  test("keeps every Why line even past two", () => {
    const read = readQuestion("할까요?\n\nWhy:\n- 하나\n- 둘\n- 셋\n- 넷", ["예", "아니요"]);
    expect(read.structure?.reasons).toEqual(["하나", "둘", "셋", "넷"]);
  });

  test("drops an effect whose name is not an option and leaves a choice without effects bare", () => {
    const read = readQuestion(
      "할까요?\n\nEffects:\n- 모르는 선택지: 좋아요 / 비싸요\n- 예: 빨라요",
      ["예", "아니요"],
    );
    expect(read.choices.map(({ text, plus, minus }) => ({ text, plus, minus }))).toEqual([
      { text: "예", plus: "빨라요", minus: null },
      { text: "아니요", plus: null, minus: null },
    ]);
  });

  test("matches an effect written with the (추천) marker too", () => {
    const read = readQuestion("할까요?\n\nEffects:\n- 예 (추천): 빨라요 / 비싸요", [
      "예 (추천)",
      "아니요",
    ]);
    expect(read.choices[0]).toMatchObject({ text: "예", plus: "빨라요", minus: "비싸요" });
  });

  test("recognises the recommendation marker without a space", () => {
    const read = readQuestion("할까요?\n\nWhy:\n- 이유", ["예(추천)", "아니요"]);
    expect(read.choices[0]).toMatchObject({ text: "예", answer: "예(추천)", recommended: true });
  });

  test("sends the recommended option as written while showing it without the marker", () => {
    const read = readQuestion("할까요?\n\nWhy:\n- 이유", ["예 (추천)", "아니요"]);
    expect(
      read.choices.map(({ text, answer, recommended }) => [text, answer, recommended]),
    ).toEqual([
      ["예", "예 (추천)", true],
      ["아니요", "아니요", false],
    ]);
  });

  test("links only http and https refs", () => {
    const read = readQuestion(
      "할까요?\n\nRefs: http://example.com/a, https://example.com/b, docs/adr/0010-ui.md, ADR 0010",
      ["예", "아니요"],
    );
    expect(read.structure?.refs).toEqual([
      {
        text: "http://example.com/a",
        href: "http://example.com/a",
        name: { kind: "link", text: "example.com/a" },
      },
      {
        text: "https://example.com/b",
        href: "https://example.com/b",
        name: { kind: "link", text: "example.com/b" },
      },
      {
        text: "docs/adr/0010-ui.md",
        href: null,
        name: { kind: "text", text: "docs/adr/0010-ui.md" },
      },
      { text: "ADR 0010", href: null, name: { kind: "text", text: "ADR 0010" } },
    ]);
  });

  test("names GitHub links by what they point at and other links by host and last segment", () => {
    const refs = [
      "https://github.com/acme/app/pull/952",
      "https://github.com/acme/app/pull/952/files#diff-1",
      "https://github.com/acme/app/issues/12",
      "https://github.com/acme/app/actions/runs/46588678160",
      "https://github.com/acme/app/actions/runs/46588678160/job/9",
      "https://github.com/acme/app/commit/0b3424a0c1d2e3f4a5b6c7d8e9f0a1b2c3d4e5f6",
      "https://github.com/acme/app/blob/main/AGENTS.md",
      "https://docs.example.com/guide/setup/runner",
      "https://example.com/acme",
      "https://example.com/",
    ];
    const read = readQuestion(`할까요?\n\nRefs: ${refs.join(", ")}, packages/db/src/cache.ts`, [
      "예",
      "아니요",
    ]);
    expect(read.structure?.refs.map(({ href, name }) => ({ href, name }))).toEqual([
      { href: refs[0], name: { kind: "pull-request", number: "952" } },
      { href: refs[1], name: { kind: "pull-request", number: "952" } },
      { href: refs[2], name: { kind: "issue", number: "12" } },
      { href: refs[3], name: { kind: "ci-run" } },
      { href: refs[4], name: { kind: "ci-run" } },
      { href: refs[5], name: { kind: "commit", sha: "0b3424a" } },
      { href: refs[6], name: { kind: "link", text: "github.com/…/AGENTS.md" } },
      { href: refs[7], name: { kind: "link", text: "docs.example.com/…/runner" } },
      { href: refs[8], name: { kind: "link", text: "example.com/acme" } },
      { href: refs[9], name: { kind: "link", text: "example.com" } },
      { href: null, name: { kind: "text", text: "packages/db/src/cache.ts" } },
    ]);
  });

  test("keeps a comma inside a link while splitting refs by comma", () => {
    const read = readQuestion("할까요?\n\nRefs: https://example.com/?a=1,2, AGENTS.md,ADR 0010", [
      "예",
      "아니요",
    ]);
    expect(read.structure?.refs.map((ref) => ref.text)).toEqual([
      "https://example.com/?a=1,2",
      "AGENTS.md",
      "ADR 0010",
    ]);
  });

  test("reads labels only at the start of a line", () => {
    const body = "이 문장 가운데의 Why: 와 Effects: 와 Refs: 는 라벨이 아니에요. 그대로 둘까요?";
    const read = readQuestion(body, ["예", "아니요"]);
    expect(read.structure).toBeUndefined();
    expect(read.lead).toEqual([body]);
  });

  test("summarises a structured question by its headline", () => {
    expect(questionSummary(STRUCTURED, STRUCTURED_OPTIONS)).toBe(
      "리뷰 지적을 고칠까요, 티켓대로 머지할까요?",
    );
  });

  test("keeps the whole original body for the folded source", () => {
    expect(readQuestion(STRUCTURED, STRUCTURED_OPTIONS).structure?.source).toBe(STRUCTURED);
  });

  test("matches an option whose name has a colon", () => {
    const read = readQuestion("할까요?\n\nEffects:\n- 안 A: 다시 하기: 빨라요 / 비싸요", [
      "안 A: 다시 하기",
      "아니요",
    ]);
    expect(read.choices[0]).toMatchObject({ plus: "빨라요", minus: "비싸요" });
  });

  test("accepts a space or a full-width colon after the option name", () => {
    const read = readQuestion("할까요?\n\nEffects:\n- 예 : 빨라요\n- 아니요：싸요", [
      "예",
      "아니요",
    ]);
    expect(read.choices.map((choice) => choice.plus)).toEqual(["빨라요", "싸요"]);
  });

  test("keeps prose after a section out of the last effect and refs", () => {
    const read = readQuestion(
      "할까요?\n\nEffects:\n- 예: 빨라요 / 비어요\n- 아니요: 남아요 / 느려요\n\n저는 예가 낫다고 봐요.\n\nRefs: a.ts\n\n확인해 주세요, 고마워요",
      ["예", "아니요"],
    );
    expect(read.choices[1]).toMatchObject({ plus: "남아요", minus: "느려요" });
    expect(read.structure?.refs.map((ref) => ref.text)).toEqual(["a.ts"]);
    expect(read.after).toEqual(["저는 예가 낫다고 봐요.", "확인해 주세요, 고마워요"]);
  });

  test("keeps bullets after a blank line in the same section", () => {
    const read = readQuestion("할까요?\n\nWhy:\n- 하나\n\n- 둘", ["예", "아니요"]);
    expect(read.structure?.reasons).toEqual(["하나", "둘"]);
  });

  test("matches an effect written with a glued (추천) marker", () => {
    const read = readQuestion("할까요?\n\nEffects:\n- 예(추천): 빨라요", ["예 (추천)", "아니요"]);
    expect(read.choices[0]).toMatchObject({ plus: "빨라요" });
  });

  test("splits an effect only at a spaced slash", () => {
    const read = readQuestion("할까요?\n\nEffects:\n- 예: I/O 가 줄어요", ["예", "아니요"]);
    expect(read.choices[0]).toMatchObject({ plus: "I/O 가 줄어요", minus: null });
  });

  test("puts the whole effect in the good side when it has no slash", () => {
    const read = readQuestion("할까요?\n\nEffects:\n- 예: 빠르고 싸요", ["예", "아니요"]);
    expect(read.choices[0]).toMatchObject({ plus: "빠르고 싸요", minus: null });
  });
});

describe("readHumanCheck", () => {
  const REVIEW_BEFORE_MERGE = [
    "PR #984 화면을 확인하고 머지할까요?",
    "판정 통과 · 필수 CI 통과",
    "",
    "Check: SoT 머리줄, 검색 결과, 새 커밋·덮어쓰지 않음 안내·동기화 실패, 문서·탭 이동 로딩",
    "",
    "Risk: 되돌리기 쉬워요 · 위키 화면만 · PR revert",
    "",
    "Refs: https://github.com/acme/app/pull/984",
  ].join("\n");

  test("reads a real review request as one headline, four checks, one risk and a PR ref", () => {
    const check = readHumanCheck(REVIEW_BEFORE_MERGE);
    expect(check).toEqual({
      headline: "PR #984 화면을 확인하고 머지할까요?",
      rest: ["판정 통과 · 필수 CI 통과"],
      status: [],
      checks: [
        "SoT 머리줄",
        "검색 결과",
        "새 커밋·덮어쓰지 않음 안내·동기화 실패",
        "문서·탭 이동 로딩",
      ],
      checkItems: [
        { text: "SoT 머리줄", note: null },
        { text: "검색 결과", note: null },
        { text: "새 커밋·덮어쓰지 않음 안내·동기화 실패", note: null },
        { text: "문서·탭 이동 로딩", note: null },
      ],
      effect: [],
      undo: [],
      risk: ["되돌리기 쉬워요 · 위키 화면만 · PR revert"],
      refs: [
        {
          text: "https://github.com/acme/app/pull/984",
          href: "https://github.com/acme/app/pull/984",
          name: { kind: "pull-request", number: "984" },
        },
      ],
    });
  });

  test("splits labelled sections and keeps text outside them in rest", () => {
    const body = [
      "설정 화면을 확인해 주세요",
      "",
      "판정 통과예요.",
      "",
      "Check:",
      "- 저장 버튼 위치",
      "- 실패 토스트, 다시 시도",
      "",
      "Risk:",
      "- 되돌리기 쉬워요",
      "",
      "캡처는 PR 본문에 있어요.",
      "",
      "Refs: https://github.com/acme/app/issues/12, docs/guide/settings.md",
    ].join("\n");
    expect(readHumanCheck(body)).toEqual({
      headline: "설정 화면을 확인해 주세요",
      rest: ["판정 통과예요.", "캡처는 PR 본문에 있어요."],
      status: [],
      checks: ["저장 버튼 위치", "실패 토스트, 다시 시도"],
      checkItems: [
        { text: "저장 버튼 위치", note: null },
        { text: "실패 토스트, 다시 시도", note: null },
      ],
      effect: [],
      undo: [],
      risk: ["되돌리기 쉬워요"],
      refs: [
        {
          text: "https://github.com/acme/app/issues/12",
          href: "https://github.com/acme/app/issues/12",
          name: { kind: "issue", number: "12" },
        },
        {
          text: "docs/guide/settings.md",
          href: null,
          name: { kind: "text", text: "docs/guide/settings.md" },
        },
      ],
    });
  });

  test("names a link the same way for a device that only has its href", () => {
    expect(linkName("https://github.com/acme/app/pull/12")).toEqual({
      kind: "pull-request",
      number: "12",
    });
  });

  test("gives a short name from the href, or the last path segment for a plain ref", () => {
    expect(
      shortRefName({
        text: "https://github.com/acme/app/pull/12",
        href: "https://github.com/acme/app/pull/12",
      }),
    ).toEqual({ kind: "pull-request", number: "12" });
    expect(shortRefName({ text: "docs/guide/settings-guide.md", href: null })).toEqual({
      kind: "text",
      text: "settings-guide.md",
    });
    expect(shortRefName({ text: "apps/web/", href: null })).toEqual({ kind: "text", text: "web" });
    expect(shortRefName({ text: "AGENTS.md", href: null })).toEqual({
      kind: "text",
      text: "AGENTS.md",
    });
    expect(shortRefName({ text: "/", href: null })).toEqual({ kind: "text", text: "/" });
  });

  test("names refs by the same rules as a question", () => {
    const refs = [
      "https://github.com/acme/app/actions/runs/42",
      "https://github.com/acme/app/commit/0123456789abcdef",
      "https://example.com/wiki/pages/settings",
    ].join(", ");
    const check = readHumanCheck(`확인해 주세요\n\nRefs: ${refs}`);
    const asked = readQuestion(`할까요?\n\nRefs: ${refs}`, ["예", "아니요"]);
    expect(check?.refs.map((ref) => ref.name)).toEqual([
      { kind: "ci-run" },
      { kind: "commit", sha: "0123456" },
      { kind: "link", text: "example.com/…/settings" },
    ]);
    expect(check?.refs).toEqual(asked.structure?.refs);
  });

  test("splits Check only at commas outside brackets", () => {
    const check = readHumanCheck(
      "확인해 주세요\n\nCheck: 설정 화면 캡처, 리뷰 지적 2건(꺼진 알림에도 요청, 만료 뒤 연결됨 표시)은 다음 티켓으로 넘김",
    );
    expect(check?.checks).toEqual([
      "설정 화면 캡처",
      "리뷰 지적 2건(꺼진 알림에도 요청, 만료 뒤 연결됨 표시)은 다음 티켓으로 넘김",
    ]);
    expect(check?.checkItems[1]).toEqual({
      text: "리뷰 지적 2건(꺼진 알림에도 요청, 만료 뒤 연결됨 표시)은 다음 티켓으로 넘김",
      note: null,
    });
  });

  test("takes the bracket at the end of a check item as its note", () => {
    const check = readHumanCheck(
      [
        "PR #12 설정 화면 확인",
        "",
        "Check:",
        "- 설정 화면 캡처 (PR 본문)",
        "- 리뷰 지적 2건은 다음 티켓으로 넘김 (꺼진 알림에도 요청, 만료 뒤 연결됨 표시)",
        "- 빈 상태 문구",
      ].join("\n"),
    );
    expect(check?.checks).toHaveLength(3);
    expect(check?.checkItems).toEqual([
      { text: "설정 화면 캡처", note: "PR 본문" },
      {
        text: "리뷰 지적 2건은 다음 티켓으로 넘김",
        note: "꺼진 알림에도 요청, 만료 뒤 연결됨 표시",
      },
      { text: "빈 상태 문구", note: null },
    ]);
  });

  test("reads Status items and tells the head commit apart", () => {
    const check = readHumanCheck(
      "PR #12 설정 화면 확인\n\nStatus: 판정 통과, 필수 CI 5개 통과, head 1a2b3c4",
    );
    expect(check?.status).toEqual(["판정 통과", "필수 CI 5개 통과", "head 1a2b3c4"]);
    expect(check?.status.map(humanCheckStatusKind)).toEqual(["result", "result", "commit"]);
    expect(humanCheckStatusKind("head 1a2b3c")).toBe("result");
    expect(humanCheckStatusKind(`head ${"a".repeat(40)}`)).toBe("commit");
    expect(humanCheckStatusKind(`head ${"a".repeat(41)}`)).toBe("result");
  });

  test("reads Effect and Undo apart from the old Risk", () => {
    const check = readHumanCheck(
      [
        "PR #12 설정 화면 확인",
        "설정 화면과 알림 연결 이전",
        "",
        "Status: 판정 통과, head 1a2b3c4",
        "",
        "Check:",
        "- 설정 화면 캡처",
        "",
        "Effect: 앱이 시작할 때 옛 알림 연결 기록을 새 자리로 옮겨요",
        "",
        "Undo: revert 뒤 설정 › 알림에서 다시 연결",
        "",
        "Refs: https://github.com/acme/app/pull/12",
      ].join("\n"),
    );
    expect(check).toMatchObject({
      headline: "PR #12 설정 화면 확인",
      rest: ["설정 화면과 알림 연결 이전"],
      effect: ["앱이 시작할 때 옛 알림 연결 기록을 새 자리로 옮겨요"],
      undo: ["revert 뒤 설정 › 알림에서 다시 연결"],
      risk: [],
    });
  });

  test("falls back to splitting at every comma when a bracket is left open", () => {
    expect(readHumanCheck("확인해 주세요\n\nCheck: 화면 (설정, 알림, 문구")?.checks).toEqual([
      "화면 (설정",
      "알림",
      "문구",
    ]);
  });

  test("gives screens without Effect and Undo sections the old risk, or Effect then Undo", () => {
    const fresh = readHumanCheck("확인해 주세요\n\nEffect: 옛 기록을 옮겨요\n\nUndo: revert");
    const old = readHumanCheck(REVIEW_BEFORE_MERGE);
    expect(fresh === null ? null : humanCheckRiskOf(fresh)).toEqual(["옛 기록을 옮겨요", "revert"]);
    expect(old === null ? null : humanCheckRiskOf(old)).toEqual([
      "되돌리기 쉬워요 · 위키 화면만 · PR revert",
    ]);
  });

  test("reads an old Risk-only body as risk with no Effect or Undo", () => {
    const check = readHumanCheck(REVIEW_BEFORE_MERGE);
    expect(check?.risk).toEqual(["되돌리기 쉬워요 · 위키 화면만 · PR revert"]);
    expect(check?.effect).toEqual([]);
    expect(check?.undo).toEqual([]);
  });

  test("splits the Human Check example in the agent brief into every section", () => {
    const section = ASK_GUIDE.slice(ASK_GUIDE.indexOf("## 사람의 확인을 요청할 때"));
    const example = /- 확인 본문 예:\n\n {2}```\n([\s\S]*?)\n {2}```/.exec(section)?.[1] ?? "";
    const body = example
      .split("\n")
      .map((line) => line.replace(/^ {2}/, ""))
      .join("\n");
    const check = readHumanCheck(body);
    expect(check?.headline).toBe("PR #12 설정 화면 확인");
    expect(check?.rest).toEqual(["설정 화면과 알림 연결 이전"]);
    expect(check?.status.map(humanCheckStatusKind)).toEqual([
      "result",
      "result",
      "result",
      "commit",
    ]);
    expect(check?.checkItems.map((item) => item.note)).toEqual([
      "PR 본문",
      "꺼진 알림에도 요청, 만료 뒤 연결됨 표시",
    ]);
    expect(check?.effect).toHaveLength(1);
    expect(check?.undo).toHaveLength(1);
    expect(check?.risk).toEqual([]);
    expect(check?.refs.map((ref) => ref.name)).toEqual([
      { kind: "pull-request", number: "12" },
      { kind: "text", text: "docs/guide/settings.md" },
    ]);
  });

  test("has no structure when no label is written", () => {
    expect(
      readHumanCheck(
        "PR 화면을 확인해 주세요. https://github.com/acme/app/pull/984\n\nWhy: 질문 라벨이에요",
      ),
    ).toBeNull();
  });
});

describe("sentAnswerOf", () => {
  const { choices } = readQuestion("할까요?\n\nWhy:\n- 이유", ["예 (추천)", "아니요"]);

  test("shows a sent choice by its visible name", () => {
    expect(sentAnswerOf("예 (추천)", choices)).toEqual({ answer: "예", note: null });
  });

  test("splits the note written after a choice", () => {
    expect(sentAnswerOf("아니요\n\n내일 봐요", choices)).toEqual({
      answer: "아니요",
      note: "내일 봐요",
    });
  });

  test("keeps a written answer as it is", () => {
    expect(sentAnswerOf("따로 할게요", choices)).toEqual({ answer: "따로 할게요", note: null });
  });
});
