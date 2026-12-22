import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  AdapterRegistry,
  toAgentId,
  toCodeHostKind,
  toLabelId,
  toRunnerId,
  toRunnerKind,
  toRunnerProjectId,
  toTicketKey,
  toTrackerProjectId,
  toTrackerStateId,
  toPullRequestId,
} from "@ganger/core";
import type { RunId, TicketKey } from "@ganger/core";
import { FakeTracker } from "@ganger/core/testing";
import {
  SecretBox,
  assignRun,
  changeRunState,
  listRuns,
  migrate,
  openDatabase,
  recordProviderUsage,
  recordRunRelations,
  recordRunnerCheck,
  replaceMapping,
  saveAutoAssignLabel,
  saveCodeHostConnection,
  saveRunner,
  saveTrackerConnection,
  saveWorkspace,
  saveWorkspaceTrackerProject,
  toCodeHostConnectionId,
  toWorkspaceId,
  updateRunRecords,
} from "@ganger/db";
import type { Database } from "@ganger/db";
import { chromium } from "playwright-core";
import type { Browser, BrowserContext, Locator, Page } from "playwright-core";
import type { Plugin, ViteDevServer } from "vite";
import { afterAll, beforeAll, beforeEach, describe, expect, it, onTestFailed } from "vitest";
import shellJson from "../../apps/web/messages/ko/shell.json" with { type: "json" };
import tickets from "../../apps/web/messages/ko/tickets.json" with { type: "json" };
import { connection, fakeKind, trackerProject, workspaceId } from "./browser/fixtures.js";
import { startWebServer } from "./web-server.js";

const fakeGhModule = fileURLToPath(new URL("./browser/fake-gh.ts", import.meta.url));
const webRoot = fileURLToPath(new URL("../../apps/web", import.meta.url));
const adaptersModule = join(webRoot, "src/server/adapters.ts");
const resultsDir = fileURLToPath(new URL("../test-results", import.meta.url));

const runnerId = toRunnerId("runner-a");
const runnerProject = toRunnerProjectId("fake:acme/web");
const apiRepo = toRunnerProjectId("fake:acme/api");
const apiLabel = toLabelId("label-api");
const labeledTicket = 3;
const agent = toAgentId("claude");
const opsWorkspace = toWorkspaceId("ws-ops");
const opsProject = toTrackerProjectId("tp-ops");
const opsRepo = toRunnerProjectId("fake:acme/ops");
const opsTicketCount = 3;
const encryptionKey = new Uint8Array(32).fill(7);
const trackerReadLimit = 1000;
const registryKey = "__gangerE2eTicketsRegistry";
const secretBoxKey = "__gangerE2eTicketsSecretBox";
const virtualAdapters = "\0e2e-tickets-adapters";

let dir: string;
let db: Database;
let web: ViteDevServer;
let baseUrl: string;
let browser: Browser;
let page: Page;
let tracker: FakeTracker;
const fakeAdapters: Plugin = {
  name: "e2e-tickets-adapters",
  enforce: "pre",
  async resolveId(source, importer, options) {
    if (importer === undefined || !source.endsWith("/adapters")) return null;
    const resolved = await this.resolve(source, importer, { ...options, skipSelf: true });
    return resolved?.id === adaptersModule ? virtualAdapters : null;
  },
  load(id) {
    if (id !== virtualAdapters) return null;
    return [
      `export function getAdapterRegistry() { return globalThis[${JSON.stringify(registryKey)}]; }`,
      `export function getSecretBox() { return globalThis[${JSON.stringify(secretBoxKey)}]; }`,
      `export { getGitHubAuth } from ${JSON.stringify(fakeGhModule)};`,
    ].join("\n");
  },
};

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "ganger-tickets-"));
  const dbPath = join(dir, "ganger.db");
  db = openDatabase(dbPath);
  migrate(db);
  seed(db);

  tracker = new FakeTracker(fakeKind);
  for (let i = 1; i <= trackerReadLimit + 1; i += 1) {
    tracker.addTicket({
      key: toTicketKey(`ACME-${i}`),
      title: `Ticket number ${i}`,
      body: "",
      url: `https://tracker.example.com/ACME-${i}`,
      labels: i === labeledTicket ? [{ id: apiLabel, name: "api" }] : [],
      project: { id: trackerProject, name: "Web" },
      state: { id: toTrackerStateId("todo"), name: "Todo", category: "unstarted" },
      updatedAt: new Date(Date.UTC(2026, 10, 17) - i * 60_000),
    });
  }
  for (let i = 1; i <= opsTicketCount; i += 1) {
    tracker.addTicket({
      key: toTicketKey(`OPS-${i}`),
      title: `Ops ticket ${i}`,
      body: "",
      url: `https://tracker.example.com/OPS-${i}`,
      labels: [],
      project: { id: opsProject, name: "Ops" },
      state: { id: toTrackerStateId("todo"), name: "Todo", category: "unstarted" },
      updatedAt: new Date(Date.UTC(2026, 10, 17) - i * 60_000),
    });
  }
  Object.assign(globalThis, {
    [registryKey]: new AdapterRegistry().registerTracker({
      kind: fakeKind,
      create: () => tracker,
    }),
    [secretBoxKey]: new SecretBox(encryptionKey),
  });

  process.env["DATABASE_PATH"] = dbPath;
  process.env["ENCRYPTION_KEY"] = Buffer.from(encryptionKey).toString("base64");
  ({ server: web, baseUrl } = await startWebServer({
    plugins: [fakeAdapters],
    cacheDir: join(dir, "vite-cache"),
  }));

  browser = await chromium.launch({ channel: "chrome" });
}, 120_000);

afterAll(async () => {
  await browser?.close();
  await web?.close();
  db?.$client.close();
  delete process.env["DATABASE_PATH"];
  delete process.env["ENCRYPTION_KEY"];
  Reflect.deleteProperty(globalThis, registryKey);
  Reflect.deleteProperty(globalThis, secretBoxKey);
  if (dir !== undefined) rmSync(dir, { recursive: true, force: true });
});

beforeEach(async (context) => {
  const browserContext: BrowserContext = await browser.newContext({
    baseURL: baseUrl,
    locale: "ko-KR",
    timezoneId: "UTC",
    viewport: { width: 1280, height: 720 },
  });
  page = await browserContext.newPage();
  page.setDefaultTimeout(30_000);
  const current = page;
  onTestFailed(async () => {
    mkdirSync(resultsDir, { recursive: true });
    const name = context.task.name.replace(/[^\p{L}\p{N}_-]+/gu, "-");
    await current.screenshot({ path: join(resultsDir, `${name}.png`), fullPage: true });
  });
});

describe("Tickets 목록 규모(브라우저, 0054)", () => {
  it("1000행 목록에서 화면에 보이는 행 근처만 그리고, 잘린 트래커 프로젝트를 알린다", async () => {
    await page.goto(`/tickets?ws=${workspaceId}`);
    await hydrated(page);
    await page.getByText(truncatedNotice("Web", "1,000"), { exact: true }).waitFor();
    const allTab = page.getByRole("tab", { name: tickets.filter.all });
    expect(await allTab.textContent()).toContain(String(trackerReadLimit));

    const list = page.getByRole("list", { name: tickets.listLabel });
    const options = list.getByRole("listitem");
    await options.first().waitFor();
    const viewportHeight = page.viewportSize()?.height ?? 0;
    const rowPitch = 54;
    const visibleRows = Math.ceil(viewportHeight / rowPitch);
    const mostRenderedRows = visibleRows + 2 * 6 + 1;
    await expect.poll(() => options.count()).toBeLessThanOrEqual(mostRenderedRows);
    expect(await options.count()).toBeGreaterThanOrEqual(5);
    await options.first().hover();
    await page.mouse.wheel(0, trackerReadLimit * rowPitch);
    await list
      .getByRole("button", { name: `ACME-${trackerReadLimit} Ticket number ${trackerReadLimit}` })
      .waitFor();
    expect(await options.count()).toBeLessThanOrEqual(mostRenderedRows);
    expect(await list.getByRole("button", { name: `ACME-${trackerReadLimit + 1} ` }).count()).toBe(
      0,
    );
  });

  it("화살표로 그리지 않은 행까지 옮겨 갈 수 있다", async () => {
    await page.goto(`/tickets?ws=${workspaceId}`);
    await hydrated(page);
    const list = page.getByRole("list", { name: tickets.listLabel });
    await list.getByRole("button", { name: "ACME-1 Ticket number 1", exact: true }).click();
    for (let i = 0; i < 40; i += 1) {
      await page.keyboard.press("ArrowDown");
      await page.waitForTimeout(50);
    }
    await expect
      .poll(() => page.locator(":focus").getAttribute("data-issue-select"))
      .not.toBeNull();
    await expect.poll(focused).toBe("Ticket number 41");
  });
});

