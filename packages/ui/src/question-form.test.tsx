// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import type { Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { QuestionForm } from "./index";
import type { QuestionFormLabels, QuestionStructureItem } from "./index";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const labels: QuestionFormLabels = {
  other: "Write my own",
  otherLabel: "My answer",
  otherPlaceholder: "Type an answer",
  answerLabel: "Answer",
  pick: "Pick one",
  empty: "Write an answer",
  send: "Send",
  sending: "Sending",
  failed: "Could not send",
};

const send = () => Promise.resolve();

describe("QuestionForm(티켓 0116)", () => {
  it("질문 문단마다 p 를 두고 라디오 묶음 이름을 질문으로 잇는다", () => {
    const html = renderToString(
      <QuestionForm
        lead={["First line\nsecond line", "Which one?"]}
        choices={[
          { marker: "A", text: "Left", answer: "(A) Left" },
          { marker: "B", text: "Right", answer: "(B) Right" },
        ]}
        after={["I suggest B."]}
        labels={labels}
        onSend={send}
      />,
    );
    const leadId = /role="radiogroup" aria-labelledby="([^"]+)"/.exec(html)?.[1];
    expect(html).toMatch(
      new RegExp(
        `<div id="${leadId}"[^>]*><p[^>]*>First line\nsecond line</p><p[^>]*>Which one\\?</p></div>`,
      ),
    );
    expect(html).toMatch(
      /<span class="[^"]+"><span class="[^"]+">A<\/span> <span>Left<\/span><\/span>/,
    );
    expect(html).toContain(">Write my own<");
    expect(html.indexOf("I suggest B.")).toBeGreaterThan(html.indexOf("Write my own"));
    expect(html).toMatch(/<button[^>]*data-variant="primary"[^>]*>Send<\/button>/);
    expect(html).not.toMatch(/<button[^>]*disabled=""[^>]*>Send/);
    expect(html).not.toContain(">Pick one<");
  });

  it("선택지가 없으면 라디오 없이 이름 붙은 답 칸을 바로 보인다", () => {
    const html = renderToString(
      <QuestionForm lead={["Anything else?"]} choices={[]} labels={labels} onSend={send} />,
    );
    expect(html).not.toContain('type="radio"');
    expect(html).toContain("<textarea");
    expect(html).toContain(">Answer<");
    const describedBy =
      /<textarea[^>]*aria-describedby="([^"]+)"/.exec(html)?.[1]?.split(" ") ?? [];
    const leadId = /<div id="([^"]+)"[^>]*><p/.exec(html)?.[1];
    const problemId = /<p id="([^"]+)" role="alert"/.exec(html)?.[1];
    expect(describedBy).toEqual([leadId, problemId]);
  });

  it("ask 의 선택지는 글자 없이 그대로 보인다", () => {
    const html = renderToString(
      <QuestionForm
        lead={["Which cache?"]}
        choices={[{ marker: null, text: "SQLite (추천)", answer: "SQLite (추천)" }]}
        labels={labels}
        onSend={send}
      />,
    );
    expect(html).toMatch(/<input type="radio"[^>]*>\s*<span[^>]*>SQLite \(추천\)<\/span>/);
  });
});

const structure: QuestionStructureItem = {
  reasons: ["It runs on every tick"],
  refs: [
    { text: "PR #952", href: "https://github.com/acme/app/pull/952" },
    { text: "packages/db/src/cache.ts", href: null },
  ],
  labels: { reasons: "Reasons", effects: "Effects", refs: "Refs", recommended: "Recommended" },
};

const decisionChoices = [
  {
    marker: null,
    text: "SQLite",
    answer: "SQLite (추천)",
    recommended: true,
    plus: "Survives restarts",
    minus: "One more migration",
  },
  { marker: null, text: "Memory", answer: "Memory", recommended: false },
];

let root: Root | undefined;
let host: HTMLDivElement | undefined;

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = undefined;
  host = undefined;
});

