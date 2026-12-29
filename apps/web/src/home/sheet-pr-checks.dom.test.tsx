// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import type { Root } from "react-dom/client";
import { IntlProvider } from "use-intl";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { toRunId, toTicketKey } from "@ganger/core";
import type { HomePullRequest, HomeRun } from "@ganger/app/home/model";
import type { PrCheckView, PrSignalsView } from "@ganger/app/pr-signals-view";
import { DEFAULT_TIME_ZONE } from "@ganger/app/time-zone";
import homeJson from "../../messages/ko/home.json" with { type: "json" };
import { appMessages, defaultLocale } from "../i18n";
import { homeMessages } from "./messages";
import { PrTabContent } from "./sheet-pr-tab";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
Object.assign(Element.prototype, { getAnimations: () => [] });
Object.assign(Element.prototype, { scrollIntoView: () => {} });
Object.assign(globalThis, {
  ResizeObserver: class {
    observe() {}
    disconnect() {}
  },
});

const p = homeJson.sheet.pr;

const signals: PrSignalsView = {
  ciFailed: false,
  checkTotal: 4,
  failedCount: 0,
  failedChecks: [],
  checksTruncated: false,
  conflict: false,
  behindBy: 0,
  checkedAt: "2026-11-23T12:00:00.000Z",
};

function check(name: string, state: PrCheckView["state"]): PrCheckView {
  return { name, state, url: `https://code.example.com/acme/web/runs/${name}` };
}

function pr(items: PrCheckView[] | null, over: Partial<HomePullRequest> = {}): HomePullRequest {
  return {
    displayId: "#42",
    url: "https://code.example.com/acme/web/pull/42",
    signals,
    ci: "success",
    state: "open",
    settledAt: null,
    settledAgoMs: null,
    branch: "acme-1-login",
    title: "Add login",
    baseBranch: "develop",
    commitSummary: null,
    checks: items === null ? null : { items, total: items.length },
    merge: null,
    ...over,
  };
}

function run(pullRequest: HomePullRequest): HomeRun {
  return {
    id: toRunId("run-1"),
    ticketId: "ticket-ACME-1",
    ticketKey: toTicketKey("ACME-1"),
    ticketTitle: "로그인",
    trackerProject: "Web",
    workspace: { id: "ws-commerce", name: "Commerce" },
    runner: { name: "runner-1", online: true },
    agent: "claude",
    repo: "acme-web",
    waitMs: 0,
    executionMs: 60_000,
    pullRequest,
    cancelling: false,
    control: null,
    state: "running",
  };
}

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

async function settle(work: () => void = () => {}): Promise<void> {
  await act(async () => {
    work();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

async function render(pullRequest: HomePullRequest) {
  await settle(() =>
    root.render(
      <IntlProvider
        locale={defaultLocale}
        messages={{ ...appMessages, ...homeMessages }}
        timeZone={DEFAULT_TIME_ZONE}
      >
        <PrTabContent run={run(pullRequest)} onMerge={unused} onLoadCommits={unused} />
      </IntlProvider>,
    ),
  );
}

function unused(): Promise<never> {
  return Promise.reject(new Error("unused"));
}

function rows(): HTMLElement[] {
  return [...container.querySelectorAll<HTMLElement>("[data-check-run]")];
}

function names(): Array<string | null> {
  return rows().map((row) => row.querySelector("[title]")?.textContent ?? null);
}

function passedLine(count: number): HTMLButtonElement | undefined {
  const text = p.checks.passed.replace("{count}", String(count));
  return [...container.querySelectorAll("button")].find((button) => button.textContent === text);
}

describe("「PR」 탭 검사 목록(MIN-231)", () => {
  it("실패·도는 중 검사만 위에 보이고 통과는 접힌 한 줄이며, 누르면 그 자리에서 펼친다", async () => {
    await render(
      pr([
        check("build", "pass"),
        check("e2e", "pending"),
        check("lint", "fail"),
        check("unit", "pass"),
      ]),
    );
    expect(names()).toEqual(["lint", "e2e"]);
    expect(passedLine(2)?.getAttribute("aria-expanded")).toBe("false");
    await settle(() => passedLine(2)?.click());
    expect(passedLine(2)?.getAttribute("aria-expanded")).toBe("true");
    expect(names()).toEqual(["lint", "e2e", "build", "unit"]);
  });

  it("줄 전체가 그 검사의 실행 기록을 새 탭으로 여는 링크이고 상태를 글로 읽어 준다", async () => {
    await render(pr([check("lint", "fail"), check("e2e", "pending")]));
    const [fail, pending] = rows();
    expect(fail?.tagName).toBe("A");
    expect(fail?.getAttribute("href")).toBe("https://code.example.com/acme/web/runs/lint");
    expect(fail?.getAttribute("target")).toBe("_blank");
    expect(fail?.textContent).toBe(`${p.checks.state.fail} lint (${homeJson.sheet.newTab})`);
    expect(pending?.textContent).toContain(p.checks.state.pending);
  });

  it("모두 통과하면 통과 한 줄만 보인다", async () => {
    await render(pr([check("build", "pass"), check("lint", "pass")]));
    expect(rows()).toHaveLength(0);
    expect(passedLine(2)).toBeDefined();
  });

  it("다 받지 못했으면 탭에 전체 수를, 목록 끝에 외 N개를 보인다", async () => {
    await render(pr([], { checks: { items: [check("lint", "pass")], total: 131 } }));
    expect(container.querySelector('[role="tab"]')?.textContent).toBe(`${p.tabs.checks}131`);
    expect(container.textContent).toContain(p.checks.rest.replace("{count}", "130"));
  });

  it("검사 목록이 없는 이전 기록은 실패한 이름만 링크 없이 보인다", async () => {
    const failed = { ...signals, ciFailed: true, failedCount: 1, failedChecks: ["lint"] };
    await render(pr(null, { ci: "failure", signals: failed }));
    expect(names()).toEqual(["lint"]);
    expect(rows()[0]?.tagName).toBe("SPAN");
    expect(container.querySelector("[aria-expanded]")).toBeNull();
  });

  it("검사가 없거나 읽지 못했으면 그렇게 알린다", async () => {
    await render(pr([], { ci: "none" }));
    expect(container.textContent).toContain(p.checks.none);
    await render(pr(null, { signals: null, ci: "unknown" }));
    expect(container.textContent).toContain(p.checks.unread);
  });

  it("머지된 PR 에 도는 중으로 남은 검사는 돌고 있다고 하지 않는다", async () => {
    await render(pr([check("e2e", "pending")], { state: "merged", signals: null }));
    expect(names()).toEqual(["e2e"]);
    expect(rows()[0]?.textContent).toContain(p.checks.state.unknown);
    expect(rows()[0]?.textContent).not.toContain(p.checks.state.pending);
    expect(container.querySelector("[data-check-run] [data-spinner]")).toBeNull();
  });

  it("머지된 PR 에도 검사 목록이 남는다", async () => {
    await render(pr([check("build", "pass")], { state: "merged", signals: null }));
    expect(passedLine(1)).toBeDefined();
  });
});
