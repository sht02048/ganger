import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  toAgentId,
  toAgentRef,
  toCodeHostKind,
  toLabelId,
  toRunnerId,
  toRunnerKind,
  toRunnerProjectId,
  toTicketKey,
  toTrackerProjectId,
  toTrackerStateId,
  toWorktreeRef,
} from "@ganger/core";
import {
  SecretBox,
  assignRun,
  changeRunState,
  migrate,
  openDatabase,
  recordRunnerCheck,
  saveAutoAssignLabel,
  saveCodeHostConnection,
  saveMapping,
  saveRunner,
  saveTrackerConnection,
  saveWorkspace,
  saveWorkspaceTrackerProject,
  toCodeHostConnectionId,
  toWorkspaceId,
} from "@ganger/db";
import type { Database } from "@ganger/db";
import { chromium } from "playwright-core";
import type { Browser, BrowserContext, Page } from "playwright-core";
import type { Plugin, ViteDevServer } from "vite";
import { afterAll, beforeAll, describe, expect, it, onTestFailed } from "vitest";
import type { TestContext } from "vitest";
import domain from "../../apps/web/messages/ko/domain.json" with { type: "json" };
import runs from "../../apps/web/messages/ko/runs.json" with { type: "json" };
import shellJson from "../../apps/web/messages/ko/shell.json" with { type: "json" };
import stats from "../../apps/web/messages/ko/stats.json" with { type: "json" };
import { connection, fakeKind, trackerProject, workspaceId } from "./browser/fixtures.js";
import { startWebServer } from "./web-server.js";

declare global {
  var changeFadeCalls: Array<{ opacity: string; duration: number }>;
}

const webRoot = fileURLToPath(new URL("../../apps/web", import.meta.url));
const adaptersModule = join(webRoot, "src/server/adapters.ts");
const fakeAdaptersModule = fileURLToPath(new URL("./browser/fake-adapters.ts", import.meta.url));
const resultsDir = fileURLToPath(new URL("../test-results", import.meta.url));

const runnerId = toRunnerId("runner-a");
const runnerProject = toRunnerProjectId("fake:acme/web");
const agent = toAgentId("claude");
const encryptionKey = new Uint8Array(32).fill(7);
const opsWorkspace = toWorkspaceId("ws-ops");
const opsProject = toTrackerProjectId("tp-ops");

let dir: string;
let db: Database;
let web: ViteDevServer;
let baseUrl: string;
let browser: Browser;

const fakeAdapters: Plugin = {
  name: "e2e-fake-adapters",
  enforce: "pre",
  async resolveId(source, importer, options) {
    if (importer === undefined || !source.endsWith("/adapters")) return null;
    const resolved = await this.resolve(source, importer, { ...options, skipSelf: true });
    return resolved?.id === adaptersModule ? fakeAdaptersModule : null;
  },
};

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "ganger-stats-"));
  const dbPath = join(dir, "ganger.db");
  db = openDatabase(dbPath);
  migrate(db);
  seed(db);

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
  if (dir !== undefined) rmSync(dir, { recursive: true, force: true });
});

async function openPage(context: TestContext, width = 1280): Promise<Page> {
  const browserContext: BrowserContext = await browser.newContext({
    baseURL: baseUrl,
    locale: "ko-KR",
    timezoneId: "UTC",
    viewport: { width, height: 900 },
  });
  const page = await browserContext.newPage();
  page.setDefaultTimeout(30_000);
  onTestFailed(async () => {
    mkdirSync(resultsDir, { recursive: true });
    const name = context.task.name.replace(/[^\p{L}\p{N}_-]+/gu, "-");
    await page.screenshot({ path: join(resultsDir, `${name}.png`), fullPage: true });
  });
  return page;
}

