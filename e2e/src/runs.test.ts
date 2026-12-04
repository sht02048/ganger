import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  toAgentId,
  toAgentRef,
  toCodeHostKind,
  toLabelId,
  toPullRequestId,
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
  listRuns,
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
  updateRunRecords,
} from "@ganger/db";
import type { Database } from "@ganger/db";
import { chromium } from "playwright-core";
import type { Browser, Page } from "playwright-core";
import type { Plugin, ViteDevServer } from "vite";
import { afterAll, beforeAll, describe, expect, it, onTestFailed } from "vitest";
import type { TestContext } from "vitest";
import runsJson from "../../apps/web/messages/ko/runs.json" with { type: "json" };
import runJson from "../../apps/web/messages/ko/run.json" with { type: "json" };
import shellJson from "../../apps/web/messages/ko/shell.json" with { type: "json" };
import { connection, fakeKind, trackerProject, workspaceId } from "./browser/fixtures.js";
import { waitForScreenQuerySettled } from "./query-settled.js";
import { startWebServer } from "./web-server.js";

const webRoot = fileURLToPath(new URL("../../apps/web", import.meta.url));
const adaptersModule = join(webRoot, "src/server/adapters.ts");
const fakeAdaptersModule = fileURLToPath(new URL("./browser/fake-adapters.ts", import.meta.url));
const resultsDir = fileURLToPath(new URL("../test-results", import.meta.url));

const onlineRunner = toRunnerId("runner-a");
const offlineRunner = toRunnerId("runner-b");
const runnerProject = toRunnerProjectId("fake:acme/web");
const agent = toAgentId("claude");
const encryptionKey = new Uint8Array(32).fill(7);
const runningKey = "ACME-RUN";
const runningTitle = "Retry failed payment webhooks";
const endedRunCount = 55;
const endedPageSize = 50;
const runsListKey = ["runs", "list"];
const opsWorkspace = toWorkspaceId("ws-ops");
const opsProject = toTrackerProjectId("tp-ops");
const opsEndedKey = "OPS-END-1";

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
  dir = mkdtempSync(join(tmpdir(), "ganger-runs-"));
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

  const warm = await browser.newPage({ baseURL: baseUrl, locale: "ko-KR" });
  warm.setDefaultTimeout(110_000);
  await openRuns(warm);
  await warm.close();
}, 240_000);

afterAll(async () => {
  await browser?.close();
  await web?.close();
  db?.$client.close();
  delete process.env["DATABASE_PATH"];
  delete process.env["ENCRYPTION_KEY"];
  if (dir !== undefined) rmSync(dir, { recursive: true, force: true });
});