describe("Tickets 머리·필터·검색(브라우저, 0070)", () => {
  it("목록만 스크롤되고 머리·필터·열 이름은 제자리에 있다", async () => {
    await page.goto(`/tickets?ws=${workspaceId}`);
    await hydrated(page);
    const heading = page.getByRole("heading", { level: 1, name: tickets.title });
    const tabs = page.getByRole("tablist", { name: tickets.filter.label });
    const columnHead = page.getByText(tickets.columns.lastRun, { exact: true }).first();
    const list = page.getByRole("list", { name: tickets.listLabel });
    await list.getByRole("listitem").first().waitFor();
    const before = await Promise.all([heading, tabs, columnHead].map((l) => top(l)));
    const scroller = page.locator("[data-more-below]");
    expect(await scroller.getAttribute("data-more-below")).toBe("true");

    await list.getByRole("listitem").first().hover();
    await page.mouse.wheel(0, 54 * 20);
    await expect.poll(() => scroller.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
    expect(await Promise.all([heading, tabs, columnHead].map((l) => top(l)))).toEqual(before);
    expect(await page.evaluate(() => document.scrollingElement?.scrollTop ?? 0)).toBe(0);
    expect(
      await page.evaluate(() =>
        [...document.querySelectorAll("*")]
          .filter((el) => !el.hasAttribute("data-more-below"))
          .some((el) => el.scrollTop > 0),
      ),
    ).toBe(false);

    await scroller.evaluate((el) => el.scrollTo({ top: el.scrollHeight }));
    await expect.poll(() => scroller.getAttribute("data-more-below")).toBe("false");
  });

  it("필터를 고르면 주소에 남고 그 필터의 티켓만 보인다", async () => {
    await page.goto(`/tickets?ws=${workspaceId}`);
    await hydrated(page);
    const tab = page.getByRole("tab", { name: tickets.filter.done });
    expect(await tab.textContent()).toBe(`${tickets.filter.done}0`);
    await tab.click();
    await expect.poll(() => new URL(page.url()).searchParams.get("f")).toBe("done");
    await page.getByText(tickets.empty, { exact: true }).waitFor();
    await page.getByRole("tab", { name: tickets.filter.assignable }).click();
    await page
      .getByRole("list", { name: tickets.listLabel })
      .getByRole("listitem")
      .first()
      .waitFor();
  });

  it("키나 제목으로 찾으면 맞는 티켓만 남는다", async () => {
    await page.goto(`/tickets?ws=${workspaceId}`);
    await hydrated(page);
    const search = page.getByRole("searchbox", { name: tickets.search.label });
    await search.fill("number 1000");
    const options = page.getByRole("list", { name: tickets.listLabel }).getByRole("listitem");
    await expect.poll(() => options.count()).toBe(1);
    expect(await options.first().textContent()).toContain("ACME-1000Ticket number 1000");
    await search.fill("acme-99");
    await expect.poll(() => options.count()).toBe(11);
    await search.fill("없는 티켓");
    await page.getByText(fill(tickets.noMatch, { query: "없는 티켓" }), { exact: true }).waitFor();
  });
});

describe("Tickets 상위 이슈 보기(브라우저, 0171)", () => {
  const parentKey = "ACME-500";
  const childKeys = ["ACME-501", "ACME-502"].map((key) => toTicketKey(key));

  async function reread(): Promise<void> {
    await page.getByRole("button", { name: tickets.reread.action }).click();
    await page.getByRole("button", { name: tickets.reread.action }).waitFor();
    await page.waitForLoadState("networkidle");
  }

  function setParent(hasParent: boolean): void {
    for (const key of childKeys) {
      const child = tracker.tickets.get(key);
      if (child === undefined) throw new Error(`no ${key}`);
      const { ancestors: _previous, ...plain } = child;
      tracker.tickets.set(
        key,
        hasParent
          ? {
              ...plain,
              ancestors: [
                {
                  id: "issue-500",
                  key: toTicketKey(parentKey),
                  title: "Ticket number 500",
                  url: "https://tracker.example.com/ACME-500",
                  state: { name: "Todo", category: "unstarted" },
                },
              ],
            }
          : plain,
      );
    }
  }

  it("보기를 바꿔도 거르기와 찾는 말이 남고, 펼치기 버튼과 좁은 화면의 런 줄이 동작한다", async () => {
    setParent(true);
    try {
      await page.goto(`/tickets?ws=${workspaceId}&f=assignable`);
      await hydrated(page);
      await reread();
      const list = page.getByRole("list", { name: tickets.listLabel });
      const child = list.getByRole("button", { name: "ACME-501 Ticket number 501" });
      await child.waitFor();

      const scroller = page.locator("[data-more-below]");
      await scroller.evaluate((el) => el.scrollTo({ top: 52 * 54 }));
      await list.getByRole("button", { name: "ACME-55 Ticket number 55", exact: true }).click();
      await scroller.evaluate((el) => el.scrollTo({ top: 0 }));
      await expect.poll(() => scroller.evaluate((el) => el.scrollTop)).toBe(0);
      await list
        .getByRole("button", { name: fill(tickets.group.collapse, { key: parentKey }) })
        .click();
      await child.waitFor({ state: "detached" });
      expect(await scroller.evaluate((el) => el.scrollTop)).toBe(0);
      await list
        .getByRole("button", { name: fill(tickets.group.expand, { key: parentKey }) })
        .click();
      await child.waitFor();

      await child.click();
      await list
        .getByRole("button", { name: fill(tickets.group.collapse, { key: parentKey }) })
        .click();
      await child.waitFor({ state: "detached" });
      await list.getByRole("button", { name: "ACME-1 Ticket number 1", exact: true }).focus();
      await page.keyboard.press("ArrowDown");
      await expect.poll(focused).toBe("Ticket number 2");
      await list
        .getByRole("button", { name: fill(tickets.group.expand, { key: parentKey }) })
        .click();
      await child.waitFor();

      const search = page.getByRole("searchbox", { name: tickets.search.label });
      await search.fill("number 501");
      await child.waitFor();
      await list
        .getByRole("button", { name: fill(tickets.group.collapse, { key: parentKey }) })
        .click();
      await child.waitFor({ state: "detached" });
      await list
        .getByRole("button", { name: fill(tickets.group.expand, { key: parentKey }) })
        .click();
      await child.waitFor();
      await page.getByRole("button", { name: tickets.view.flat }).click();
      await expect.poll(() => new URL(page.url()).searchParams.get("view")).toBe("flat");
      expect(new URL(page.url()).searchParams.get("f")).toBe("assignable");
      expect(await search.inputValue()).toBe("number 501");
      await list.getByText(`↳ ${parentKey} Ticket number 500`).first().waitFor();

      await page.getByRole("button", { name: tickets.view.grouped }).click();
      await expect.poll(() => new URL(page.url()).searchParams.has("view")).toBe(false);
      expect(await search.inputValue()).toBe("number 501");

      const row = list.getByRole("listitem").filter({ hasText: "ACME-501" });
      await expect.poll(() => row.locator("[data-run-cell]").isVisible()).toBe(true);
      await page.setViewportSize({ width: 420, height: 720 });
      await expect.poll(() => row.locator("[data-run-cell]").isVisible()).toBe(false);
      await expect.poll(() => row.locator("[data-run-below]").isVisible()).toBe(true);
      await page.setViewportSize({ width: 1280, height: 720 });
    } finally {
      setParent(false);
      await reread();
    }
  });

  it("펼치고 접으면 움직이고, 도중에 다시 누르면 되돌아가며 선택 줄을 지킨다(0175)", async () => {
    setParent(true);
    try {
      await page.goto(`/tickets?ws=${workspaceId}&f=assignable`);
      await hydrated(page);
      await reread();
      const list = page.getByRole("list", { name: tickets.listLabel });
      const child = list.getByRole("button", { name: "ACME-501 Ticket number 501" });
      await child.waitFor();
      const moving = page.locator("[data-issue-group-moving]");
      expect(await moving.count()).toBe(0);

      await child.click();
      await expect.poll(() => child.getAttribute("aria-current")).toBe("true");
      const toggle = list
        .getByRole("listitem")
        .filter({ hasText: parentKey })
        .locator("button[aria-expanded]");
      expect(await toggle.getAttribute("aria-expanded")).toBe("true");

      const seen = await toggle.evaluate(async (button) => {
        const body = () => document.querySelector("[data-issue-group-moving]");
        const heightTransitions = (element: Element | null) =>
          element
            ?.getAnimations()
            .filter(
              (animation) =>
                animation instanceof CSSTransition &&
                animation.transitionProperty === "grid-template-rows",
            ) ?? [];
        const clipHeight = (element: Element | null) =>
          element?.firstElementChild?.getBoundingClientRect().height ?? 0;
        if (!(button instanceof HTMLElement)) throw new Error("no button");
        const fullHeight = clipHeight(document.querySelector("[data-issue-group-body]"));
        button.click();
        await Promise.resolve();
        const closingBody = body();
        const closingTransitions = heightTransitions(closingBody);
        const closing = {
          phase: closingBody?.getAttribute("data-issue-group-moving"),
          expanded: button.getAttribute("aria-expanded"),
          transitions: closingTransitions.length,
        };
        for (const transition of closingTransitions) {
          transition.pause();
          transition.currentTime = 40;
        }
        const heightAtTurn = clipHeight(closingBody);
        button.click();
        await Promise.resolve();
        const openingBody = body();
        const openingTransitions = heightTransitions(openingBody);
        const heightAfterTurn = clipHeight(openingBody);
        return {
          closing,
          opening: {
            phase: openingBody?.getAttribute("data-issue-group-moving"),
            expanded: button.getAttribute("aria-expanded"),
            transitions: openingTransitions.length,
            sameBody: openingBody === closingBody,
          },
          turnedInPlace:
            heightAtTurn > 0 &&
            heightAtTurn < fullHeight &&
            Math.abs(heightAfterTurn - heightAtTurn) < 1,
        };
      });
      expect(seen.closing).toEqual({ phase: "closing", expanded: "false", transitions: 1 });
      expect(seen.opening).toEqual({
        phase: "opening",
        expanded: "true",
        transitions: 1,
        sameBody: true,
      });
      expect(seen.turnedInPlace).toBe(true);
      await expect.poll(() => moving.count()).toBe(0);
      await child.waitFor();
      expect(await child.getAttribute("aria-current")).toBe("true");

      await toggle.press("Enter");
      await expect.poll(() => toggle.getAttribute("aria-expanded")).toBe("false");
      await child.waitFor({ state: "detached" });
      await expect.poll(() => moving.count()).toBe(0);
      await toggle.press("Enter");
      await child.waitFor();
      await expect.poll(() => moving.count()).toBe(0);
      expect(await child.getAttribute("aria-current")).toBe("true");
      await expect.poll(() => child.isVisible()).toBe(true);

      await page.getByRole("searchbox", { name: tickets.search.label }).fill("number 501");
      await child.waitFor();
      expect(await moving.count()).toBe(0);
      await page.getByRole("searchbox", { name: tickets.search.label }).fill("");
      await child.waitFor();
      await expect.poll(() => toggle.getAttribute("aria-expanded")).toBe("true");

      const narrowedMidMotion = await toggle.evaluate(async (button) => {
        const search = document.querySelector('input[type="search"]');
        if (!(button instanceof HTMLElement) || !(search instanceof HTMLInputElement))
          throw new Error("no controls");
        const movingCount = () => document.querySelectorAll("[data-issue-group-moving]").length;
        button.click();
        await Promise.resolve();
        const beforeNarrowing = movingCount();
        Reflect.set(HTMLInputElement.prototype, "value", "number 501", search);
        search.dispatchEvent(new Event("input", { bubbles: true }));
        await Promise.resolve();
        const afterNarrowing = movingCount();
        await new Promise((resolve) => setTimeout(resolve, 500));
        return { beforeNarrowing, afterNarrowing, afterTimers: movingCount() };
      });
      expect(narrowedMidMotion).toEqual({ beforeNarrowing: 1, afterNarrowing: 0, afterTimers: 0 });
      await child.waitFor();
      await page.getByRole("searchbox", { name: tickets.search.label }).fill("");
      await child.waitFor();
      await expect.poll(() => toggle.getAttribute("aria-expanded")).toBe("true");

      await page.emulateMedia({ reducedMotion: "reduce" });
      const reduced = await toggle.evaluate(async (button) => {
        if (!(button instanceof HTMLElement)) throw new Error("no button");
        button.click();
        await Promise.resolve();
        return {
          moving: document.querySelectorAll("[data-issue-group-moving]").length,
          expanded: button.getAttribute("aria-expanded"),
        };
      });
      expect(reduced).toEqual({ moving: 0, expanded: "false" });
      await child.waitFor({ state: "detached" });
    } finally {
      await page.emulateMedia({ reducedMotion: "no-preference" });
      setParent(false);
      await reread();
    }
  });

  it("선행 티켓이 취소된 하위 티켓은 체크되지 않은 채 남아 할당되지 않는다(0176)", async () => {
    const blockedKey = toTicketKey("ACME-801");
    const freeKey = toTicketKey("ACME-802");
    const originals = [blockedKey, freeKey].map((key) => {
      const original = tracker.tickets.get(key);
      if (original === undefined) throw new Error(`no ${key}`);
      tracker.tickets.set(key, {
        ...original,
        ancestors: [
          {
            id: "issue-800",
            key: toTicketKey("ACME-800"),
            title: "Ticket number 800",
            url: "https://tracker.example.com/ACME-800",
            state: { name: "Todo", category: "unstarted" },
          },
        ],
      });
      return { key, original };
    });
    tracker.relations.set(blockedKey, {
      priority: "none",
      blockers: [
        {
          key: toTicketKey("ACME-700"),
          title: "Ticket number 700",
          state: { id: toTrackerStateId("canceled"), name: "Canceled", category: "canceled" },
        },
      ],
    });
    try {
      await page.goto(`/tickets?ws=${workspaceId}`);
      await hydrated(page);
      await reread();
      const list = page.getByRole("list", { name: tickets.listLabel });
      await list.getByRole("button", { name: "하위 2개 할당, ACME-800" }).click();

      const dialog = page.getByRole("dialog", { name: tickets.bulkAssign.title });
      await dialog.getByText("ACME-700 · Canceled").waitFor();
      const choices = dialog.getByRole("group", { name: tickets.bulkAssign.listLabel });
      await expect.poll(() => choices.getByRole("checkbox", { checked: true }).count()).toBe(1);
      await dialog.getByRole("button", { name: "1개 할당하기" }).click();

      await dialog.waitFor({ state: "hidden" });
      expect(listRuns(db, { ticket: { connection, key: blockedKey } })).toEqual([]);
      expect(
        listRuns(db, { ticket: { connection, key: freeKey } }).map((run) => run.state),
      ).toEqual(["queued"]);
    } finally {
      tracker.relations.delete(blockedKey);
      for (const run of listRuns(db, { ticket: { connection, key: freeKey } })) {
        if (run.state !== "ended") endCanceled(run.id, new Date());
      }
      for (const { key, original } of originals) tracker.tickets.set(key, original);
      await page.goto(`/tickets?ws=${workspaceId}`);
      await hydrated(page);
      await reread();
    }
  });

  it("관계도에서 앞 티켓 체크를 풀면 뒤 티켓 상자가 빨간 테두리가 된다(0182)", async () => {
    const firstKey = toTicketKey("ACME-811");
    const nextKey = toTicketKey("ACME-812");
    const originals = [firstKey, nextKey].map((key) => {
      const original = tracker.tickets.get(key);
      if (original === undefined) throw new Error(`no ${key}`);
      tracker.tickets.set(key, {
        ...original,
        ancestors: [
          {
            id: "issue-810",
            key: toTicketKey("ACME-810"),
            title: "Ticket number 810",
            url: "https://tracker.example.com/ACME-810",
            state: { name: "Todo", category: "unstarted" },
          },
        ],
      });
      return { key, original };
    });
    tracker.relations.set(nextKey, {
      priority: "none",
      blockers: [
        {
          key: firstKey,
          title: "Ticket number 811",
          state: { id: toTrackerStateId("todo"), name: "Todo", category: "unstarted" },
        },
      ],
    });
    try {
      await page.goto(`/tickets?ws=${workspaceId}`);
      await hydrated(page);
      await reread();
      const list = page.getByRole("list", { name: tickets.listLabel });
      await list.getByRole("button", { name: "하위 2개 할당, ACME-810" }).click();

      const dialog = page.getByRole("dialog", { name: tickets.bulkAssign.title });
      const choices = dialog.getByRole("group", { name: tickets.bulkAssign.listLabel });
      const nextNode = choices.locator("[data-graph-node]").filter({ hasText: "ACME-812" });
      await nextNode.waitFor();
      expect(await nextNode.getAttribute("data-tone")).toBe("default");

      await choices.getByRole("checkbox", { name: /ACME-811/ }).click();

      await expect.poll(() => nextNode.getAttribute("data-tone")).toBe("problem");
      expect(await nextNode.getByRole("checkbox").getAttribute("aria-checked")).toBe("true");
      await dialog.getByText(tickets.bulkAssign.legend).waitFor();
      await dialog.getByRole("button", { name: tickets.bulkAssign.close }).click();
      await dialog.waitFor({ state: "hidden" });
    } finally {
      tracker.relations.delete(nextKey);
      for (const { key, original } of originals) tracker.tickets.set(key, original);
      await page.goto(`/tickets?ws=${workspaceId}`);
      await hydrated(page);
      await reread();
    }
  });
});

describe("Tickets 수동 할당(브라우저, 0054)", () => {
  it("저장소 라벨이 붙은 티켓은 그 저장소를 골라 둔 채 창이 열리고, 줄을 펼쳐 바꾼 뒤 할당하면 그 저장소로 런이 생긴다(0115, GAN-66)", async () => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`/tickets?ws=${workspaceId}`);
    await hydrated(page);
    const key = `ACME-${labeledTicket}`;
    await page
      .getByRole("list", { name: tickets.listLabel })
      .getByRole("button", { name: `${key} Ticket number ${labeledTicket}` })
      .click();
    const panel = page.getByRole("region", { name: tickets.panel.label });
    const open = async () => {
      await panel.getByRole("button", { name: tickets.panel.assign }).click();
      await settled(dialog);
    };
    const dialog = page.getByRole("dialog", { name: fill(tickets.assign.title, { key }) });
    const row = (label: string) => dialog.getByRole("button", { name: new RegExp(`^${label}`) });
    const repoRow = row(tickets.assign.project);
    const runnerRow = row(tickets.assign.runner);
    const agentRow = row(tickets.assign.agent);
    const repos = dialog.getByRole("radiogroup", { name: tickets.assign.project });
    await open();

    expect(await repoRow.textContent()).toContain("acme/api");
    expect(await repoRow.textContent()).toContain(fill(tickets.assign.repoLabel, { label: "api" }));
    for (const r of [repoRow, runnerRow, agentRow]) {
      expect(await r.getAttribute("aria-expanded")).toBe("false");
    }

    const before = await topOf(dialog);
    const tops = await dialog.evaluate(async (node) => {
      const head = [...node.querySelectorAll("button[aria-expanded]")][0];
      if (!(head instanceof HTMLElement)) return [];
      head.click();
      const seen: number[] = [];
      for (let frame = 0; frame < 20; frame += 1) {
        await new Promise(requestAnimationFrame);
        seen.push(node.getBoundingClientRect().top);
      }
      return seen;
    });
    expect(tops.length).toBeGreaterThan(0);
    expect(new Set(tops.map((top) => Math.round(top)))).toEqual(new Set([Math.round(before)]));
    expect(await repoRow.getAttribute("aria-expanded")).toBe("true");
    expect(
      await repos.getByRole("radio", { name: /^acme\/api/ }).getAttribute("aria-checked"),
    ).toBe("true");
    await settled(dialog);
    expect(await topOf(dialog)).toBe(before);

    await repos.getByRole("radio", { name: /^acme\/web/ }).click();
    expect(await repoRow.getAttribute("aria-expanded")).toBe("false");
    expect(await repoRow.textContent()).toContain("acme/web");

    await runnerRow.click();
    expect(await runnerRow.getAttribute("aria-expanded")).toBe("true");
    await agentRow.click();
    expect(await runnerRow.getAttribute("aria-expanded")).toBe("false");
    expect(await agentRow.getAttribute("aria-expanded")).toBe("true");
    await agentRow.click();
    expect(await agentRow.getAttribute("aria-expanded")).toBe("false");

    await runnerRow.click();
    await agentRow.focus();
    await page.keyboard.press("Escape");
    expect(await runnerRow.getAttribute("aria-expanded")).toBe("false");
    expect(await dialog.isVisible()).toBe(true);

    await repoRow.focus();
    await page.keyboard.press("Enter");
    await expect.poll(() => focusedRadio(page)).toEqual({ name: "acme/web", checked: "true" });
    await page.keyboard.press("ArrowDown");
    await expect.poll(() => focusedRadio(page)).toEqual({ name: "acme/api", checked: "false" });
    await page.keyboard.press("Enter");
    expect(await repoRow.getAttribute("aria-expanded")).toBe("false");
    expect(await repoRow.evaluate((node) => node === document.activeElement)).toBe(true);
    expect(await repoRow.textContent()).toContain("acme/api");

    await page.keyboard.press("Enter");
    expect(await repoRow.getAttribute("aria-expanded")).toBe("true");
    await page.keyboard.press("Escape");
    expect(await repoRow.getAttribute("aria-expanded")).toBe("false");
    expect(await repoRow.evaluate((node) => node === document.activeElement)).toBe(true);
    expect(await dialog.isVisible()).toBe(true);
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });

    await page.setViewportSize({ width: 320, height: 568 });
    await open();
    await repoRow.click();
    await settled(dialog);
    const submit = dialog.getByRole("button", { name: tickets.assign.submit });
    const box = await submit.boundingBox();
    const title = await dialog.getByRole("heading").first().boundingBox();
    expect(box !== null && box.y >= 0 && box.y + box.height <= 568).toBe(true);
    expect(title !== null && title.y >= 0).toBe(true);
    await submit.focus();
    await page.keyboard.press("Tab");
    const wrapped = await page.evaluate(() => {
      const rect = document.activeElement?.getBoundingClientRect();
      return rect === undefined ? null : { top: rect.top, bottom: rect.bottom };
    });
    expect(wrapped !== null && wrapped.top >= 0 && wrapped.bottom <= 568).toBe(true);

    await submit.click();
    await dialog.waitFor({ state: "hidden" });
    await expect
      .poll(() =>
        listRuns(db, { ticket: { connection, key: toTicketKey(key) } }).map((r) => r.runnerProject),
      )
      .toEqual([apiRepo]);
  });

  it("관계 행은 그 티켓을 고르고 제목으로 포커스를 옮기고, 런 행은 런 상세로, 모두 보기는 Runs로 간다(0164, 0181)", async () => {
    const waiter = toTicketKey("ACME-900");
    const blockerKey = toTicketKey("ACME-901");
    const manyRuns = toTicketKey("ACME-902");
    const waiting = assignQueued(waiter);
    recordRunRelations(
      db,
      waiting,
      {
        priority: "high",
        blockers: [
          {
            key: blockerKey,
            title: "Ticket number 901",
            state: { id: toTrackerStateId("todo"), name: "Todo", category: "unstarted" },
          },
        ],
        inCycle: new Set(),
      },
      new Date(),
    );
    const minuteOf = (minute: number) => new Date(Date.UTC(2026, 10, 17) + minute * 60_000);
    let newest = assignQueued(manyRuns, minuteOf(0));
    for (let i = 1; i < 6; i += 1) {
      endCanceled(newest, minuteOf(i));
      newest = assignQueued(manyRuns, minuteOf(i));
    }
    endCanceled(newest, minuteOf(6));

    const panel = page.getByRole("region", { name: tickets.panel.label });
    await page.goto(ticketUrl(waiter));
    await hydrated(page);
    await panel
      .getByRole("group", { name: tickets.panel.blockers })
      .getByRole("button", { name: /ACME-901/ })
      .click();
    await panel.getByRole("heading", { name: "Ticket number 901", exact: true }).waitFor();
    await expect.poll(focused).toBe("Ticket number 901");
    expect(new URL(page.url()).searchParams.get("sel")).toContain("ACME-901");
    await panel
      .getByRole("group", { name: tickets.panel.waiting })
      .getByRole("button", { name: /ACME-900.*Queued/ })
      .waitFor();

    await page.goto(ticketUrl(manyRuns));
    await hydrated(page);
    const runs = panel.getByRole("region", { name: tickets.panel.runs, exact: true });
    await expect.poll(() => runs.getByRole("listitem").count()).toBe(5);
    await runs
      .getByRole("button", { name: /Canceled/ })
      .first()
      .click();
    await page.waitForURL((url) => url.pathname === `/runs/${newest}`);
    expect(new URL(page.url()).searchParams.get("ws")).toBe(workspaceId);

    await page.goto(ticketUrl(manyRuns));
    await hydrated(page);
    await runs.getByRole("button", { name: tickets.panel.runsAll }).click();
    await page.waitForURL((url) => url.pathname === "/runs");
    expect(new URL(page.url()).searchParams.get("project")).toContain(trackerProject);
  });
});

