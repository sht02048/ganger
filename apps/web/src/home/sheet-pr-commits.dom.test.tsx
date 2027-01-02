// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import type { Root } from "react-dom/client";
import { IntlProvider } from "use-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toRunId, toTicketKey } from "@ganger/core";
import type { HomeCommitSummary, HomePullRequest, HomeRun } from "@ganger/app/home/model";
import type { PrCommitView } from "@ganger/app/pr-signals-view";
import { DEFAULT_TIME_ZONE } from "@ganger/app/time-zone";
import homeJson from "../../messages/ko/home.json" with { type: "json" };
import { appMessages, defaultLocale } from "../i18n";
import { homeMessages } from "./messages";
import { PrTabContent } from "./sheet-pr-tab";
import type { CommitsLoader } from "./sheet-pr-tab";

const unusedMerge = () => Promise.reject(new Error("unused"));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
Object.assign(Element.prototype, { getAnimations: () => [] });

const p = homeJson.sheet.pr;
const MINUTE = 60_000;
const NOW = Date.UTC(2026, 10, 23, 12);

const longHeadline =
  "Rename the client option to keep it consistent with the rest of the checkout module and the settings screen";

function commit(oid: string, headline: string, agoMinutes: number): PrCommitView {
  return {
    oid,
    shortSha: oid.slice(0, 7),
    url: `https://code.example.com/acme/web/commit/${oid}`,
    headline,
    author: "kim",
    committedAt: new Date(NOW - agoMinutes * MINUTE).toISOString(),
    agoMs: agoMinutes * MINUTE,
  };
}

const commits = [
  commit("cccccccccc", "Fix lint", 5),
  commit("bbbbbbbbbb", longHeadline, 30),
  commit("aaaaaaaaaa", "Add retry", 90),
];

function summaryOf(list: PrCommitView[], agedMinutes = 0): HomeCommitSummary {
  const latest = list[0];
  if (latest === undefined) throw new Error("no commits");
  return {
    count: list.length,
    latestAt: latest.committedAt,
    latestAgoMs: latest.agoMs + agedMinutes * MINUTE,
  };
}

function pr(over: Partial<HomePullRequest> = {}): HomePullRequest {
  return {
    displayId: "#42",
    url: "https://code.example.com/acme/web/pull/42",
    signals: null,
    ci: "success",
    state: "open",
    settledAt: null,
    settledAgoMs: null,
    branch: "acme-1-retry",
    title: "Retry failed payments",
    baseBranch: "develop",
    commitSummary: summaryOf(commits),
    merge: null,
    ...over,
  };
}

function run(pullRequest: HomePullRequest): HomeRun {
  return {
    id: toRunId("run-1"),
    ticketId: "ticket-ACME-1",
    ticketKey: toTicketKey("ACME-1"),
    ticketTitle: "결제 재시도",
    trackerProject: "Web",
    workspace: { id: "ws-commerce", name: "Commerce" },
    runner: { name: "runner-1", online: true },
    agent: "claude",
    repo: "acme-web",
    waitMs: 0,
    executionMs: MINUTE,
    pullRequest,
    cancelling: false,
    control: null,
    state: "running",
  };
}

interface Pending {
  resolve: (list: PrCommitView[] | null) => void;
  reject: (error: Error) => void;
}