describe("Stats 기간(브라우저, 0072)", () => {
  it("기간을 7일로 바꾸면 숫자·차트가 그 7일로 바뀌고 바로 앞 7일과 비교한다", async (context) => {
    const page = await openPage(context);
    await page.goto(`/stats?ws=${workspaceId}`);
    await hydrated(page);

    const ended = page.getByRole("group", { name: stats.figures.ended });
    const successRate = page.getByRole("group", { name: stats.figures.successRate });
    const table = page.getByRole("table", { name: stats.throughput.tableCaption });
    expect(await ended.textContent()).toContain("2");
    expect(await table.getByRole("rowheader").count()).toBe(14);
    expect(await page.getByRole("heading", { level: 1 }).textContent()).toBe(stats.title);
    expect(await page.locator("main header p").count()).toBe(0);

    const periods = page.getByRole("tablist", { name: domain.period.label });
    await periods.getByRole("tab", { name: "7일" }).click();

    await page.waitForURL(/days=7/);
    await expect.poll(() => ended.textContent()).toBe(`${stats.figures.ended}1`);
    expect(await successRate.textContent()).toContain("앞 7일보다 100%p 올랐어요");
    expect(await table.getByRole("rowheader").count()).toBe(7);
    expect(await periods.getByRole("tab", { name: "7일" }).getAttribute("aria-selected")).toBe(
      "true",
    );
  });
});

describe("Runs·Stats 기간 고르기(브라우저, GAN-140 M1·M2)", () => {
  it("기본 기간이 두 화면 모두 14일이고, 기간 고르기 줄의 y 위치가 같다", async (context) => {
    const page = await openPage(context, 1440);
    const periodOn = async (path: string) => {
      await page.goto(`${path}?ws=${workspaceId}`);
      await hydrated(page);
      const periods = page.getByRole("tablist", { name: domain.period.label });
      return {
        selected: await periods.getByRole("tab", { selected: true }).textContent(),
        top: (await periods.boundingBox())?.y ?? Number.NaN,
      };
    };
    const onRuns = await periodOn("/runs");
    const onStats = await periodOn("/stats");
    expect(onRuns.selected).toBe("14일");
    expect(onStats.selected).toBe("14일");
    expect(Math.abs(onRuns.top - onStats.top)).toBeLessThanOrEqual(1);
  });

  it("Runs 툴바의 러너 고르기 칸 높이가 탭·기간 고르기와 같은 32px이다", async (context) => {
    const page = await openPage(context, 1440);
    await page.goto(`/runs?ws=${workspaceId}`);
    await hydrated(page);
    const heights = await Promise.all(
      [
        page.getByRole("tablist", { name: runs.views.label }),
        page.getByRole("combobox", { name: runs.list.runnerLabel }),
        page.getByRole("tablist", { name: domain.period.label }),
      ].map(async (control) => (await control.boundingBox())?.height ?? Number.NaN),
    );
    expect(heights).toEqual([32, 32, 32]);
  });
});

describe("Stats 날짜별 처리량(브라우저, 0053)", () => {
  it("키보드로 '표로 보기'를 누르면 날짜별 값 표가 화면에 보인다", async (context) => {
    const page = await openPage(context);

    await page.goto(`/stats?ws=${workspaceId}`);
    await hydrated(page);

    const today = new Intl.DateTimeFormat("ko-KR", {
      timeZone: "UTC",
      month: "long",
      day: "numeric",
    }).format(new Date());
    const table = page.getByRole("table", { name: stats.throughput.tableCaption });
    const todayRow = table
      .getByRole("row")
      .filter({ has: page.getByRole("rowheader", { name: today, exact: true }) });

    await table.waitFor({ state: "attached" });
    expect(await table.getByRole("rowheader").count()).toBe(14);
    const box = table.locator("xpath=ancestor::div[3]");
    expect((await box.boundingBox())?.height ?? 0).toBeLessThanOrEqual(1);

    await focusByTab(page, stats.throughput.showTable);
    await page.keyboard.press("Enter");

    await page.getByRole("button", { name: stats.throughput.hideTable }).waitFor();
    expect((await box.boundingBox())?.height ?? 0).toBeGreaterThan(100);
    expect(await todayRow.getByRole("cell").allTextContents()).toEqual(["1", "0", "0"]);
  });
});