describe("Tickets 전체 보기의 Workspace 탭(브라우저, GAN-30)", () => {
  const tabs = () => page.getByRole("tablist", { name: shellJson.workspace.pick });
  const list = () => page.getByRole("list", { name: tickets.listLabel });
  const inParam = () => new URL(page.url()).searchParams.get("in");
  const switcherAll = () =>
    page.getByRole("button", {
      name: fill(shellJson.workspace.switch, { workspace: shellJson.workspace.all }),
    });
  const acmeRow = () => list().getByRole("button", { name: "ACME-1 Ticket number 1", exact: true });
  const opsRow = () => list().getByRole("button", { name: "OPS-1 Ops ticket 1", exact: true });

  async function openAll(path = "/tickets?ws=all"): Promise<void> {
    await page.goto(path);
    await hydrated(page);
  }

  it("기억 없이 열면 사이드바는 전체이고 첫 Workspace 탭과 그 티켓이 보인다", async () => {
    await openAll();
    await switcherAll().waitFor();
    const tab = tabs().getByRole("tab", { name: /^Acme/ });
    await expect.poll(() => tab.getAttribute("aria-selected")).toBe("true");
    expect(
      (await tabs().getByRole("tab").allInnerTexts()).map((tab) => tab.replace(/\d+$/, "").trim()),
    ).toEqual(["Acme", "Ops"]);
    await acmeRow().waitFor();
    expect(await opsRow().count()).toBe(0);
    await expect.poll(inParam).toBe(workspaceId);
  });

  it("둘째 탭을 누르면 주소에 남고, 새로고침해도 남고, 뒤로 가면 첫 탭이다", async () => {
    await openAll();
    await expect.poll(inParam).toBe(workspaceId);
    await tabs().getByRole("tab", { name: /^Ops/ }).click();
    await expect.poll(inParam).toBe(opsWorkspace);
    expect(new URL(page.url()).searchParams.get("ws")).toBe("all");
    await opsRow().waitFor();
    expect(await acmeRow().count()).toBe(0);
    await switcherAll().waitFor();

    await page.reload();
    await hydrated(page);
    await opsRow().waitFor();
    expect(await tabs().getByRole("tab", { name: /^Ops/ }).getAttribute("aria-selected")).toBe(
      "true",
    );

    await page.goBack();
    await expect.poll(inParam).toBe(workspaceId);
    await acmeRow().waitFor();
    await switcherAll().waitFor();
  });

  it("고른 탭을 기억해 in 없이 다시 와도 그 탭을 열고, 없는 in 은 무시한다", async () => {
    await openAll(`/tickets?ws=all&in=ws-gone`);
    await expect.poll(inParam).toBe(workspaceId);
    await acmeRow().waitFor();

    await tabs().getByRole("tab", { name: /^Ops/ }).click();
    await opsRow().waitFor();
    await page.goto("/?ws=all");
    await hydrated(page);
    await openAll();
    await expect.poll(inParam).toBe(opsWorkspace);
    await opsRow().waitFor();

    await openAll(`/tickets?ws=all&in=ws-gone`);
    await expect.poll(inParam).toBe(opsWorkspace);
    await opsRow().waitFor();
  });

  it("탭은 화살표로 옮겨 고르고, 바꾼 뒤에도 포커스가 탭에 남는다", async () => {
    await openAll(`/tickets?ws=all&in=${workspaceId}`);
    await acmeRow().waitFor();
    await tabs().getByRole("tab", { name: /^Acme/ }).focus();
    const focusedTab = () =>
      page.evaluate(() =>
        document.activeElement?.getAttribute("role") === "tab"
          ? (document.activeElement.textContent ?? "")
          : null,
      );
    await page.keyboard.press("ArrowRight");
    await expect.poll(inParam).toBe(opsWorkspace);
    await opsRow().waitFor();
    await expect.poll(focusedTab).toMatch(/^Ops/);
    await page.keyboard.press("ArrowLeft");
    await expect.poll(inParam).toBe(workspaceId);
    await acmeRow().waitFor();
    await expect.poll(focusedTab).toMatch(/^Acme/);
  });

  it("둘째 탭에서 할당하면 런이 둘째 Workspace 런으로 생긴다", async () => {
    await openAll(`/tickets?ws=all&in=${opsWorkspace}`);
    const key = "OPS-2";
    await list()
      .getByRole("button", { name: `${key} Ops ticket 2`, exact: true })
      .click();
    const panel = page.getByRole("region", { name: tickets.panel.label });
    await panel.getByRole("button", { name: tickets.panel.assign }).click();
    const dialog = page.getByRole("dialog", { name: fill(tickets.assign.title, { key }) });
    await dialog.getByRole("button", { name: tickets.assign.submit }).click();
    await dialog.waitFor({ state: "hidden" });
    await expect
      .poll(
        () =>
          listRuns(db, { workspaceId: opsWorkspace, ticket: { connection, key: toTicketKey(key) } })
            .length,
      )
      .toBe(1);
    expect(inParam()).toBe(opsWorkspace);
  });

  it("런 모두 보기는 고른 Workspace의 Runs로 간다", async () => {
    const key = toTicketKey("OPS-3");
    for (let i = 0; i < 6; i += 1) {
      const assigned = assignRun(db, {
        ticket: { connection, key },
        trackerProject: opsProject,
        runnerProject: opsRepo,
        agent,
        runnerId,
        now: new Date(Date.UTC(2026, 10, 17) + i * 60_000),
      });
      if (!assigned.ok) throw new Error(`assign ${key} failed: ${assigned.reason}`);
      endCanceled(assigned.run.id, new Date(Date.UTC(2026, 10, 17) + i * 60_000 + 30_000));
    }
    await openAll(`/tickets?ws=all&in=${opsWorkspace}`);
    await list()
      .getByRole("button", { name: /^OPS-3 Ops ticket 3/ })
      .click();
    const panel = page.getByRole("region", { name: tickets.panel.label });
    await panel.getByRole("button", { name: tickets.panel.runsAll }).click();
    await page.waitForURL((url) => url.pathname === "/runs");
    const url = new URL(page.url());
    expect(url.searchParams.get("ws")).toBe(opsWorkspace);
    expect(url.searchParams.get("project")).toContain(opsProject);
  });

  it("제목·탭 묶음·다시 읽기 버튼은 세로 가운데가 맞고, 제목과 탭 사이는 12px이다", async () => {
    await openAll();
    await acmeRow().waitFor();
    const heading = await page
      .getByRole("heading", { level: 1, name: tickets.title })
      .boundingBox();
    const tablist = await tabs().boundingBox();
    const reread = await page.getByRole("button", { name: tickets.reread.action }).boundingBox();
    if (heading === null || tablist === null || reread === null) throw new Error("no box");
    const middle = (box: { y: number; height: number }) => box.y + box.height / 2;
    expect(Math.abs(middle(heading) - middle(tablist))).toBeLessThanOrEqual(1);
    expect(Math.abs(middle(reread) - middle(tablist))).toBeLessThanOrEqual(1);
    expect(Math.abs(tablist.x - (heading.x + heading.width) - 12)).toBeLessThanOrEqual(1);
  });
});