function pendingLoader() {
  const calls: Pending[] = [];
  const load = vi.fn<CommitsLoader>(
    () =>
      new Promise<PrCommitView[] | null>((resolve, reject) => {
        calls.push({ resolve, reject });
      }),
  );
  const call = (index: number): Pending => {
    const pending = calls[index];
    if (pending === undefined) throw new Error(`no call ${String(index)}`);
    return pending;
  };
  return { load, call };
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

function render(
  pullRequest: HomePullRequest,
  load: CommitsLoader = () => Promise.resolve(commits),
) {
  act(() => {
    root.render(
      <IntlProvider
        locale={defaultLocale}
        messages={{ ...appMessages, ...homeMessages }}
        timeZone={DEFAULT_TIME_ZONE}
      >
        <PrTabContent run={run(pullRequest)} onMerge={unusedMerge} onLoadCommits={load} />
      </IntlProvider>,
    );
  });
}

async function settle(action: () => void) {
  await act(async () => {
    action();
    await Promise.resolve();
  });
}

function commitsTab(): HTMLElement | undefined {
  return [...container.querySelectorAll<HTMLElement>('[role="tab"]')].find((tab) =>
    tab.textContent.startsWith(p.tabs.commits),
  );
}

function toggle(): HTMLButtonElement {
  if (commitsTab()?.getAttribute("aria-selected") === "false") {
    act(() => commitsTab()?.click());
  }
  const button = [
    ...container.querySelectorAll<HTMLButtonElement>('button:not([role="tab"])'),
  ].find((b) => b.textContent.startsWith(p.commits.split(" {count}")[0] ?? ""));
  if (button === undefined) throw new Error("no commit toggle");
  return button;
}

function commitLinks(): HTMLAnchorElement[] {
  return [...container.querySelectorAll<HTMLAnchorElement>("a[data-commit]")];
}

function loadState(): string | null {
  return container.querySelector<HTMLElement>("[data-commit-load]")?.dataset["commitLoad"] ?? null;
}

function statusText(): string | null {
  return container.querySelector('[role="status"]')?.textContent ?? null;
}

function retryButton(): HTMLButtonElement {
  const button = [...container.querySelectorAll("button")].find(
    (b) => b.textContent === p.commitsRetry,
  );
  if (button === undefined) throw new Error("no retry button");
  return button;
}

describe("「PR」 탭 커밋 내역 (0200, 0206, MIN-231)", () => {
  it("처음에는 커밋 수와 마지막 커밋 시각 한 줄로 접혀 있고, 커밋 목록은 받아 오지 않는다", () => {
    const { load } = pendingLoader();
    render(pr(), load);
    const button = toggle();
    expect(button.getAttribute("aria-expanded")).toBe("false");
    expect(button.textContent).toBe(p.commits.replace("{count}", "3").replace("{ago}", "5분 전"));
    expect(commitLinks()).toHaveLength(0);
    expect(load).not.toHaveBeenCalled();
  });

  it("펼치면 그 런 하나의 커밋을 받아 오는 동안 짧은 로딩을 두고, 받으면 최근 것부터 펼친다", async () => {
    const { load, call } = pendingLoader();
    render(pr(), load);
    act(() => toggle().click());
    expect(load).toHaveBeenCalledTimes(1);
    expect(load).toHaveBeenCalledWith("run-1");
    expect(toggle().getAttribute("aria-expanded")).toBe("true");
    expect(loadState()).toBe("loading");
    expect(statusText()).toBe(p.commitsLoading);
    expect(container.querySelector("[data-spinner]")).not.toBeNull();
    expect(document.getElementById(toggle().getAttribute("aria-controls") ?? "")).not.toBeNull();

    await settle(() => call(0).resolve(commits));
    expect(loadState()).toBeNull();
    const list = document.getElementById(toggle().getAttribute("aria-controls") ?? "");
    expect(list?.tagName).toBe("OL");
    expect(commitLinks().map((link) => link.dataset["commit"])).toEqual([
      "ccccccc",
      "bbbbbbb",
      "aaaaaaa",
    ]);
    const first = commitLinks()[0];
    expect(first?.textContent).toContain("Fix lint");
    expect(first?.textContent).toContain("kim");
    expect(first?.textContent).toContain("5분 전");
  });

  it("접었다 다시 펼쳐도 한 번만 받아 온다", async () => {
    const load = vi.fn<CommitsLoader>(() => Promise.resolve(commits));
    render(pr(), load);
    await settle(() => toggle().click());
    act(() => toggle().click());
    expect(toggle().getAttribute("aria-expanded")).toBe("false");
    expect(commitLinks()).toHaveLength(0);
    await settle(() => toggle().click());
    expect(commitLinks()).toHaveLength(3);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("받아 오지 못하면 실패 문장과 다시 시도를 두고, 다시 시도하면 접힘 줄로 포커스를 옮겨 다시 받아 온다", async () => {
    const { load, call } = pendingLoader();
    render(pr(), load);
    act(() => toggle().click());
    await settle(() => call(0).reject(new Error("network")));
    expect(loadState()).toBe("failed");
    expect(statusText()).toBe(p.commitsFailed);
    expect(commitLinks()).toHaveLength(0);

    act(() => toggle().click());
    act(() => toggle().click());
    expect(load).toHaveBeenCalledTimes(1);
    expect(loadState()).toBe("failed");

    act(() => retryButton().click());
    expect(document.activeElement).toBe(toggle());
    expect(load).toHaveBeenCalledTimes(2);
    expect(loadState()).toBe("loading");
    await settle(() => call(1).resolve(commits));
    expect(commitLinks()).toHaveLength(3);
  });

  it("런이나 PR 을 찾지 못한 응답도 실패로 보인다", async () => {
    render(pr(), () => Promise.resolve(null));
    await settle(() => toggle().click());
    expect(loadState()).toBe("failed");
  });

  it("펼친 채로 커밋 수가 바뀌면 보이던 목록을 둔 채 다시 받아 온다", async () => {
    const { load, call } = pendingLoader();
    render(pr(), load);
    act(() => toggle().click());
    await settle(() => call(0).resolve(commits));
    const newer = [commit("dddddddddd", "Rename option", 1), ...commits];
    render(pr({ commitSummary: summaryOf(newer) }), load);
    expect(load).toHaveBeenCalledTimes(2);
    expect(loadState()).toBeNull();
    expect(commitLinks()).toHaveLength(3);
    await settle(() => call(1).resolve(newer));
    expect(commitLinks()[0]?.dataset["commit"]).toBe("ddddddd");
  });

  it("펼친 목록의 시각은 접힘 줄과 함께 흐른다", async () => {
    render(pr());
    await settle(() => toggle().click());
    render(pr({ commitSummary: summaryOf(commits, 10) }));
    expect(toggle().textContent).toContain("15분 전");
    expect(commitLinks()[0]?.textContent).toContain("15분 전");
    expect(commitLinks()[1]?.textContent).toContain("40분 전");
  });

  it("메시지 첫 줄은 마우스를 올리면 전체 글을 보이고, 누르면 커밋 페이지를 새 탭으로 연다", async () => {
    render(pr());
    await settle(() => toggle().click());
    const link = commitLinks()[1];
    expect(link?.querySelector(`[title="${longHeadline}"]`)?.textContent).toBe(longHeadline);
    expect(link?.getAttribute("href")).toBe("https://code.example.com/acme/web/commit/bbbbbbbbbb");
    expect(link?.getAttribute("target")).toBe("_blank");
    expect(link?.getAttribute("rel")).toBe("noreferrer");
    expect(link?.textContent).toContain(homeJson.sheet.newTab);
  });

  it("웹 주소가 아닌 커밋은 링크 없이 보인다", async () => {
    const local = [{ ...commit("dddddddddd", "Local", 1), url: null }];
    render(pr({ commitSummary: summaryOf(local) }), () => Promise.resolve(local));
    await settle(() => toggle().click());
    expect(commitLinks()).toHaveLength(0);
    expect(container.querySelector('[data-commit="ddddddd"]')?.textContent).toContain("Local");
  });

  it("커밋을 읽지 못했으면 커밋 탭을 두지 않는다", () => {
    render(pr({ commitSummary: null }));
    expect(commitsTab()).toBeUndefined();
  });

  it("PR 카드는 제목, 아래 줄은 번호 · head → base 다", () => {
    render(pr());
    const text = container.textContent;
    expect(text).toContain("Retry failed payments");
    expect(text).toContain("#42 · acme-1-retry → develop");
  });

  it("제목과 base 를 모르면 번호와 head 브랜치만 보인다", () => {
    render(pr({ title: null, baseBranch: null }));
    const text = container.textContent;
    expect(text).not.toContain("→");
    expect(text).toContain("acme-1-retry");
  });
});
