// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import type { Root } from "react-dom/client";
import { IntlProvider } from "use-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toRunId, toTicketKey } from "@ganger/core";
import type { MergePrResult } from "@ganger/app/home/merge-pr";
import type { HomePullRequest, HomeRun } from "@ganger/app/home/model";
import type { MergeView, PrSignalsView } from "@ganger/app/pr-signals-view";
import { DEFAULT_TIME_ZONE } from "@ganger/app/time-zone";
import homeJson from "../../messages/ko/home.json" with { type: "json" };
import { appMessages, defaultLocale } from "../i18n";
import { homeMessages } from "./messages";
import { PrTabContent } from "./sheet-pr-tab";
import type { MergeHandler } from "./sheet-pr-tab";

const toast = vi.hoisted(() => vi.fn<(message: string) => void>());

vi.mock("@ganger/ui", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@ganger/ui")>()),
  showToast: toast,
}));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
Object.assign(Element.prototype, { getAnimations: () => [] });
Object.assign(Element.prototype, { scrollIntoView: () => {} });
Object.assign(globalThis, {
  ResizeObserver: class {
    observe() {}
    disconnect() {}
  },
});

const m = homeJson.sheet.pr.merge;
const p = homeJson.sheet.pr;

const signals: PrSignalsView = {
  ciFailed: false,
  checkTotal: 3,
  failedCount: 0,
  failedChecks: [],
  checksTruncated: false,
  conflict: false,
  behindBy: 0,
  checkedAt: "2026-11-23T12:00:00.000Z",
};

const ready: MergeView = {
  methods: ["squash", "merge", "rebase"],
  defaultMethod: "merge",
  blocked: null,
  noPermission: false,
  headCommit: "head-sha",
};