describe("Tickets 목록의 PR 번호 링크(브라우저, 0184)", () => {
  it("링크는 새 탭으로 열고 고른 티켓을 바꾸지 않는다", async () => {
    const key = toTicketKey("ACME-7");
    const selectedKey = toTicketKey("ACME-8");
    const id = assignQueued(key);
    endCanceled(id, new Date());
    const prUrl = "https://code.example.com/acme/web/pull/138";
    updateRunRecords(db, id, {
      pullRequest: {
        id: toPullRequestId("138"),
        displayId: "#138",
        url: prUrl,
        ci: "success",
        checkedAt: new Date(),
        signals: null,
      },
    });
    await page
      .context()
      .route("https://code.example.com/**", (route) =>
        route.fulfill({ contentType: "text/html", body: "<title>PR</title>" }),
      );
    await page.goto(ticketUrl(selectedKey));
    await hydrated(page);
    const before = new URL(page.url()).searchParams.get("sel");

    const row = page
      .getByRole("list", { name: tickets.listLabel })
      .getByRole("listitem")
      .filter({ hasText: /ACME-7(?!\d)/ });
    const link = row.getByRole("link", { name: "PR #138" });
    const [opened] = await Promise.all([page.context().waitForEvent("page"), link.click()]);
    await opened.waitForLoadState();
    expect(opened.url()).toBe(prUrl);
    await opened.close();
    expect(new URL(page.url()).searchParams.get("sel")).toBe(before);
  });
});