describe("Runs 화면(브라우저, 0056)", () => {
  it("'자세히 보기'를 누르면 문서를 다시 읽지 않고 Run 상세로 간다", async (context) => {
    const page = await newPage(context, { width: 1280, height: 900 });
    await openRuns(page);
    await runningLine(page).click();
    await page.evaluate(() => {
      Object.assign(globalThis, { runsDocumentMarker: true });
    });

    await page.getByRole("link", { name: runsJson.panel.openDetail }).click();
    await page.waitForURL(/\/runs\/[^/?]+/);
    await page.getByRole("heading", { name: runningTitle }).first().waitFor();

    expect(await page.evaluate(() => "runsDocumentMarker" in globalThis)).toBe(true);
  });

  it("'자세히 보기'를 수정키로 누르면 지금 화면은 그대로 두고 새 탭으로 연다(0166)", async (context) => {
    const page = await newPage(context, { width: 1280, height: 900 });
    await openRuns(page);
    await runningLine(page).click();
    const listUrl = page.url();
    const opened = page.context().waitForEvent("page");
    await page
      .getByRole("link", { name: runsJson.panel.openDetail })
      .click({ modifiers: ["ControlOrMeta"] });
    const tab = await opened;
    await tab.waitForURL(/\/runs\/[^/?]+/);
    await tab.close();
    expect(page.url()).toBe(listUrl);
  });

  it("끝난 런은 50개부터 보이고, 아래로 내리면 이어서 불러온다(0173)", async (context) => {
    const page = await newPage(context, { width: 1280, height: 900 });
    await openRuns(page);
    const endedRows = page.getByRole("option", { name: /^ACME-END-/ });
    await expect.poll(() => endedRows.count()).toBeGreaterThanOrEqual(endedPageSize);

    await page.getByRole("button", { name: runsJson.endedRuns.loadMore }).scrollIntoViewIfNeeded();

    await expect.poll(() => endedRows.count()).toBe(endedRunCount);
    expect(await page.getByRole("button", { name: runsJson.endedRuns.loadMore }).count()).toBe(0);
  });

  it("넓으면 자리를 기다리는 카드가 오른쪽, 좁으면 맨 위이고 가로로 넘치지 않는다(0173)", async (context) => {
    const layoutAt = async (width: number) => {
      const page = await newPage(context, { width, height: 900 });
      await openRuns(page);
      await page.locator("[data-waiting-card]").waitFor();
      return page.evaluate(() => {
        const box = (selector: string) => {
          const element = document.querySelector(selector);
          if (element === null) throw new Error(`${selector} not found`);
          return element.getBoundingClientRect();
        };
        const waiting = box("[data-waiting-card]");
        const cards = box("[data-runner-cards]");
        return {
          overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          waitingRight: waiting.left >= cards.right,
          waitingAbove: waiting.bottom <= cards.top,
        };
      });
    };
    expect(await layoutAt(1440)).toEqual({ overflow: 0, waitingRight: true, waitingAbove: false });
    for (const width of [600, 400, 320])
      expect(await layoutAt(width)).toEqual({
        overflow: 0,
        waitingRight: false,
        waitingAbove: true,
      });
  });

  it("런을 누르면 패널이 열리고 sel 로 남으며, 닫으면 누른 행으로 포커스가 돌아온다(0173)", async (context) => {
    const page = await newPage(context, { width: 1280, height: 900 });
    await openRuns(page);
    await runningLine(page).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("link", { name: runsJson.panel.openDetail }).waitFor();
    await expect.poll(() => new URL(page.url()).searchParams.has("sel")).toBe(true);

    await page.getByRole("button", { name: runsJson.panel.close }).click();
    await dialog.waitFor({ state: "detached" });
    await expect
      .poll(() => runningLine(page).evaluate((line) => line === document.activeElement))
      .toBe(true);

    await runningLine(page).click();
    await expect.poll(() => new URL(page.url()).searchParams.has("sel")).toBe(true);
    await page.reload();
    await waitForScreenQuerySettled(page, runsListKey);
    await dialog.getByRole("link", { name: runsJson.panel.openDetail }).waitFor();

    await page.getByRole("button", { name: runsJson.panel.close }).click();
    await expect.poll(() => new URL(page.url()).searchParams.has("sel")).toBe(false);
    await page.getByRole("dialog").waitFor({ state: "detached" });
  });

  it("끝난 런 행은 클릭·Space·Enter 로 패널을 열고, 방향키만으로는 열지 않는다(0173)", async (context) => {
    const page = await newPage(context, { width: 1280, height: 900 });
    await openRuns(page);
    const rows = page
      .getByRole("listbox", { name: runsJson.endedRuns.listLabel })
      .getByRole("option");
    const dialog = page.getByRole("dialog");
    const close = async () => {
      await page.getByRole("button", { name: runsJson.panel.close }).click();
      await dialog.waitFor({ state: "detached" });
    };

    await rows.first().click();
    await dialog.waitFor();
    await close();

    await rows.first().focus();
    await page.keyboard.press("ArrowDown");
    await page.waitForTimeout(200);
    expect(await dialog.count()).toBe(0);
    await page.keyboard.press("Space");
    await dialog.waitFor();
    await close();

    await rows.first().focus();
    await page.keyboard.press("Enter");
    await dialog.waitFor();
    expect(new URL(page.url()).searchParams.has("sel")).toBe(true);
  });

  it("400px 에서 PR 의 CI 실패·충돌·뒤처짐이 Runs 행과 Run 상세에서 넘치지 않는다(0150)", async (context) => {
    const ended = listRuns(db)
      .flatMap((run) => (run.state === "ended" ? [run] : []))
      .sort((a, b) => b.endedAt.getTime() - a.endedAt.getTime())
      .at(0);
    if (ended === undefined) throw new Error("no ended run");
    const { id } = ended;
    const key = ended.ticket.key;
    db.$client
      .prepare(
        `UPDATE runs SET agent_result = 'reported-success', pr_state = 'open',
          started_at = ended_at - 60000, runner_id = ?, worktree_ref = 'wt-pr-signals',
          worktree_removed_at = NULL, worktree_kept = NULL,
          branch = 'feat/pr-signals', agent_ref = 'agent-pr-signals' WHERE id = ?`,
      )
      .run(onlineRunner, id);
    updateRunRecords(db, id, {
      pullRequest: {
        id: toPullRequestId("12"),
        displayId: "#12",
        url: "https://code.example.com/acme/web/pull/12",
        ci: "failure",
        checkedAt: new Date(),
        signals: {
          open: true,
          headCommit: "abc",
          ciFailed: true,
          checkTotal: 12,
          failedCount: 2,
          failedChecks: ["browser-shard-with-a-long-check-name", "static"],
          checksTruncated: false,
          conflict: true,
          behindBy: 18,
        },
      },
    });
    const overflow = (page: Page) =>
      page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );

    const page = await newPage(context, { width: 400, height: 900 });
    await openRuns(page);
    const row = page.getByRole("option", { name: new RegExp(`^${key}(\\D|$)`) });
    await row
      .getByText(`${runsJson.word["needs-review"]} · ${runsJson.reason["ci-failed"]}`)
      .first()
      .waitFor();
    expect(await overflow(page)).toBe(0);

    await page.goto(`/runs/${id}`);
    await page.getByRole("tab", { name: runJson.tabs.info }).click();
    await page.getByText(runJson.pr.hasConflict, { exact: true }).waitFor();
    await page
      .getByText(/browser-shard-with-a-long-check-name/)
      .first()
      .waitFor();
    expect(await overflow(page)).toBe(0);
  });

  it("끝난 런 표의 PR 링크는 새 탭으로 열고 패널을 열지 않으며, Tab 으로 닿는다(0184)", async (context) => {
    const ended = listRuns(db)
      .flatMap((run) => (run.state === "ended" ? [run] : []))
      .sort((a, b) => b.endedAt.getTime() - a.endedAt.getTime())
      .at(1);
    if (ended === undefined) throw new Error("no ended run");
    const prUrl = "https://code.example.com/acme/web/pull/184";
    updateRunRecords(db, ended.id, {
      pullRequest: {
        id: toPullRequestId("184"),
        displayId: "#184",
        url: prUrl,
        ci: "success",
        checkedAt: new Date(),
        signals: null,
      },
    });

    const page = await newPage(context, { width: 1280, height: 900 });
    await page
      .context()
      .route("https://code.example.com/**", (route) =>
        route.fulfill({ contentType: "text/html", body: "<title>PR</title>" }),
      );
    await page.goto(`/runs?ws=${workspaceId}&view=all`);
    await waitForScreenQuerySettled(page, runsListKey);
    const row = page.getByRole("option", { name: new RegExp(`^${ended.ticket.key}(\\D|$)`) });
    const link = row.getByRole("link", { name: "PR #184" });
    await link.waitFor();

    const [clicked] = await Promise.all([page.context().waitForEvent("page"), link.click()]);
    await clicked.waitForLoadState();
    expect(clicked.url()).toBe(prUrl);
    await clicked.close();
    expect(await page.getByRole("dialog").count()).toBe(0);
    expect(new URL(page.url()).searchParams.has("sel")).toBe(false);

    await row.focus();
    await page.keyboard.press("Tab");
    await expect
      .poll(() => page.evaluate(() => document.activeElement?.textContent))
      .toBe("PR #184");
    const [pressed] = await Promise.all([
      page.context().waitForEvent("page"),
      page.keyboard.press("Enter"),
    ]);
    await pressed.close();
    expect(await page.getByRole("dialog").count()).toBe(0);
    expect(new URL(page.url()).searchParams.has("sel")).toBe(false);
  });

  it("머리글과 첫 행 사이에 8px 을 두고, 머리글을 숨긴 좁은 폭에서는 빈 틈을 남기지 않는다(0141)", async (context) => {
    const headGapAt = async (width: number) => {
      const page = await newPage(context, { width, height: 900 });
      await openRuns(page);
      const list = page.getByRole("listbox", { name: runsJson.endedRuns.listLabel });
      await list.getByRole("option").first().waitFor();
      return list.evaluate((listbox) => {
        const table = listbox.parentElement;
        const head = listbox.previousElementSibling;
        const firstRow = listbox.querySelector('[role="option"]');
        if (table === null || head === null || firstRow === null)
          throw new Error("runs table not found");
        const rowTop = firstRow.getBoundingClientRect().top;
        return {
          headShown: getComputedStyle(head).display !== "none",
          belowHead: Math.round(rowTop - head.getBoundingClientRect().bottom),
          belowTableTop: Math.round(rowTop - table.getBoundingClientRect().top),
        };
      });
    };

    const wide = await headGapAt(1440);
    expect(wide).toMatchObject({ headShown: true, belowHead: 8 });

    const narrow = await headGapAt(400);
    expect(narrow).toMatchObject({ headShown: false, belowTableTop: 0 });
  });

  it("Settings 메뉴는 1100px 에서 본문 왼쪽에, 800px 에서 본문 위 한 줄에 둔다(0119·0214)", async (context) => {
    const boxes = async (width: number) => {
      const page = await newPage(context, { width, height: 900 });
      await page.goto(`/settings/connections?ws=${workspaceId}`);
      await page.waitForFunction(() => "__TSR_ROUTER__" in globalThis);
      await page.locator('main nav[aria-label="Settings 메뉴"]').waitFor();
      await page.locator("main section#linear").waitFor();
      return page.evaluate(() => {
        const nav = document.querySelector('main nav[aria-label="Settings 메뉴"]');
        const first = document.querySelector("main section#linear");
        if (nav === null || first === null) throw new Error("settings layout not found");
        const box = (element: Element) => {
          const { x, y, width, height } = element.getBoundingClientRect();
          return { x, y, width, height };
        };
        return { nav: box(nav), first: box(first) };
      });
    };

    const wide = await boxes(1100);
    expect(wide.nav.x + wide.nav.width).toBeLessThanOrEqual(wide.first.x);

    const narrow = await boxes(800);
    expect(narrow.nav.y + narrow.nav.height).toBeLessThanOrEqual(narrow.first.y);
  });

  it("레일의 Runner Issue 점은 글자와 바탕의 대비가 4.5:1 이상이다", async (context) => {
    const page = await newPage(context, { width: 1280, height: 900 });
    await openRuns(page);
    const dot = page.locator("[data-issues]");
    expect(await dot.textContent()).toBe("1");

    const ratio = await dot.evaluate((element) => {
      const style = getComputedStyle(element);
      const canvas = document.createElement("canvas");
      canvas.width = 1;
      canvas.height = 1;
      const context2d = canvas.getContext("2d", { willReadFrequently: true });
      if (context2d === null) throw new Error("no 2d context");
      const luminance = (color: string): number => {
        context2d.clearRect(0, 0, 1, 1);
        context2d.fillStyle = color;
        context2d.fillRect(0, 0, 1, 1);
        const [r = 0, g = 0, b = 0] = context2d.getImageData(0, 0, 1, 1).data;
        const linear = (channel: number) => {
          const c = channel / 255;
          return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
        };
        return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
      };
      const text = luminance(style.color);
      const background = luminance(style.backgroundColor);
      return (Math.max(text, background) + 0.05) / (Math.min(text, background) + 0.05);
    });
    expect(ratio).toBeGreaterThanOrEqual(4.5);
  });
});