function pr(merge: MergeView | null, over: Partial<HomePullRequest> = {}): HomePullRequest {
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
    merge,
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
  toast.mockClear();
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

async function render(pullRequest: HomePullRequest, onMerge: MergeHandler = unusedMerge) {
  await renderRun(run(pullRequest), onMerge);
}

async function renderRun(shown: HomeRun, onMerge: MergeHandler = unusedMerge) {
  await settle(() =>
    root.render(
      <IntlProvider
        locale={defaultLocale}
        messages={{ ...appMessages, ...homeMessages }}
        timeZone={DEFAULT_TIME_ZONE}
      >
        <PrTabContent run={shown} onMerge={onMerge} onLoadCommits={unusedCommits} />
      </IntlProvider>,
    ),
  );
}

function unusedCommits(): Promise<never> {
  return Promise.reject(new Error("unused"));
}

function unusedMerge(): Promise<MergePrResult> {
  return Promise.reject(new Error("unused"));
}

function mergeButton(): HTMLButtonElement {
  const button = container.querySelector<HTMLButtonElement>(
    '[data-merge-button] button[data-variant="merge"]',
  );
  if (button === null) throw new Error("no merge button");
  return button;
}

function shownLabel(button: HTMLButtonElement): string {
  const labels = [...button.querySelectorAll("span > span:not([data-spinner])")].filter(
    (label) => label.getAttribute("aria-hidden") !== "true",
  );
  return labels.map((label) => label.textContent).join("");
}

function methodTrigger(): HTMLButtonElement {
  const trigger = container.querySelector<HTMLButtonElement>(
    `[data-merge-button] button[aria-label="${m.methodMenu}"]`,
  );
  if (trigger === null) throw new Error("no method menu");
  return trigger;
}

function isOff(button: HTMLButtonElement): boolean {
  return button.disabled || button.getAttribute("aria-disabled") === "true";
}

async function openMethods(): Promise<HTMLElement[]> {
  await settle(() => {
    methodTrigger().dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    methodTrigger().click();
  });
  return [...document.querySelectorAll<HTMLElement>('[role="menu"] [role="menuitem"]')];
}

async function reasonOf(button: HTMLButtonElement): Promise<string | undefined> {
  await settle(() => button.focus());
  const reason = () => document.getElementById(button.getAttribute("aria-describedby") ?? "");
  await vi.waitFor(() => expect(reason()?.getAttribute("role")).toBe("tooltip"));
  return reason()?.textContent;
}

function statusText(): string {
  return container.querySelector("[data-pr-status]")?.textContent ?? "";
}

describe("「PR」 탭 머지 버튼 (0201, MIN-231)", () => {
  it("레포 기본 방식 이름의 머지 버튼을 PR 카드 안에 둔다", async () => {
    await render(pr(ready));
    expect(shownLabel(mergeButton())).toBe(m.button.merge);
    expect(isOff(mergeButton())).toBe(false);
    expect(statusText()).toContain(p.status.ready);
  });

  it("메뉴는 레포가 허용한 방식만 보이고, 고르면 바로 그 방식으로 머지한다", async () => {
    const onMerge = vi.fn<MergeHandler>(() => Promise.resolve({ ok: true, replayed: false }));
    await render(pr({ ...ready, methods: ["squash", "merge"] }), onMerge);
    const items = await openMethods();
    expect(items.map((item) => item.textContent)).toEqual([m.button.squash, m.button.merge]);
    await settle(() => items[0]?.click());
    expect(onMerge).toHaveBeenCalledTimes(1);
    expect(onMerge).toHaveBeenCalledWith("run-1", "squash", "head-sha");
    expect(shownLabel(mergeButton())).toBe(m.button.merge);
  });

  it("허용 방식이 하나면 메뉴 없이 버튼만 둔다", async () => {
    await render(pr({ ...ready, methods: ["squash"], defaultMethod: "squash" }));
    expect(shownLabel(mergeButton())).toBe(m.button.squash);
    expect(container.querySelector(`button[aria-label="${m.methodMenu}"]`)).toBeNull();
  });

  it("누르면 확인 없이 바로 머지하고 성공을 토스트로 알린다", async () => {
    const onMerge = vi.fn<MergeHandler>(() => Promise.resolve({ ok: true, replayed: false }));
    await render(pr(ready), onMerge);
    await settle(() => mergeButton().click());
    expect(onMerge).toHaveBeenCalledWith("run-1", "merge", "head-sha");
    expect(toast).toHaveBeenCalledWith(m.done);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it("머지가 거절되면 이유를 토스트로 알린다", async () => {
    await render(pr(ready), () =>
      Promise.resolve({ ok: false, reason: "blocked", message: "Required review missing" }),
    );
    await settle(() => mergeButton().click());
    expect(toast).toHaveBeenCalledWith(
      m.failed.blockedBecause.replace("{message}", "Required review missing"),
    );
  });

  it("보내는 동안 버튼을 막아 두 번 보내지 않는다", async () => {
    let finish: (result: MergePrResult) => void = () => {};
    const onMerge = vi.fn<MergeHandler>(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    await render(pr(ready), onMerge);
    await settle(() => mergeButton().click());
    expect(mergeButton().getAttribute("aria-busy")).toBe("true");
    expect(shownLabel(mergeButton())).toBe(m.busy);
    expect(isOff(methodTrigger())).toBe(true);
    await settle(() => mergeButton().click());
    expect(onMerge).toHaveBeenCalledTimes(1);
    await settle(() => finish({ ok: true, replayed: false }));
    expect(mergeButton().getAttribute("aria-busy")).toBe("false");
  });

  it.each([
    ["conflict", p.status.conflict, m.blocked.conflict],
    ["rules", p.status.rules, m.blocked.rules],
    ["draft", p.status.draft, m.blocked.draft],
    ["behind", p.status.behind, m.blocked.behind],
  ] as const)(
    "%s 로 막히면 버튼과 메뉴를 끄고 이유를 상태 줄과 말풍선으로 보인다",
    async (blocked, status, reason) => {
      const onMerge = vi.fn<MergeHandler>();
      await render(pr({ ...ready, blocked }), onMerge);
      expect(isOff(mergeButton())).toBe(true);
      expect(isOff(methodTrigger())).toBe(true);
      expect(statusText()).toContain(status);
      expect(await reasonOf(mergeButton())).toBe(reason);
      await settle(() => mergeButton().click());
      expect(onMerge).not.toHaveBeenCalled();
    },
  );

  it("CI 실패로 보호 규칙이 막으면 상태 줄과 말풍선 모두 CI 실패를 말한다", async () => {
    await render(
      pr(
        { ...ready, blocked: "rules" },
        {
          ci: "failure",
          signals: { ...signals, ciFailed: true, failedCount: 1, failedChecks: ["lint"] },
        },
      ),
    );
    expect(statusText()).toBe(`${p.status.ciFailedCount.replace("{count}", "1")}lint`);
    expect(await reasonOf(mergeButton())).toBe(m.blocked["ci-failed"]);
  });

  it("GitHub 가 막지 않으면 CI 가 실패했어도 머지할 수 있다(ADR 0024)", async () => {
    await render(
      pr(ready, { ci: "failure", signals: { ...signals, ciFailed: true, failedCount: 1 } }),
    );
    expect(isOff(mergeButton())).toBe(false);
  });

  it("토큰에 머지 권한이 없으면 버튼을 끄고 Settings 로 가는 안내를 보인다", async () => {
    await render(pr({ ...ready, noPermission: true }));
    expect(isOff(mergeButton())).toBe(true);
    expect(container.textContent).toContain(`${m.noPermission} · ${m.toSettings}`);
    const link = [...container.querySelectorAll("a")].find((a) => a.textContent === m.toSettings);
    expect(link?.getAttribute("href")).toBe("/settings/connections#github");
    expect(await reasonOf(mergeButton())).toBe(m.noPermission);
  });

  it("머지 정보가 없거나 머지된 PR 에는 버튼을 두지 않는다", async () => {
    await render(pr(null));
    expect(container.querySelector("[data-merge-button]")).toBeNull();
    await render(pr(ready, { state: "merged" }));
    expect(container.querySelector("[data-merge-button]")).toBeNull();
  });
});

describe("스웜 런의 PR 탭(MIN-262)", () => {
  const first = pr(ready);
  const second = pr(ready, {
    displayId: "#43",
    url: "https://code.example.com/acme/web/pull/43",
    title: "Add logout",
  });
  const swarmRun: HomeRun = {
    ...run(first),
    kind: "swarm",
    teamPullRequests: [first, second].map((pullRequest) => ({
      url: pullRequest.url,
      displayId: pullRequest.displayId,
      readError: null,
      pullRequest,
    })),
  };
  const blocks = () => [...container.querySelectorAll("[data-team-pr]")];

  it("PR이 둘이면 블록 둘을 위에서 아래로 그리고 저마다 상태와 머지 버튼이 있다", async () => {
    await renderRun(swarmRun);
    expect(blocks().map((block) => block.textContent)).toEqual([
      expect.stringContaining("Add login"),
      expect.stringContaining("Add logout"),
    ]);
    for (const block of blocks()) {
      expect(block.textContent).toContain(p.status.ready);
      expect(block.querySelectorAll("[data-merge-button]")).toHaveLength(1);
    }
  });

  it("머지 버튼은 누른 블록의 PR 주소를 보낸다", async () => {
    const onMerge = vi.fn<MergeHandler>(() => Promise.resolve({ ok: true, replayed: false }));
    await renderRun(swarmRun, onMerge);
    const button = blocks()[1]?.querySelector<HTMLButtonElement>('button[data-variant="merge"]');
    await settle(() => button?.click());
    expect(onMerge).toHaveBeenCalledExactlyOnceWith("run-1", "merge", "head-sha", second.url);
  });

  it("읽지 못한 PR은 링크와 못 읽었다는 글만 보여 준다", async () => {
    const url = "https://code.example.com/acme/web/pull/44";
    await renderRun({
      ...swarmRun,
      teamPullRequests: [{ url, displayId: "#44", readError: "no-access", pullRequest: null }],
    });
    expect(blocks()).toHaveLength(1);
    expect(blocks()[0]?.querySelector("a")?.getAttribute("href")).toBe(url);
    expect(blocks()[0]?.textContent).toContain(p.unread);
    expect(container.querySelector("[data-merge-button]")).toBeNull();
  });

  it("에이전트 런은 지금처럼 블록 없이 PR 하나를 그린다", async () => {
    await render(first);
    expect(blocks()).toHaveLength(0);
    expect(container.querySelectorAll("[data-merge-button]")).toHaveLength(1);
  });
});