describe("Tickets 툴바·키보드·할당 뒤(브라우저, GAN-124)", () => {
  const filters = ["all", "assignable", "todo", "in-progress", "done"] as const;
  const panelLabel = tickets.panel.label;

  async function box(target: Locator): Promise<{ x: number; y: number; w: number; h: number }> {
    const found = await target.boundingBox();
    if (found === null) throw new Error("no box");
    return { x: found.x, y: found.y, w: found.width, h: found.height };
  }

  it("툴바 조작 높이가 하나이고, 검색 칸은 보기 전환에 붙어 탭 숫자와 함께 움직이지 않으며, 열 머리 높이는 탭마다 같다(D3·D4·D5)", async () => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`/tickets?ws=${workspaceId}`);
    await hydrated(page);
    const tabs = page.getByRole("tablist", { name: tickets.filter.label });
    const search = page.getByRole("searchbox", { name: tickets.search.label });
    const viewGroup = page.getByRole("group", { name: tickets.view.label });
    const reread = page.getByRole("button", { name: tickets.reread.action });
    const controls = [
      tabs,
      search,
      viewGroup.getByRole("button").first(),
      viewGroup.getByRole("button").last(),
      reread,
    ];
    const heights = await Promise.all(controls.map(async (c) => Math.round((await box(c)).h)));
    expect(new Set(heights)).toEqual(new Set([heights[0]]));

    const searchBox = await box(search);
    const groupBox = await box(viewGroup);
    expect(groupBox.x - (searchBox.x + searchBox.w)).toBeGreaterThanOrEqual(0);
    expect(groupBox.x - (searchBox.x + searchBox.w)).toBeLessThanOrEqual(8);
    expect(Math.round(groupBox.y + groupBox.h / 2)).toBe(Math.round(searchBox.y + searchBox.h / 2));

    const head = page.getByText(tickets.columns.key, { exact: true }).first().locator("xpath=..");
    const headHeights: number[] = [];
    for (const filter of filters) {
      await page.getByRole("tab", { name: tickets.filter[filter] }).click();
      await expect.poll(() => new URL(page.url()).searchParams.get("f") ?? "all").toBe(filter);
      await page.waitForLoadState("networkidle");
      headHeights.push(Math.round((await box(head)).h));
    }
    expect(new Set(headHeights)).toEqual(new Set([30]));

    await page.getByRole("tab", { name: tickets.filter.all }).click();
    await page.setViewportSize({ width: 1440, height: 800 });
    const searchX = (await box(search)).x;
    await search.fill("number 1000");
    await expect
      .poll(() => page.getByRole("tab", { name: tickets.filter.all }).textContent())
      .toBe(`${tickets.filter.all}1`);
    expect((await box(search)).x).toBe(searchX);
    await search.fill("");

    const lineOf = async () => {
      const tabsBox = await box(tabs);
      const searchBox = await box(search);
      const groupBox = await box(viewGroup);
      const center = (target: { y: number; h: number }) => Math.round(target.y + target.h / 2);
      return {
        tabsFirst: tabsBox.y <= searchBox.y,
        sameLine: center(searchBox) === center(tabsBox),
        searchByGroup: center(groupBox) === center(searchBox),
        searchWidth: Math.round(searchBox.w),
      };
    };

    await page.setViewportSize({ width: 1100, height: 800 });
    const crowded = await lineOf();
    expect(crowded.tabsFirst).toBe(true);
    expect(crowded.searchByGroup).toBe(true);
    expect(crowded.searchWidth).toBeGreaterThanOrEqual(160);

    await search.fill("number 10");
    await expect
      .poll(() => page.getByRole("tab", { name: tickets.filter.all }).textContent())
      .toBe(`${tickets.filter.all}12`);
    await expect.poll(lineOf).toMatchObject({ tabsFirst: true, searchByGroup: true });
    expect((await lineOf()).searchWidth).toBeGreaterThanOrEqual(160);
    expect((await lineOf()).sameLine).toBe(crowded.sameLine);
    await search.fill("");

    await page.setViewportSize({ width: 900, height: 800 });
    expect(Math.round((await box(viewGroup)).y + 16)).toBe(
      Math.round((await box(search)).y + (await box(search)).h / 2),
    );
    expect((await lineOf()).tabsFirst).toBe(true);
  });

  it("행 안 PR 링크·버튼은 Tab 정지가 아니고 방향키로 들어가며, Tab 한 번에 패널로 간다(D10)", async () => {
    const key = toTicketKey("ACME-60");
    const id = assignQueued(key);
    endCanceled(id, new Date());
    updateRunRecords(db, id, {
      pullRequest: {
        id: toPullRequestId("160"),
        displayId: "#160",
        url: "https://code.example.com/acme/web/pull/160",
        ci: "success",
        checkedAt: new Date(),
        signals: null,
      },
    });
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(ticketUrl(key));
    await hydrated(page);
    const row = page
      .getByRole("list", { name: tickets.listLabel })
      .getByRole("listitem")
      .filter({ hasText: /ACME-60(?!\d)/ });
    const select = row.getByRole("button", { name: "ACME-60 Ticket number 60", exact: true });
    const link = row.getByRole("link", { name: "PR #160" });
    const action = row.getByRole("button", { name: tickets.row.newRun });
    const isFocused = (target: Locator) =>
      target.evaluate((node) => node === document.activeElement);
    expect(await link.getAttribute("tabindex")).toBe("-1");
    expect(await action.getAttribute("tabindex")).toBe("-1");

    await select.focus();
    await page.keyboard.press("ArrowRight");
    expect(await isFocused(link)).toBe(true);
    await page.keyboard.press("ArrowRight");
    expect(await isFocused(action)).toBe(true);
    await page.keyboard.press("ArrowLeft");
    expect(await isFocused(link)).toBe(true);
    await page.keyboard.press("ArrowLeft");
    expect(await isFocused(select)).toBe(true);

    await page.keyboard.press("Tab");
    expect(
      await page.evaluate(
        (label) => document.activeElement?.closest(`section[aria-label="${label}"]`) !== null,
        panelLabel,
      ),
    ).toBe(true);

    await select.focus();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowDown");
    await expect.poll(() => new URL(page.url()).searchParams.get("sel")).not.toContain("ACME-60");
    expect(
      await page.evaluate(() => document.activeElement?.hasAttribute("data-issue-select")),
    ).toBe(true);
  });

  it("상위 이슈 펼침 버튼은 보이는 크기를 두고 누르는 영역이 32px 이상이다(D13)", async () => {
    const childKey = toTicketKey("ACME-701");
    const child = tracker.tickets.get(childKey);
    if (child === undefined) throw new Error("no ACME-701");
    tracker.tickets.set(childKey, {
      ...child,
      ancestors: [
        {
          id: "issue-700",
          key: toTicketKey("ACME-700"),
          title: "Ticket number 700",
          url: "https://tracker.example.com/ACME-700",
          state: { name: "Todo", category: "unstarted" },
        },
      ],
    });
    try {
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.goto(`/tickets?ws=${workspaceId}&f=assignable`);
      await hydrated(page);
      await page.getByRole("button", { name: tickets.reread.action }).click();
      const toggle = page
        .getByRole("list", { name: tickets.listLabel })
        .getByRole("button", { name: fill(tickets.group.collapse, { key: "ACME-700" }) });
      await toggle.waitFor();
      const area = await toggle.evaluate((node) => {
        const before = getComputedStyle(node, "::before");
        const own = node.getBoundingClientRect();
        return {
          visible: Math.round(own.width),
          width: Number.parseFloat(before.width),
          height: Number.parseFloat(before.height),
        };
      });
      expect(area.visible).toBe(20);
      expect(area.width).toBeGreaterThanOrEqual(32);
      expect(area.height).toBeGreaterThanOrEqual(32);
      expect(await toggle.getAttribute("tabindex")).toBe("-1");
    } finally {
      tracker.tickets.set(childKey, child);
    }
  });

  it("검색 0건이면 검색어 지우기와 패널 고르기 안내를 보이고, 검색어는 주소에 남는다(D9)", async () => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`/tickets?ws=${workspaceId}`);
    await hydrated(page);
    const search = page.getByRole("searchbox", { name: tickets.search.label });
    await search.fill("없는 티켓");
    await expect.poll(() => new URL(page.url()).searchParams.get("q")).toBe("없는 티켓");
    expect(await page.getByRole("tab", { name: tickets.filter.all }).textContent()).toBe(
      `${tickets.filter.all}0`,
    );
    const empty = page.locator("[data-panel-empty]");
    await empty.waitFor();
    const emptyStart = await box(empty);
    await page.reload();
    await hydrated(page);
    expect(await search.inputValue()).toBe("없는 티켓");
    await page.getByRole("button", { name: tickets.search.clear }).click();
    expect(await search.inputValue()).toBe("");
    await expect.poll(() => new URL(page.url()).searchParams.get("q")).toBeNull();
    const panelStart = await box(
      page.getByRole("region", { name: panelLabel }).locator(":scope > div > :first-child"),
    );
    expect({ x: emptyStart.x, y: emptyStart.y }).toEqual({ x: panelStart.x, y: panelStart.y });
  });

  it("1100px 에서 검색 칸이 160px 이상이라 placeholder 가 잘리지 않고, 1440·900px 배치는 GAN-139 와 같다(GAN-146 S4)", async () => {
    await page.setViewportSize({ width: 1440, height: 800 });
    await page.goto(`/tickets?ws=${workspaceId}`);
    await hydrated(page);
    const tabs = page.getByRole("tablist", { name: tickets.filter.label });
    const search = page.getByRole("searchbox", { name: tickets.search.label });
    const layoutAt = async (width: number) => {
      await page.setViewportSize({ width, height: 800 });
      await expect.poll(async () => Math.round((await box(search)).w)).toBeGreaterThan(0);
      const tabsBox = await box(tabs);
      const searchBox = await box(search);
      const placeholderFits = await search.evaluate((input) => {
        if (!(input instanceof HTMLInputElement)) return false;
        const style = getComputedStyle(input);
        const context = document.createElement("canvas").getContext("2d");
        if (context === null) return false;
        context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
        const room =
          input.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
        return context.measureText(input.placeholder).width <= room;
      });
      return {
        sameLine:
          Math.round(tabsBox.y + tabsBox.h / 2) === Math.round(searchBox.y + searchBox.h / 2),
        width: Math.round(searchBox.w),
        placeholderFits,
      };
    };
    expect(await layoutAt(1440)).toEqual({ sameLine: true, width: 216, placeholderFits: true });
    const narrow = await layoutAt(900);
    expect(narrow).toMatchObject({ sameLine: true, placeholderFits: true });
    expect(narrow.width).toBeGreaterThanOrEqual(160);
    const middle = await layoutAt(1100);
    expect(middle.placeholderFits).toBe(true);
    expect(middle.width).toBeGreaterThanOrEqual(160);
  });

  it("주소에 sel 이 없으면 자동으로 고른 첫 티켓을 replace 로 sel 에 적고, 탭을 바꿔도 화면과 주소가 같은 티켓을 말한다(GAN-146 S10)", async () => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`/tickets?ws=${workspaceId}`);
    await hydrated(page);
    const historyLength = await page.evaluate(() => history.length);
    const sel = () => new URL(page.url()).searchParams.get("sel");
    const panel = page.getByRole("region", { name: panelLabel });
    const shownMatchesAddress = async () => {
      const id = sel();
      if (id === null) return false;
      const title = (await panel.getByRole("heading").first().textContent()) ?? "";
      const rowText = await page.evaluate(
        (key) =>
          [...document.querySelectorAll<HTMLElement>("[data-row-key]")].find(
            (row) => JSON.stringify(row.dataset["rowKey"]) === key,
          )?.textContent ?? "",
        id,
      );
      return title !== "" && rowText.includes(title);
    };
    await expect.poll(sel).not.toBeNull();
    await expect.poll(shownMatchesAddress).toBe(true);
    expect(await page.evaluate(() => history.length)).toBe(historyLength);

    await page.getByRole("tab", { name: tickets.filter.assignable }).click();
    await expect.poll(() => new URL(page.url()).searchParams.get("f")).toBe("assignable");
    await expect.poll(shownMatchesAddress).toBe(true);
    expect(await page.evaluate(() => history.length)).toBe(historyLength);
  });

  it("할당하면 토스트에 진행 중에서 보기가 있고, 목록에서 빠진 티켓의 패널은 빈 안내로 바뀐다(D6)", async () => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`${ticketUrl(toTicketKey("ACME-61"))}&f=assignable`);
    await hydrated(page);
    const panel = page.getByRole("region", { name: panelLabel });
    await panel.getByRole("button", { name: tickets.panel.assign }).click();
    const dialog = page.getByRole("dialog", {
      name: fill(tickets.assign.title, { key: "ACME-61" }),
    });
    await dialog.getByRole("button", { name: tickets.assign.submit }).click();
    const showInProgress = page.getByRole("button", { name: tickets.assign.showInProgress });
    await showInProgress.waitFor();
    await page.getByText(tickets.panel.empty, { exact: true }).waitFor();
    await expect.poll(() => new URL(page.url()).searchParams.get("sel")).toBeNull();
    expect(await page.getByText(tickets.panel.empty, { exact: true }).isVisible()).toBe(true);

    await page.getByRole("tab", { name: tickets.filter.assignable }).focus();
    await showInProgress.click();
    await expect.poll(() => new URL(page.url()).searchParams.get("f")).toBe("in-progress");
    await panel.getByRole("heading", { name: "Ticket number 61" }).waitFor();
    await expect
      .poll(() =>
        page.evaluate(() => {
          const active = document.activeElement;
          return {
            row: active?.closest("[data-row-key]")?.textContent?.includes("ACME-61") ?? false,
            select: active?.hasAttribute("data-issue-select") ?? false,
            tab: active?.getAttribute("role") === "tab",
          };
        }),
      )
      .toEqual({ row: true, select: true, tab: false });
  });
});

