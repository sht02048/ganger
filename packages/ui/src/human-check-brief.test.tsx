import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { HumanCheckBrief, Text } from "./index";
import type { HumanCheckBriefProps } from "./index";

const labels = { checks: "To check", effect: "If merged", undo: "To undo", refs: "Refs" };

const empty: HumanCheckBriefProps = {
  headline: "",
  rest: [],
  status: [],
  checks: [],
  effect: [],
  undo: [],
  risk: [],
  refs: [],
  labels,
};

function draw(props: Partial<HumanCheckBriefProps>): string {
  return renderToString(<HumanCheckBrief {...empty} {...props} />);
}

function partOf(html: string, attribute: string): string {
  const start = html.indexOf(attribute);
  expect(start).toBeGreaterThanOrEqual(0);
  const tagStart = html.lastIndexOf("<", start);
  const tag = /^<(\w+)/.exec(html.slice(tagStart))?.[1] ?? "";
  const tags = new RegExp(`<(/?)${tag}[\\s>]`, "g");
  let depth = 0;
  for (const match of html.matchAll(tags)) {
    if (match.index < tagStart) continue;
    depth += match[1] === "/" ? -1 : 1;
    if (depth === 0) return html.slice(tagStart, match.index);
  }
  return html.slice(tagStart);
}

function classesOf(html: string): string[] {
  return [...html.matchAll(/class="([^"]*)"/g)].flatMap((match) => (match[1] ?? "").split(" "));
}

describe("HumanCheckBrief(GAN-24, GAN-55)", () => {
  it("그리는 순서는 제목, 설명, Status, 머지하면·되돌리려면, 확인할 것, 근거다", () => {
    const html = draw({
      headline: "Check PR #9",
      rest: ["Settings move"],
      status: [{ text: "Gates passed", look: "result" }],
      checks: [{ text: "Search", note: null }],
      effect: ["Moves old rows"],
      undo: ["Revert and reconnect"],
      refs: [
        { text: "PR #9", href: "https://example.com/pull/9" },
        { text: "settings.md", href: null },
      ],
    });
    const order = [
      "Check PR #9",
      "Settings move",
      "Gates passed",
      "If merged",
      "Moves old rows",
      "To undo",
      "Revert and reconnect",
      "To check",
      "Search",
      ">Refs<",
      'href="https://example.com/pull/9"',
      "settings.md",
    ].map((part) => html.indexOf(part));
    expect(order.every((index) => index >= 0)).toBe(true);
    expect(order).toEqual(order.toSorted((a, b) => a - b));
  });

  it("Status 항목은 줄마다 ✓ 와 함께 보이고, 커밋 항목은 다른 표시로 보인다", () => {
    const html = draw({
      status: [
        { text: "Gates passed", look: "result" },
        { text: "CI passed", look: "result" },
        { text: "head 1a2b3c4", look: "commit" },
      ],
    });
    const lines = [...html.matchAll(/<li[^>]*data-status-look="(\w+)"[^>]*>(.*?)<\/li>/g)];
    expect(lines.map((line) => line[1])).toEqual(["result", "result", "commit"]);
    expect(lines[0]?.[2]).toContain("✓");
    expect(lines[0]?.[2]).toContain("Gates passed");
    expect(lines[1]?.[2]).toContain("✓");
    expect(lines[2]?.[2]).not.toContain("✓");
    expect(lines[2]?.[2]).toContain("head 1a2b3c4");
    const classOf = (index: number) => /class="([^"]*)"/.exec(lines[index]?.[0] ?? "")?.[1];
    expect(classOf(2)).not.toBe(classOf(0));
  });

  it("확인할 것 항목은 번호와 함께 보이고 보조 설명이 그 아래에 따로 보인다", () => {
    const html = draw({
      checks: [
        { text: "Settings capture", note: "In the PR body" },
        { text: "Two review notes", note: null },
      ],
    });
    const section = partOf(html, "<ol");
    expect(section).toContain("Settings capture");
    const notes = [...html.matchAll(/data-check-note=""[^>]*>([^<]*)</g)].map((match) => match[1]);
    expect(notes).toEqual(["In the PR body"]);
    expect(html.indexOf("Settings capture")).toBeLessThan(html.indexOf("In the PR body"));
    expect(html.indexOf("In the PR body")).toBeLessThan(html.indexOf("Two review notes"));
  });

  it("머지하면·되돌리려면은 회색 박스에 보이고 problem 색을 쓰지 않는다", () => {
    const html = draw({ effect: ["Moves old rows"], undo: ["Revert and reconnect"] });
    const box = partOf(html, "data-human-check-effect");
    expect(box).toContain("If merged");
    expect(box).toContain("Moves old rows");
    expect(box).toContain("To undo");
    expect(box).toContain("Revert and reconnect");
    const problemClasses = classesOf(
      renderToString(
        <Text variant="ui" tone="problem">
          x
        </Text>,
      ),
    );
    const plainClasses = classesOf(
      renderToString(
        <Text variant="ui" tone="muted">
          x
        </Text>,
      ),
    );
    const problemOnly = problemClasses.filter((name) => !plainClasses.includes(name));
    expect(problemOnly.length).toBeGreaterThan(0);
    for (const name of problemOnly) expect(classesOf(box)).not.toContain(name);
  });

  it("옛 Risk 만 주면 박스 안에 라벨 없이 한 줄로 보인다", () => {
    const html = draw({ risk: ["Easy to revert · PR revert"] });
    const box = partOf(html, "data-human-check-effect");
    expect(box).toContain("Easy to revert · PR revert");
    expect(box).not.toContain("If merged");
    expect(box).not.toContain("To undo");
    expect(box.match(/<p/g)).toHaveLength(1);
  });

  it("이름 붙은 칸은 그 제목으로 이름을 받는다", () => {
    const html = draw({
      headline: "Check",
      checks: [{ text: "Search", note: null }],
      refs: [{ text: "AGENTS.md", href: null }],
    });
    const sections = [...html.matchAll(/<section aria-labelledby="([^"]+)"/g)].map(
      (match) => match[1],
    );
    expect(sections).toHaveLength(2);
    for (const id of sections) expect(html).toContain(`id="${id}"`);
  });

  it("빈 칸은 그리지 않는다", () => {
    const html = draw({});
    expect(html).not.toContain("<section");
    expect(html).not.toContain("<ul");
    expect(html).not.toContain("<ol");
    expect(html).not.toContain("<p");
    expect(html).not.toContain("data-human-check-effect");
  });
});