describe("Stats 나눠 보기에서 Runs 열기(브라우저, 0075)", () => {
  it("행을 누르면 그 러너와 Stats 기간으로 Runs 를 연다", async (context) => {
    const page = await openPage(context);
    await page.goto(`/stats?ws=${workspaceId}&days=7`);
    await hydrated(page);

    const breakdown = page.getByRole("table", { name: "러너별 끝난 런, 성공률, 리드 타임" });
    await breakdown
      .getByRole("row")
      .filter({ hasText: "runner-a" })
      .getByRole("cell")
      .first()
      .click();

    await page.waitForURL(/\/runs\?/);
    const search = new URL(page.url()).searchParams;
    expect(search.get("runner")).toBe("runner-a");
    expect(search.get("days")).toBe("7");
    expect(search.get("ws")).toBe(workspaceId);
    await expect
      .poll(() => page.getByRole("combobox", { name: runs.list.runnerLabel }).textContent())
      .toContain("runner-a");
    expect(await page.getByRole("group", { name: runs.conditions.label }).count()).toBe(0);
    const period = page
      .getByRole("tablist", { name: domain.period.label })
      .getByRole("tab", { name: "7일" });
    expect(await period.getAttribute("aria-selected")).toBe("true");
    expect(await page.getByRole("option").allTextContents()).toEqual([
      expect.stringContaining("ACME-1"),
    ]);
  });

  it("키보드로 행 링크에 가서 Enter 를 누르면 그 조건으로 Runs 를 연다", async (context) => {
    const page = await openPage(context);
    await page.goto(`/stats?ws=${workspaceId}&by=trackerProject`);
    await hydrated(page);

    const link = page
      .getByRole("link", { name: stats.openRuns.replace("{name}", "Web") })
      .and(page.locator(":focus"));
    for (let i = 0; i < 80 && (await link.count()) === 0; i += 1) await page.keyboard.press("Tab");
    expect(await link.count()).toBe(1);
    await page.keyboard.press("Enter");

    await page.waitForURL(/\/runs\?/);
    expect(new URL(page.url()).searchParams.get("days")).toBe("14");
    const conditions = page.getByRole("group", { name: runs.conditions.label });
    await conditions.getByRole("button", { name: "프로젝트: Web 조건 지우기" }).waitFor();
    expect(await page.getByRole("option").count()).toBe(2);
  });
});

describe("Stats 배치(브라우저, 0093)", () => {
  async function layout(context: TestContext, width: number) {
    const page = await openPage(context, width);
    await page.goto(`/stats?ws=${workspaceId}`);
    await hydrated(page);
    const tiles = await page
      .getByRole("region", { name: stats.figures.label, exact: true })
      .getByRole("group")
      .evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().top));
    const chart = await page
      .getByRole("region", { name: stats.throughput.title, exact: true })
      .boundingBox();
    const failures = await page
      .getByRole("region", { name: stats.failures.title, exact: true })
      .boundingBox();
    const rightEdges = await page.evaluate(() => {
      const header = document.querySelector("main header");
      const picker = document.querySelector("[data-period-picker]");
      const failuresCard = document.querySelector("[data-change-fade] section[aria-label] ~ div");
      if (header === null || picker === null) return null;
      const headerRight =
        header.getBoundingClientRect().right - parseFloat(getComputedStyle(header).paddingRight);
      return {
        header: headerRight,
        picker: picker.getBoundingClientRect().right,
        body: failuresCard?.getBoundingClientRect().right ?? 0,
      };
    });
    await page.context().close();
    return {
      tileRows: new Set(tiles.map((top) => Math.round(top))).size,
      sideBySide: chart !== null && failures !== null && Math.abs(chart.y - failures.y) < 1,
      chartRatio: chart !== null && failures !== null ? chart.width / failures.width : 0,
      rightEdges,
    };
  }

  it("넓으면 숫자 카드 가로 넷, 차트와 실패 이유는 1.4:1 로 나란히, 본문 오른쪽 끝은 머리 줄 오른쪽 끝과 맞는다(GAN-125 E11)", async (context) => {
    const wide = await layout(context, 1728);
    expect(wide.tileRows).toBe(1);
    expect(wide.sideBySide).toBe(true);
    expect(wide.chartRatio).toBeCloseTo(1.4, 1);
    expect(wide.rightEdges).not.toBeNull();
    expect(wide.rightEdges?.picker).toBeCloseTo(wide.rightEdges?.header ?? 0, 0);
    expect(wide.rightEdges?.body).toBeCloseTo(wide.rightEdges?.header ?? 0, 0);
  });

  it("중간 폭은 숫자 카드 2×2, 차트와 실패 이유는 위아래로 쌓는다", async (context) => {
    const middle = await layout(context, 800);
    expect(middle.tileRows).toBe(2);
    expect(middle.sideBySide).toBe(false);
  });

  it("본문이 480px 이하일 때만 숫자 카드를 한 줄에 하나씩 둔다", async (context) => {
    expect((await layout(context, 640)).tileRows).toBe(2);
    expect((await layout(context, 400)).tileRows).toBe(4);
  });

  async function breakdownScroll(context: TestContext, width: number) {
    const page = await openPage(context, width);
    await page.goto(`/stats?ws=${workspaceId}`);
    await hydrated(page);
    const region = page.getByRole("region", {
      name: "러너별 끝난 런, 성공률, 리드 타임",
      exact: true,
    });
    const result = {
      hint: await page.getByText(stats.scrollHint).isVisible(),
      pageOverflow: await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      ),
      region,
      page,
    };
    return result;
  }

  it("나눠 보기 표가 본문에 들어가면 스크롤 영역도 안내도 없다", async (context) => {
    const wide = await breakdownScroll(context, 1280);
    await expect.poll(() => wide.region.count()).toBe(0);
    expect([wide.hint, wide.pageOverflow]).toEqual([false, 0]);
    await wide.page.context().close();
  });

  it("나눠 보기 표가 본문보다 넓으면 표만 옆으로 넘어가고 키보드로 닿는 영역과 안내가 생긴다", async (context) => {
    const narrow = await breakdownScroll(context, 400);
    await expect.poll(() => narrow.region.count()).toBe(1);
    expect([narrow.hint, narrow.pageOverflow]).toEqual([true, 0]);
    expect(await narrow.region.getAttribute("tabindex")).toBe("0");
    const [scrollWidth, clientWidth] = await narrow.region.evaluate((el) => [
      el.scrollWidth,
      el.clientWidth,
    ]);
    expect(scrollWidth).toBeGreaterThan(clientWidth);
    await narrow.page.context().close();
  });
});