describe("Tickets 할당 대화상자·하위 줄(브라우저, GAN-139)", () => {
  it("러너 고르기를 펼치고 닫거나 한도 경고가 생겨도 할당하기 버튼의 y 위치가 그대로다(K5)", async () => {
    const key = "ACME-62";
    const submitTop = async (): Promise<number> => {
      const dialog = page.getByRole("dialog", { name: fill(tickets.assign.title, { key }) });
      const submit = dialog.getByRole("button", { name: tickets.assign.submit });
      await settled(dialog);
      let last = Number.NaN;
      await expect
        .poll(async () => {
          const previous = last;
          await page.evaluate(() => new Promise(requestAnimationFrame));
          last = await topOf(submit);
          return last === previous;
        })
        .toBe(true);
      return last;
    };
    const open = async () => {
      await page.goto(ticketUrl(toTicketKey(key)));
      await hydrated(page);
      await page
        .getByRole("region", { name: tickets.panel.label })
        .getByRole("button", { name: tickets.panel.assign })
        .click();
      const dialog = page.getByRole("dialog", { name: fill(tickets.assign.title, { key }) });
      await dialog.waitFor();
      return dialog;
    };
    await page.setViewportSize({ width: 1280, height: 900 });
    const dialog = await open();
    const before = await submitTop();
    expect(await dialog.locator("[data-start-waits]").count()).toBe(0);
    expect(
      await dialog
        .getByRole("button", { name: new RegExp(`^${tickets.assign.runner}`) })
        .textContent(),
    ).toContain(fill(tickets.assign.runnerAutoPick, { runner: "runner-a" }));
    for (const label of [tickets.assign.runner, tickets.assign.project, tickets.assign.agent]) {
      const head = dialog.getByRole("button", { name: new RegExp(`^${label}`) });
      await head.click();
      expect(await head.getAttribute("aria-expanded")).toBe("true");
      await expect.poll(submitTop).toBe(before);
      await head.click();
      expect(await head.getAttribute("aria-expanded")).toBe("false");
      await expect.poll(submitTop).toBe(before);
    }
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });

    recordProviderUsage(db, {
      runnerId,
      readAt: new Date(),
      reading: {
        kind: "read",
        providers: [
          {
            provider: "claude",
            status: "ok",
            windows: [
              { kind: "session", usedPercent: 100, resetsAt: new Date(Date.now() + 60 * 60_000) },
            ],
          },
        ],
      },
    });
    try {
      const limited = await open();
      const runnerRow = limited.getByRole("button", {
        name: new RegExp(`^${tickets.assign.runner}`),
      });
      expect(await runnerRow.textContent()).toContain(tickets.assign.runnerAutoNote);
      await limited.getByText(tickets.assign.startWaits, { exact: true }).waitFor();
      expect(await limited.locator("[data-start-waits]").count()).toBe(1);
      await expect.poll(submitTop).toBe(before);
      await runnerRow.click();
      await limited.getByRole("radio", { name: /^runner-a/ }).click();
      expect(await runnerRow.textContent()).toMatch(/한도에 닿아 .+ 뒤 시작해요/);
      await expect.poll(submitTop).toBe(before);
      await page.keyboard.press("Escape");
      await limited.waitFor({ state: "hidden" });
    } finally {
      recordProviderUsage(db, {
        runnerId,
        readAt: new Date(),
        reading: { kind: "read", providers: [] },
      });
    }
  });

  it("할당 대화상자는 내용 높이로 위쪽에 놓여 마지막 칸과 바닥줄 구분선 사이가 48px 이하이고, 러너 고르기를 펼쳐도 위 끝과 버튼이 그대로다(GAN-144 Q7)", async () => {
    const key = "ACME-62";
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(ticketUrl(toTicketKey(key)));
    await hydrated(page);
    await page
      .getByRole("region", { name: tickets.panel.label })
      .getByRole("button", { name: tickets.panel.assign })
      .click();
    const dialog = page.getByRole("dialog", { name: fill(tickets.assign.title, { key }) });
    await dialog.waitFor();
    await settled(dialog);
    const measure = () =>
      dialog.evaluate((node) => {
        const last = [...node.querySelectorAll("button[aria-expanded]")].at(-1)?.parentElement;
        let body = last?.parentElement ?? null;
        while (body !== null && getComputedStyle(body).overflowY !== "auto") {
          body = body.parentElement;
        }
        const submit = [...node.querySelectorAll("button")].at(-1);
        if (last === null || last === undefined || body === null || submit === undefined)
          throw new Error("no rows");
        const bodyBox = body.getBoundingClientRect();
        const border = Number.parseFloat(getComputedStyle(body).borderBottomWidth);
        return {
          gap: bodyBox.bottom - border - last.getBoundingClientRect().bottom,
          top: node.getBoundingClientRect().top,
          submit: submit.getBoundingClientRect().top,
        };
      });
    const steady = async () => {
      let last = "";
      let value = await measure();
      await expect
        .poll(async () => {
          const previous = last;
          await page.evaluate(() => new Promise(requestAnimationFrame));
          value = await measure();
          last = JSON.stringify(value);
          return last === previous;
        })
        .toBe(true);
      return value;
    };
    const closed = await steady();
    expect(closed.gap).toBeGreaterThanOrEqual(0);
    expect(closed.gap).toBeLessThanOrEqual(48);
    await dialog.getByRole("button", { name: new RegExp(`^${tickets.assign.runner}`) }).click();
    await settled(dialog);
    const opened = await steady();
    expect(opened.top).toBe(closed.top);
    expect(opened.submit).toBe(closed.submit);
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
  });

  it("하위 티켓 줄은 PR 링크가 있어도 hover·포커스 링·누르는 영역이 줄 전체 폭이고, PR 링크는 따로 누른다(K6)", async () => {
    const parentKey = toTicketKey("ACME-710");
    const childKey = toTicketKey("ACME-711");
    const child = tracker.tickets.get(childKey);
    if (child === undefined) throw new Error("no ACME-711");
    tracker.tickets.set(childKey, {
      ...child,
      ancestors: [
        {
          id: "issue-710",
          key: parentKey,
          title: "Ticket number 710",
          url: "https://tracker.example.com/ACME-710",
          state: { name: "Todo", category: "unstarted" },
        },
      ],
    });
    const prUrl = "https://code.example.com/acme/web/pull/171";
    const id = assignQueued(childKey);
    endCanceled(id, new Date());
    updateRunRecords(db, id, {
      pullRequest: {
        id: toPullRequestId("171"),
        displayId: "#171",
        url: prUrl,
        ci: "success",
        checkedAt: new Date(),
        signals: null,
      },
    });
    try {
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.goto(ticketUrl(parentKey));
      await hydrated(page);
      await page.getByRole("button", { name: tickets.reread.action }).click();
      await page.getByRole("button", { name: tickets.reread.action }).waitFor();
      await page.waitForLoadState("networkidle");
      const panel = page.getByRole("region", { name: tickets.panel.label });
      await panel.getByRole("heading", { name: "Ticket number 710" }).waitFor();
      const item = panel.getByRole("listitem").filter({ hasText: "ACME-711" });
      const select = item.getByRole("button", { name: /ACME-711/ });
      const link = item.getByRole("link", { name: "PR #171" });

      const area = await select.evaluate((node) => {
        const row = node.closest("li")?.getBoundingClientRect();
        const after = getComputedStyle(node, "::after");
        const parent = node.parentElement?.getBoundingClientRect();
        return {
          rowWidth: Math.round(row?.width ?? 0),
          areaWidth: Math.round(parent?.width ?? 0),
          position: after.position,
          inset: after.inset,
        };
      });
      expect(area.position).toBe("absolute");
      expect(area.inset).toBe("0px");
      expect(area.areaWidth).toBe(area.rowWidth);

      const itemBox = await item.boundingBox();
      if (itemBox === null) throw new Error("no row box");
      const rightEdge = { x: itemBox.x + itemBox.width - 4, y: itemBox.y + itemBox.height / 2 };
      const background = () =>
        item.evaluate((node) => getComputedStyle(node.firstElementChild ?? node).backgroundColor);
      const resting = await background();
      await page.mouse.move(rightEdge.x, rightEdge.y);
      await expect.poll(background).not.toBe(resting);

      await page.keyboard.press("Shift+Tab");
      await select.focus();
      const ring = await select.evaluate((node) => {
        const after = getComputedStyle(node, "::after");
        return { style: after.outlineStyle, width: after.outlineWidth };
      });
      expect(ring).toEqual({ style: "solid", width: "2px" });
      expect(await select.evaluate((node) => getComputedStyle(node).outlineStyle)).toBe("none");

      const linkBox = await link.boundingBox();
      if (linkBox === null) throw new Error("no link box");
      expect(
        await page.evaluate(
          ({ x, y }) => document.elementFromPoint(x, y)?.closest("a")?.textContent ?? null,
          { x: linkBox.x + linkBox.width / 2, y: linkBox.y + linkBox.height / 2 },
        ),
      ).toBe("PR #171");

      await page.mouse.click(rightEdge.x, rightEdge.y);
      await panel.getByRole("heading", { name: "Ticket number 711" }).waitFor();
    } finally {
      tracker.tickets.set(childKey, child);
    }
  });
});