describe("Runs 조건(브라우저, 0075)", () => {
  it("조건에 맞는 런이 없으면 조건 때문이라고 알린다", async (context) => {
    const page = await newPage(context, { width: 1280, height: 900 });
    await page.goto(`/runs?ws=${workspaceId}&agent=codex`);
    await page.waitForFunction(() => "__TSR_ROUTER__" in globalThis);
    await page.getByText(runsJson.endedRuns.emptyWithConditions).waitFor();
    expect(await page.getByRole("option").count()).toBe(0);
  });
});

describe("Runs 전체 보기의 Workspace 탭(브라우저, GAN-31)", () => {
  const tabs = (page: Page) => page.getByRole("tablist", { name: shellJson.workspace.pick });
  const inParam = (page: Page) => () => new URL(page.url()).searchParams.get("in");
  const switcherAll = (page: Page) =>
    page.getByRole("button", {
      name: fill(shellJson.workspace.switch, { workspace: shellJson.workspace.all }),
    });
  const acmeRow = (page: Page) =>
    page.getByRole("option", { name: new RegExp(`^ACME-END-${endedRunCount - 1}\\b`) });
  const opsRow = (page: Page) => page.getByRole("option", { name: new RegExp(`^${opsEndedKey}`) });
  const selectedTab = (page: Page) => tabs(page).getByRole("tab", { selected: true }).textContent();

  async function openAll(page: Page, path = "/runs?ws=all"): Promise<void> {
    await page.goto(path);
    await hydrated(page);
  }

  it("기억 없이 열면 사이드바는 전체이고 첫 Workspace 탭과 그 런이 보이며, 안내 문구가 없다", async (context) => {
    const page = await newPage(context, { width: 1280, height: 900 });
    await openAll(page);
    await switcherAll(page).waitFor();
    await expect.poll(inParam(page)).toBe(workspaceId);
    expect(
      (await tabs(page).getByRole("tab").allInnerTexts()).map((tab) =>
        tab.replace(/\d+$/, "").trim(),
      ),
    ).toEqual(["Acme", "Ops"]);
    await expect.poll(() => selectedTab(page)).toMatch(/^Acme/);
    await runningLine(page).waitFor();
    await acmeRow(page).waitFor();
    expect(await opsRow(page).count()).toBe(0);
    expect(await page.getByText("런은 Workspace를 골라야 보여요").count()).toBe(0);
  });

  it("둘째 탭을 누르면 주소에 남고, 새로고침해도 남고, 뒤로 가면 첫 탭이다", async (context) => {
    const page = await newPage(context, { width: 1280, height: 900 });
    await openAll(page);
    await expect.poll(inParam(page)).toBe(workspaceId);
    await tabs(page).getByRole("tab", { name: /^Ops/ }).click();
    await expect.poll(inParam(page)).toBe(opsWorkspace);
    expect(new URL(page.url()).searchParams.get("ws")).toBe("all");
    await opsRow(page).waitFor();
    expect(await acmeRow(page).count()).toBe(0);
    await switcherAll(page).waitFor();

    await page.reload();
    await hydrated(page);
    await opsRow(page).waitFor();
    await expect.poll(() => selectedTab(page)).toMatch(/^Ops/);

    await page.goBack();
    await expect.poll(inParam(page)).toBe(workspaceId);
    await acmeRow(page).waitFor();
    await switcherAll(page).waitFor();
  });

  it("고른 탭을 기억해 in 없이 다시 와도 그 탭을 열고, 없는 in 은 무시한다", async (context) => {
    const page = await newPage(context, { width: 1280, height: 900 });
    await openAll(page, "/runs?ws=all&in=ws-gone");
    await expect.poll(inParam(page)).toBe(workspaceId);
    await acmeRow(page).waitFor();

    await tabs(page).getByRole("tab", { name: /^Ops/ }).click();
    await opsRow(page).waitFor();
    await page.goto("/?ws=all");
    await hydrated(page);
    await openAll(page);
    await expect.poll(inParam(page)).toBe(opsWorkspace);
    await opsRow(page).waitFor();

    await openAll(page, "/runs?ws=all&in=ws-gone");
    await expect.poll(inParam(page)).toBe(opsWorkspace);
    await opsRow(page).waitFor();
  });

  it("조건 칩을 지워도, 런 패널을 열고 닫아도, Run 상세에 갔다가 뒤로 와도 같은 탭이다", async (context) => {
    const page = await newPage(context, { width: 1280, height: 900 });
    await openAll(page, `/runs?ws=all&in=${opsWorkspace}&runner=${onlineRunner}&f=failed`);
    const conditions = page.getByRole("group", { name: runsJson.conditions.label });
    await conditions
      .getByRole("button", {
        name: fill(runsJson.conditions.remove, {
          condition: fill(runsJson.conditions.runner, { name: onlineRunner }),
        }),
      })
      .click();
    await expect.poll(() => new URL(page.url()).searchParams.get("runner")).toBeNull();
    expect(inParam(page)()).toBe(opsWorkspace);
    await conditions
      .getByRole("button", {
        name: fill(runsJson.conditions.remove, { condition: runsJson.conditions.failed }),
      })
      .click();
    await expect.poll(() => new URL(page.url()).searchParams.get("f")).toBeNull();
    expect(inParam(page)()).toBe(opsWorkspace);
    await expect.poll(() => selectedTab(page)).toMatch(/^Ops/);

    await opsRow(page).click();
    await expect.poll(() => new URL(page.url()).searchParams.get("sel")).not.toBeNull();
    expect(inParam(page)()).toBe(opsWorkspace);
    await page.getByRole("button", { name: runsJson.panel.close }).click();
    await expect.poll(() => new URL(page.url()).searchParams.get("sel")).toBeNull();
    expect(inParam(page)()).toBe(opsWorkspace);

    await opsRow(page).click();
    const detail = page.getByRole("link", { name: runsJson.panel.openDetail });
    expect(new URL((await detail.getAttribute("href")) ?? "", baseUrl).searchParams.get("in")).toBe(
      opsWorkspace,
    );
    await detail.click();
    await page.waitForURL(/\/runs\/[^/?]+/);
    const detailUrl = new URL(page.url());
    expect(detailUrl.searchParams.get("ws")).toBe("all");
    expect(detailUrl.searchParams.get("in")).toBe(opsWorkspace);

    const back = page.getByRole("link", { name: runJson.backTo.runs });
    expect(new URL((await back.getAttribute("href")) ?? "", baseUrl).searchParams.get("in")).toBe(
      opsWorkspace,
    );
    await back.click();
    await page.waitForURL((url) => url.pathname === "/runs");
    expect(inParam(page)()).toBe(opsWorkspace);
    await opsRow(page).waitFor();
    await expect.poll(() => selectedTab(page)).toMatch(/^Ops/);
  });

  it("Tickets 에서 고른 탭과 Runs 에서 고른 탭은 화면마다 따로 기억한다", async (context) => {
    const page = await newPage(context, { width: 1280, height: 900 });
    await openAll(page, "/tickets?ws=all");
    await expect.poll(inParam(page)).toBe(workspaceId);
    await tabs(page).getByRole("tab", { name: /^Ops/ }).click();
    await expect.poll(inParam(page)).toBe(opsWorkspace);

    await openAll(page, `/runs?ws=all&in=${opsWorkspace}`);
    await opsRow(page).waitFor();
    await tabs(page).getByRole("tab", { name: /^Acme/ }).click();
    await expect.poll(inParam(page)).toBe(workspaceId);
    await acmeRow(page).waitFor();

    await openAll(page, "/tickets?ws=all");
    await expect.poll(inParam(page)).toBe(opsWorkspace);
    await openAll(page, "/runs?ws=all");
    await expect.poll(inParam(page)).toBe(workspaceId);
    await acmeRow(page).waitFor();
  });

  it("제목과 탭 묶음은 세로 가운데가 맞고, 사이는 12px이다", async (context) => {
    const page = await newPage(context, { width: 1280, height: 900 });
    await openAll(page);
    await acmeRow(page).waitFor();
    const heading = await page
      .getByRole("heading", { level: 1, name: runsJson.title })
      .boundingBox();
    const tablist = await tabs(page).boundingBox();
    if (heading === null || tablist === null) throw new Error("no box");
    const middle = (box: { y: number; height: number }) => box.y + box.height / 2;
    expect(Math.abs(middle(heading) - middle(tablist))).toBeLessThanOrEqual(1);
    expect(Math.abs(tablist.x - (heading.x + heading.width) - 12)).toBeLessThanOrEqual(1);
  });
});