describe("Stats 날짜별 표(브라우저, 0093)", () => {
  it("좁은 폭에서 '표로 보기'로 펼친 표는 표만 옆으로 넘어가고 페이지는 넘치지 않는다", async (context) => {
    const page = await openPage(context, 320);
    await page.goto(`/stats?ws=${workspaceId}`);
    await hydrated(page);
    await page.getByRole("button", { name: stats.throughput.showTable }).click();
    await page.getByRole("region", { name: stats.throughput.tableCaption, exact: true }).waitFor();
    const scroller = await page.evaluate(() => {
      let el: Element | null = document.querySelector('[role="tablist"]');
      while (
        el !== null &&
        !(el.scrollHeight > el.clientHeight && getComputedStyle(el).overflow === "auto")
      )
        el = el.parentElement;
      return el === null ? 0 : el.scrollWidth - el.clientWidth;
    });
    expect(scroller).toBe(0);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      ),
    ).toBe(0);
  });
});

describe("Stats 접힌 날짜별 표(브라우저, 0093)", () => {
  it("표를 접어 두면 '표로 보기' 다음 Tab 이 바로 'Failed 런 보기'로 간다", async (context) => {
    const page = await openPage(context);
    await page.goto(`/stats?ws=${workspaceId}`);
    await hydrated(page);
    await focusByTab(page, stats.throughput.showTable);
    await page.keyboard.press("Tab");
    expect(await page.evaluate(() => document.activeElement?.textContent?.trim())).toBe(
      stats.failures.openRuns,
    );
  });
});

describe("Stats 기간 바꾸기 움직임(브라우저, GAN-125 E11)", () => {
  it("기간을 바꾸면 숫자 카드와 막대가 durationReducedFade 로 흐려졌다 바뀐다", async (context) => {
    const page = await openPage(context);
    await page.goto(`/stats?ws=${workspaceId}`);
    await hydrated(page);
    await page.evaluate(() => {
      const calls: Array<{ opacity: string; duration: number }> = [];
      // oxlint-disable-next-line typescript/unbound-method
      const original = Element.prototype.animate;
      Element.prototype.animate = function animate(keyframes, options) {
        if (this.hasAttribute("data-change-fade")) {
          const frames = Array.isArray(keyframes) ? {} : (keyframes ?? {});
          calls.push({
            opacity: JSON.stringify(frames["opacity"] ?? null),
            duration: typeof options === "number" ? options : Number(options?.duration ?? 0),
          });
        }
        return original.call(this, keyframes, options);
      };
      Object.assign(globalThis, { changeFadeCalls: calls });
    });

    await page
      .getByRole("tablist", { name: domain.period.label })
      .getByRole("tab", { name: "7일" })
      .click();
    await page.waitForURL(/days=7/);

    await expect
      .poll(() => page.evaluate(() => JSON.stringify(globalThis.changeFadeCalls ?? [])))
      .toBe(JSON.stringify([{ opacity: "[0.4,1]", duration: 150 }]));
    const faded = page.locator("[data-change-fade]");
    expect(
      await faded.getByRole("region", { name: stats.figures.label, exact: true }).count(),
    ).toBe(1);
    expect(
      await faded.getByRole("region", { name: stats.throughput.title, exact: true }).count(),
    ).toBe(1);
  });
});