function ticketUrl(key: string): string {
  const sel = encodeURIComponent(JSON.stringify(JSON.stringify([connection, key])));
  return `/tickets?ws=${workspaceId}&sel=${sel}`;
}

function assignQueued(key: TicketKey, now?: Date): RunId {
  const assigned = assignRun(db, {
    ticket: { connection, key },
    trackerProject,
    runnerProject,
    agent,
    runnerId,
    ...(now === undefined ? {} : { now }),
  });
  if (!assigned.ok) throw new Error(`assign ${key} failed: ${assigned.reason}`);
  return assigned.run.id;
}

function endCanceled(id: RunId, now: Date): void {
  const ended = changeRunState(
    db,
    id,
    { to: "ended", agentResult: "canceled", prState: "none" },
    now,
  );
  if (!ended.ok) throw new Error(`end ${id} failed`);
}

function truncatedNotice(project: string, count: string): string {
  return tickets.truncated.replace("{project}", project).replace("{limit, number}", count);
}

function fill(message: string, values: Record<string, string>): string {
  return message.replace(/\{(\w+)\}/g, (all, name: string) => values[name] ?? all);
}
async function top(target: ReturnType<Page["locator"]>): Promise<number> {
  return (await target.boundingBox())?.y ?? Number.NaN;
}

