import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { HumanCheckBrief } from "./index";

const labels = { checks: "To check", risk: "Risk", refs: "Refs" };

describe("HumanCheckBrief(GAN-24)", () => {
  it("그리는 순서는 제목, 칸 밖 문단, 확인할 것, 위험, 근거다", () => {
    const html = renderToString(
      <HumanCheckBrief
        headline="Check PR #9"
        rest={["Gates passed"]}
        checks={["Search", "Loading"]}
        risk={["Easy to revert"]}
        refs={[
          { text: "PR #9", href: "https://example.com/pull/9" },
          { text: "AGENTS.md", href: null },
        ]}
        labels={labels}
      />,
    );
    const order = [
      "Check PR #9",
      "Gates passed",
      "To check",
      "Search",
      "Loading",
      "Risk",
      "Easy to revert",
      'aria-label="Refs"',
      'href="https://example.com/pull/9"',
      "AGENTS.md",
    ].map((part) => html.indexOf(part));
    expect(order.every((index) => index >= 0)).toBe(true);
    expect(order).toEqual(order.toSorted((a, b) => a - b));
  });

  it("이름 붙은 칸은 그 제목으로 이름을 받는다", () => {
    const html = renderToString(
      <HumanCheckBrief
        headline="Check"
        rest={[]}
        checks={["Search"]}
        risk={["Easy"]}
        refs={[]}
        labels={labels}
      />,
    );
    const sections = [...html.matchAll(/<section aria-labelledby="([^"]+)"/g)].map(
      (match) => match[1],
    );
    expect(sections).toHaveLength(2);
    for (const id of sections) expect(html).toContain(`id="${id}"`);
  });

  it("빈 칸은 그리지 않는다", () => {
    const html = renderToString(
      <HumanCheckBrief headline="" rest={[]} checks={[]} risk={[]} refs={[]} labels={labels} />,
    );
    expect(html).not.toContain("<section");
    expect(html).not.toContain("<ul");
    expect(html).not.toContain("<p");
  });
});