describe("Stats 'Failed 런 보기'(브라우저, 0093)", () => {
  it("누르는 영역은 글자 폭이고 높이 24px 이상이다(GAN-125 E5)", async (context) => {
    const page = await openPage(context);
    await page.goto(`/stats?ws=${workspaceId}&days=30`);
    await hydrated(page);

    const box = await page.getByRole("link", { name: stats.failures.openRuns }).evaluate((link) => {
      const range = document.createRange();
      range.selectNodeContents(link);
      return {
        link: link.getBoundingClientRect().width,
        text: range.getBoundingClientRect().width,
        height: link.getBoundingClientRect().height,
        parent: link.parentElement?.getBoundingClientRect().width ?? 0,
      };
    });
    expect(box.link).toBeCloseTo(box.text, 0);
    expect(box.link).toBeLessThan(box.parent);
    expect(box.height).toBeGreaterThanOrEqual(24);
  });

  it("누르면 Stats 기간의 '문제' 탭으로 Runs 를 열고, 따로 조건 칩을 두지 않아 툴바가 밀리지 않는다(GAN-140 M6, GAN-146 S1)", async (context) => {
    const page = await openPage(context);
    await page.goto(`/runs?ws=${workspaceId}&days=30`);
    await hydrated(page);
    const viewTabs = page.getByRole("tablist", { name: runs.views.label });
    const plainTop = (await viewTabs.boundingBox())?.y ?? Number.NaN;

    await page.goto(`/stats?ws=${workspaceId}&days=30`);
    await hydrated(page);
    await page.getByRole("link", { name: stats.failures.openRuns }).click();

    await page.waitForURL(/\/runs\?/);
    const search = new URL(page.url()).searchParams;
    expect(search.get("view")).toBe("problem");
    expect(search.get("f")).toBeNull();
    expect(search.get("days")).toBe("30");
    expect(search.get("ws")).toBe(workspaceId);
    await page.getByRole("option").filter({ hasText: "ACME-2" }).waitFor();
    expect(await page.getByRole("option").allTextContents()).toEqual([
      expect.stringContaining("ACME-2"),
    ]);
    const problemTab = viewTabs.getByRole("tab", { selected: true });
    expect(await problemTab.textContent()).toMatch(new RegExp(`^${runs.views.problem}`));
    expect(stats.failures.openRuns).toBe(`${runs.views.problem} 런 보기`);
    expect(await page.getByRole("group", { name: runs.conditions.label }).count()).toBe(0);
    await problemTab.hover();
    await expect
      .poll(() => page.getByRole("tooltip").textContent())
      .toBe(runs.views.problemKinds.failed.replace("{count}", "1"));
    expect(
      Math.abs(((await viewTabs.boundingBox())?.y ?? Number.NaN) - plainTop),
    ).toBeLessThanOrEqual(1);
  });
});