async function focused(): Promise<string | null> {
  const active = page.locator(":focus");
  return (await active.count()) === 0 ? null : active.first().textContent();
}

function seed(db: Database): void {
  saveTrackerConnection(db, new SecretBox(encryptionKey), {
    id: connection,
    kind: fakeKind,
    name: "Acme",
    config: {},
    secrets: { apiKey: "secret" },
  });
  saveCodeHostConnection(db, new SecretBox(encryptionKey), {
    id: toCodeHostConnectionId("github"),
    kind: toCodeHostKind("github"),
    name: "github",
    config: {},
    secrets: { token: "github_pat_example" },
  });
  saveWorkspace(db, { id: workspaceId, name: "Acme" });
  saveWorkspaceTrackerProject(db, {
    workspaceId,
    connection,
    projectId: trackerProject,
    name: "Web",
    inProgressStateId: toTrackerStateId("in-progress"),
  });
  replaceMapping(db, {
    connection,
    trackerProject,
    agent,
    repos: [
      { project: runnerProject, isDefault: true, labelId: null },
      { project: apiRepo, isDefault: false, labelId: apiLabel },
    ],
  });
  saveAutoAssignLabel(db, { workspaceId, connection, labelId: toLabelId("factory") });
  saveWorkspace(db, { id: opsWorkspace, name: "Ops" }, new Date(Date.now() + 60_000));
  saveWorkspaceTrackerProject(db, {
    workspaceId: opsWorkspace,
    connection,
    projectId: opsProject,
    name: "Ops",
    inProgressStateId: toTrackerStateId("in-progress"),
  });
  replaceMapping(db, {
    connection,
    trackerProject: opsProject,
    agent,
    repos: [{ project: opsRepo, isDefault: true, labelId: null }],
  });
  saveRunner(db, {
    id: runnerId,
    kind: toRunnerKind("fake"),
    name: "runner-a",
    config: {},
    capacity: 4,
  });
  recordRunnerCheck(db, {
    runnerId,
    online: true,
    checkedAt: new Date(),
    error: null,
    projects: [
      { id: runnerProject, displayName: "acme/web", setupState: "ready" as const },
      { id: apiRepo, displayName: "acme/api", setupState: "ready" as const },
      { id: opsRepo, displayName: "acme/ops", setupState: "ready" as const },
    ],
    assignmentBlocked: false,
  });
}
async function settled(target: Locator): Promise<void> {
  await expect
    .poll(() =>
      target.evaluate((node) =>
        [node, ...node.querySelectorAll("*")].every((el) => el.getAnimations().length === 0),
      ),
    )
    .toBe(true);
}

function topOf(target: Locator): Promise<number> {
  return target.evaluate((node) => node.getBoundingClientRect().top);
}

function focusedRadio(target: Page): Promise<{ name: string; checked: string | null } | null> {
  return target.evaluate(() => {
    const node = document.activeElement;
    if (node?.getAttribute("role") !== "radio") return null;
    return {
      name: node.firstElementChild?.textContent ?? "",
      checked: node.getAttribute("aria-checked"),
    };
  });
}

async function hydrated(target: Page): Promise<void> {
  await target.waitForFunction(() => "__TSR_ROUTER__" in globalThis);
  await target.waitForLoadState("networkidle");
}