function fill(message: string, values: Record<string, string>): string {
  return message.replace(/\{(\w+)\}/g, (all, name: string) => values[name] ?? all);
}

async function hydrated(page: Page): Promise<void> {
  await page.waitForFunction(() => "__TSR_ROUTER__" in globalThis);
  await page.waitForLoadState("networkidle");
}

async function newPage(
  context: TestContext,
  viewport: { width: number; height: number },
): Promise<Page> {
  const browserContext = await browser.newContext({
    baseURL: baseUrl,
    locale: "ko-KR",
    timezoneId: "UTC",
    viewport,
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

function runningLine(page: Page) {
  return page.locator("[data-runner-cards]").getByRole("button", { name: runningKey });
}

async function openRuns(page: Page): Promise<void> {
  await page.goto(`/runs?ws=${workspaceId}`);
  await waitForScreenQuerySettled(page, runsListKey);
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
  for (const [id, online] of [
    [onlineRunner, true],
    [offlineRunner, false],
  ] as const) {
    saveRunner(db, { id, kind: toRunnerKind("fake"), name: id, config: {}, capacity: 4 });
    recordRunnerCheck(db, {
      runnerId: id,
      online,
      checkedAt: new Date(),
      error: null,
      projects: [{ id: runnerProject, displayName: "acme/web", setupState: "ready" as const }],
      assignmentBlocked: false,
    });
  }

  const start = Date.now() - (endedRunCount + 10) * 60_000;
  for (let i = 0; i < endedRunCount; i += 1) {
    const at = new Date(start + i * 60_000);
    const id = assign(db, `ACME-END-${i}`, at);
    ok(changeRunState(db, id, { to: "ended", agentResult: "canceled", prState: "none" }, at));
  }
  saveWorkspace(db, { id: opsWorkspace, name: "Ops" }, new Date(Date.now() + 60_000));
  saveWorkspaceTrackerProject(db, {
    workspaceId: opsWorkspace,
    connection,
    projectId: opsProject,
    name: "Ops",
    inProgressStateId: toTrackerStateId("in-progress"),
  });
  saveMapping(db, { connection, trackerProject: opsProject, runnerProject, agent });
  const opsAt = new Date(start - 60_000);
  const opsEnded = assign(db, opsEndedKey, opsAt, undefined, opsProject);
  ok(
    changeRunState(
      db,
      opsEnded,
      {
        to: "running",
        started: {
          worktree: toWorktreeRef("wt-ops-end-1"),
          branch: "ops/wt-ops-end-1",
          agentRef: toAgentRef("agent-wt-ops-end-1"),
        },
      },
      opsAt,
    ),
  );
  ok(
    changeRunState(
      db,
      opsEnded,
      { to: "ended", agentResult: "reported-failure", prState: "none" },
      opsAt,
    ),
  );
  const running = assign(db, runningKey, new Date(), runningTitle);
  ok(
    changeRunState(db, running, {
      to: "running",
      started: {
        worktree: toWorktreeRef("wt-acme-run"),
        branch: "acme/wt-acme-run",
        agentRef: toAgentRef("agent-wt-acme-run"),
      },
    }),
  );
}

function assign(
  db: Database,
  key: string,
  now: Date,
  ticketTitle?: string,
  project = trackerProject,
) {
  const assigned = assignRun(db, {
    ticket: { connection, key: toTicketKey(key) },
    ...(ticketTitle === undefined ? {} : { ticketTitle }),
    trackerProject: project,
    runnerProject,
    agent,
    runnerId: onlineRunner,
    now,
  });
  if (!assigned.ok) throw new Error(`assign ${key} failed: ${assigned.reason}`);
  return assigned.run.id;
}

function ok(result: { ok: true } | { ok: false; error: unknown }): void {
  if (!result.ok) throw new Error(`state change failed: ${JSON.stringify(result.error)}`);
}