describe("Stats 전체 보기의 Workspace 탭(브라우저, GAN-31)", () => {
  const tabs = (page: Page) => page.getByRole("tablist", { name: shellJson.workspace.pick });
  const inParam = (page: Page) => () => new URL(page.url()).searchParams.get("in");
  const switcherAll = (page: Page) =>
    page.getByRole("button", {
      name: shellJson.workspace.switch.replace("{workspace}", shellJson.workspace.all),
    });
  const endedText = (page: Page) => () =>
    page.getByRole("group", { name: stats.figures.ended }).textContent();
  const selectedTab = (page: Page) => () =>
    tabs(page).getByRole("tab", { selected: true }).textContent();

  async function openAll(page: Page, path = "/stats?ws=all"): Promise<void> {
    await page.goto(path);
    await hydrated(page);
  }

  it("기억 없이 열면 사이드바는 전체이고 첫 Workspace 탭과 그 통계가 보이며, 안내 문구가 없다", async (context) => {
    const page = await openPage(context);
    await openAll(page);
    await switcherAll(page).waitFor();
    await expect.poll(inParam(page)).toBe(workspaceId);
    expect(
      (await tabs(page).getByRole("tab").allInnerTexts()).map((tab) =>
        tab.replace(/\d+$/, "").trim(),
      ),
    ).toEqual(["Acme", "Ops"]);
    await expect.poll(selectedTab(page)).toMatch(/^Acme/);
    await expect.poll(endedText(page)).toBe(`${stats.figures.ended}2`);
    expect(await page.getByText("통계는 Workspace마다 봐요").count()).toBe(0);
  });

  it("둘째 탭을 누르면 주소에 남고, 새로고침해도 남고, 뒤로 가면 첫 탭이다", async (context) => {
    const page = await openPage(context);
    await openAll(page);
    await expect.poll(inParam(page)).toBe(workspaceId);
    await tabs(page).getByRole("tab", { name: /^Ops/ }).click();
    await expect.poll(inParam(page)).toBe(opsWorkspace);
    expect(new URL(page.url()).searchParams.get("ws")).toBe("all");
    await expect.poll(endedText(page)).toBe(`${stats.figures.ended}1`);
    await switcherAll(page).waitFor();

    await page.reload();
    await hydrated(page);
    await expect.poll(endedText(page)).toBe(`${stats.figures.ended}1`);
    await expect.poll(selectedTab(page)).toMatch(/^Ops/);

    await page.goBack();
    await expect.poll(inParam(page)).toBe(workspaceId);
    await expect.poll(endedText(page)).toBe(`${stats.figures.ended}2`);
    await switcherAll(page).waitFor();
  });

  it("고른 탭을 기억해 in 없이 다시 와도 그 탭을 열고, 없는 in 은 무시한다", async (context) => {
    const page = await openPage(context);
    await openAll(page, "/stats?ws=all&in=ws-gone");
    await expect.poll(inParam(page)).toBe(workspaceId);

    await tabs(page).getByRole("tab", { name: /^Ops/ }).click();
    await expect.poll(endedText(page)).toBe(`${stats.figures.ended}1`);
    await page.goto("/?ws=all");
    await hydrated(page);
    await openAll(page);
    await expect.poll(inParam(page)).toBe(opsWorkspace);

    await openAll(page, "/stats?ws=all&in=ws-gone");
    await expect.poll(inParam(page)).toBe(opsWorkspace);
    await expect.poll(endedText(page)).toBe(`${stats.figures.ended}1`);
  });

  it("기간과 나눠 보기를 바꿔도 같은 탭이고, Runs 로 가는 링크는 고른 Workspace 를 지킨다", async (context) => {
    const page = await openPage(context);
    await openAll(page, `/stats?ws=all&in=${opsWorkspace}`);
    await page
      .getByRole("tablist", { name: domain.period.label })
      .getByRole("tab", { name: "7일" })
      .click();
    await page.waitForURL(/days=7/);
    expect(inParam(page)()).toBe(opsWorkspace);
    await expect.poll(selectedTab(page)).toMatch(/^Ops/);

    await page
      .getByRole("tablist", { name: stats.dimension.label })
      .getByRole("tab", { name: stats.dimension.agent })
      .click();
    await page.waitForURL(/by=agent/);
    expect(inParam(page)()).toBe(opsWorkspace);
    await expect.poll(selectedTab(page)).toMatch(/^Ops/);

    await page
      .getByRole("tablist", { name: stats.dimension.label })
      .getByRole("tab", { name: stats.dimension.runner })
      .click();
    const breakdown = page.getByRole("table", { name: "러너별 끝난 런, 성공률, 리드 타임" });
    await breakdown
      .getByRole("row")
      .filter({ hasText: "runner-a" })
      .getByRole("cell")
      .first()
      .click();
    await page.waitForURL(/\/runs\?/);
    const search = new URL(page.url()).searchParams;
    expect(search.get("ws")).toBe("all");
    expect(search.get("in")).toBe(opsWorkspace);
    expect(search.get("runner")).toBe("runner-a");
    await page.getByRole("option").first().waitFor();
    expect(await page.getByRole("option").allTextContents()).toEqual([
      expect.stringContaining("OPS-1"),
    ]);
  });

  it("제목과 탭 묶음은 세로 가운데가 맞고, 사이는 12px이다", async (context) => {
    const page = await openPage(context);
    await openAll(page);
    await expect.poll(endedText(page)).toBe(`${stats.figures.ended}2`);
    const heading = await page.getByRole("heading", { level: 1, name: stats.title }).boundingBox();
    const tablist = await tabs(page).boundingBox();
    if (heading === null || tablist === null) throw new Error("no box");
    const middle = (box: { y: number; height: number }) => box.y + box.height / 2;
    expect(Math.abs(middle(heading) - middle(tablist))).toBeLessThanOrEqual(1);
    expect(Math.abs(tablist.x - (heading.x + heading.width) - 12)).toBeLessThanOrEqual(1);
  });
});