function mountDecision() {
  const sent: string[] = [];
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() =>
    root?.render(
      <QuestionForm
        lead={["Which cache?"]}
        choices={decisionChoices}
        structure={structure}
        labels={labels}
        onSend={(answer) => {
          sent.push(answer);
          return Promise.resolve();
        }}
      />,
    ),
  );
  const form = host.querySelector("form");
  if (form === null) throw new Error("no form");
  return { form, sent };
}

function radios(form: HTMLElement) {
  return [...form.querySelectorAll<HTMLInputElement>('input[type="radio"]')];
}

async function submit(form: HTMLFormElement) {
  await act(async () => {
    form.requestSubmit();
    await Promise.resolve();
  });
}

function pick(radio: HTMLInputElement | undefined) {
  if (radio === undefined) throw new Error("no radio");
  act(() => {
    radio.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    radio.click();
  });
}

function write(textarea: HTMLTextAreaElement, value: string) {
  act(() => {
    Reflect.set(HTMLTextAreaElement.prototype, "value", value, textarea);
    textarea.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

describe("구조 질문 폼 다듬기(GAN-18)", () => {
  it("원문 접기·덧붙일 말 칸·바닥 안내 글이 없다", () => {
    const { form } = mountDecision();
    expect(form.querySelector("details")).toBeNull();
    expect(form.querySelector("textarea")).toBeNull();
    const foot = form.querySelector("[data-question-foot]");
    expect([...(foot?.children ?? [])].map((child) => child.tagName)).toEqual(["UL", "BUTTON"]);
    expect(form.textContent).not.toContain(labels.pick);
  });

  it("추천이 골라진 채 열리고 그대로 보내면 options 원문을 보낸다", async () => {
    const { form, sent } = mountDecision();
    expect(radios(form).map((radio) => radio.checked)).toEqual([true, false, false]);
    await submit(form);
    expect(sent).toEqual(["SQLite (추천)"]);
  });

  it("다른 선택지를 골라 보내면 그 원문만 보낸다", async () => {
    const { form, sent } = mountDecision();
    pick(radios(form)[1]);
    expect(form.querySelector("textarea")).toBeNull();
    await submit(form);
    expect(sent).toEqual(["Memory"]);
  });

  it("직접 쓰기를 고르면 입력칸이 열려 포커스가 가고, 쓴 글을 그대로 보낸다", async () => {
    const { form, sent } = mountDecision();
    pick(radios(form).at(-1));
    const textarea = form.querySelector("textarea");
    if (textarea === null) throw new Error("no textarea");
    expect(document.activeElement).toBe(textarea);
    expect(textarea.getAttribute("aria-label")).toBe(labels.otherLabel);
    write(textarea, "Use Redis");
    await submit(form);
    expect(sent).toEqual(["Use Redis"]);
  });

  it("직접 쓰기가 빈 글이면 보내지 않고 답을 써 달라고 한다", async () => {
    const { form, sent } = mountDecision();
    pick(radios(form).at(-1));
    await submit(form);
    expect(sent).toEqual([]);
    expect(form.querySelector('[role="alert"]')?.textContent).toBe(labels.empty);
  });

  it("입력칸에서 ⌘ Enter로 보낸다", async () => {
    const { form, sent } = mountDecision();
    pick(radios(form).at(-1));
    const textarea = form.querySelector("textarea");
    if (textarea === null) throw new Error("no textarea");
    write(textarea, "Use Redis");
    await act(async () => {
      textarea.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", metaKey: true, bubbles: true }),
      );
      await Promise.resolve();
    });
    expect(sent).toEqual(["Use Redis"]);
  });

  it("근거 링크는 이름 칩이고 새 탭으로 열며 전체 주소를 title 로 남긴다", () => {
    const { form } = mountDecision();
    const items = [...form.querySelectorAll('ul[aria-label="Refs"] li')];
    expect(items.map((item) => item.textContent)).toEqual(["PR #952", "packages/db/src/cache.ts"]);
    const link = items[0]?.querySelector("a");
    expect(link?.target).toBe("_blank");
    expect(link?.rel).toBe("noreferrer");
    expect(link?.title).toBe("https://github.com/acme/app/pull/952");
    expect(items[1]?.querySelector("a")).toBeNull();
  });
});