async function focusByTab(page: Page, name: string): Promise<void> {
  for (let i = 0; i < 80; i += 1) {
    await page.keyboard.press("Tab");
    const focused = page.getByRole("button", { name, exact: true }).and(page.locator(":focus"));
    if ((await focused.count()) === 1) return;
  }
  throw new Error(`Tab 으로 "${name}" 버튼에 가지 못했어요`);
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
  saveMapping(db, { connection, trackerProject, runnerProject, agent });
  saveAutoAssignLabel(db, { workspaceId, connection, labelId: toLabelId("factory") });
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
    projects: [{ id: runnerProject, displayName: "acme/web", setupState: "ready" as const }],
    assignmentBlocked: false,
  });

  const key = toTicketKey("ACME-1");
  const assigned = assignRun(db, {
    ticket: { connection, key },
    trackerProject,
    runnerProject,
    agent,
    runnerId,
  });
  if (!assigned.ok) throw new Error(`assign ${key} failed: ${assigned.reason}`);
  ok(
    changeRunState(db, assigned.run.id, {
      to: "running",
      started: {
        worktree: toWorktreeRef("wt-acme-1"),
        branch: "acme/wt-acme-1",
        agentRef: toAgentRef("agent-wt-acme-1"),
      },
    }),
  );
  ok(
    changeRunState(db, assigned.run.id, {
      to: "ended",
      agentResult: "reported-success",
      prState: "merged",
    }),
  );
  seedEarlierFailure(db);
  seedOpsWorkspace(db);
}

function seedOpsWorkspace(db: Database): void {
  saveWorkspace(db, { id: opsWorkspace, name: "Ops" }, new Date(Date.now() + 60_000));
  saveWorkspaceTrackerProject(db, {
    workspaceId: opsWorkspace,
    connection,
    projectId: opsProject,
    name: "Ops",
    inProgressStateId: toTrackerStateId("in-progress"),
  });
  saveMapping(db, { connection, trackerProject: opsProject, runnerProject, agent });
  const assigned = assignRun(db, {
    ticket: { connection, key: toTicketKey("OPS-1") },
    trackerProject: opsProject,
    runnerProject,
    agent,
    runnerId,
  });
  if (!assigned.ok) throw new Error(`assign OPS-1 failed: ${assigned.reason}`);
  ok(
    changeRunState(db, assigned.run.id, {
      to: "running",
      started: {
        worktree: toWorktreeRef("wt-ops-1"),
        branch: "ops/wt-ops-1",
        agentRef: toAgentRef("agent-wt-ops-1"),
      },
    }),
  );
  ok(
    changeRunState(db, assigned.run.id, {
      to: "ended",
      agentResult: "reported-success",
      prState: "merged",
    }),
  );
}

function seedEarlierFailure(db: Database): void {
  const tenDaysAgo = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000);
  const assigned = assignRun(db, {
    ticket: { connection, key: toTicketKey("ACME-2") },
    trackerProject,
    runnerProject,
    agent,
    runnerId,
    now: tenDaysAgo,
  });
  if (!assigned.ok) throw new Error(`assign ACME-2 failed: ${assigned.reason}`);
  ok(
    changeRunState(
      db,
      assigned.run.id,
      {
        to: "running",
        started: {
          worktree: toWorktreeRef("wt-acme-2"),
          branch: "acme/wt-acme-2",
          agentRef: toAgentRef("agent-wt-acme-2"),
        },
      },
      new Date(tenDaysAgo.getTime() + 60_000),
    ),
  );
  ok(
    changeRunState(
      db,
      assigned.run.id,
      { to: "ended", agentResult: "reported-failure", prState: "none" },
      new Date(tenDaysAgo.getTime() + 20 * 60_000),
    ),
  );
}

function ok(result: { ok: true } | { ok: false; error: unknown }): void {
  if (!result.ok) throw new Error(`state change failed: ${JSON.stringify(result.error)}`);
}

async function hydrated(page: Page): Promise<void> {
  await page.waitForFunction(() => "__TSR_ROUTER__" in globalThis);
  await page.waitForLoadState("networkidle");
}
