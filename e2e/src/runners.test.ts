import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  toAgentId,
  toCodeHostKind,
  toLabelId,
  toRunnerId,
  toRunnerKind,
  toRunnerProjectId,
  toTrackerStateId,
} from "@ganger/core";
import {
  SecretBox,
  migrate,
  openDatabase,
  recordProviderUsage,
  recordRunnerCheck,
  saveAutoAssignLabel,
  saveCodeHostConnection,
  saveMapping,
  saveRunner,
  saveTrackerConnection,
  saveWorkspace,
  saveWorkspaceTrackerProject,
  toCodeHostConnectionId,
} from "@ganger/db";
import type { Database } from "@ganger/db";
import { chromium } from "playwright-core";
import type { Browser, Page } from "playwright-core";
import type { Plugin, ViteDevServer } from "vite";
import { afterAll, beforeAll, describe, expect, it, onTestFailed } from "vitest";
import runnerSetup from "../../apps/web/messages/ko/runnerSetup.json" with { type: "json" };
import runners from "../../apps/web/messages/ko/runners.json" with { type: "json" };
import runsJson from "../../apps/web/messages/ko/runs.json" with { type: "json" };
import { connection, fakeKind, trackerProject, workspaceId } from "./browser/fixtures.js";
import { startWebServer } from "./web-server.js";

const webRoot = fileURLToPath(new URL("../../apps/web", import.meta.url));
const adaptersModule = join(webRoot, "src/server/adapters.ts");
const fakeAdaptersModule = fileURLToPath(new URL("./browser/fake-adapters.ts", import.meta.url));
const resultsDir = fileURLToPath(new URL("../test-results", import.meta.url));

const encryptionKey = new Uint8Array(32).fill(7);

const longRunnerName = "build-runner-with-a-very-long-name-for-the-acme-staging-cluster";
const longRunner = toRunnerId("runner-long");
const longProject = "acme/a-very-long-repository-name-that-does-not-fit-in-one-card-line";
const longProjectId = toRunnerProjectId(`github:${longProject}`);
const selectedRunner = toRunnerId("runner-z");
const passingRunner = toRunnerId("runner-pass");
const fillerCount = 8;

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
  dir = mkdtempSync(join(tmpdir(), "ganger-runners-"));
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

describe("Runners 목록 + 패널(브라우저, 0057·0071)", () => {
  it("sel 로 러너를 골라 들어오면 그 행을 고르고 포커스하고 패널에 그 러너를 보인다", async (context) => {
    const page = await openPage(context.task.name, { width: 1280, height: 600 });
    await page.goto(`/runners?ws=${workspaceId}&sel=${selectedRunner}`);
    await hydrated(page);

    const list = page.getByRole("listbox", { name: runners.listLabel });
    const row = list.getByRole("option").filter({ has: page.locator(`#runner-${selectedRunner}`) });
    await expect.poll(async () => row.evaluate((el) => el === document.activeElement)).toBe(true);
    expect(await row.getAttribute("aria-selected")).toBe("true");
    const panel = page.getByRole("region", { name: runners.panel.label });
    expect(
      await panel.getByRole("heading", { level: 2, name: "runner-z", exact: true }).isVisible(),
    ).toBe(true);
    const box = await row.boundingBox();
    expect(box?.y ?? -1).toBeGreaterThanOrEqual(0);
    expect((box?.y ?? Number.POSITIVE_INFINITY) + (box?.height ?? 0)).toBeLessThanOrEqual(601);
  });

  it("행을 누르면 패널과 주소의 sel 이 그 러너로 바뀐다", async (context) => {
    const page = await openPage(context.task.name, { width: 1280, height: 800 });
    await page.goto(`/runners?ws=${workspaceId}`);
    await hydrated(page);

    await page
      .getByRole("option")
      .filter({ has: page.locator(`#runner-${longRunner}`) })
      .click();
    const panel = page.getByRole("region", { name: runners.panel.label });
    await panel.getByRole("heading", { level: 2, name: longRunnerName, exact: true }).waitFor();
    await expect.poll(() => new URL(page.url()).searchParams.get("sel")).toBe(longRunner);
    expect(await panel.getByRole("button", { name: runners.panel.recheck }).count()).toBe(1);
    expect(await panel.getByRole("region", { name: runners.panel.fix.offline.title }).count()).toBe(
      0,
    );
  });

  it("긴 러너 이름과 긴 확인 항목 이름을 패널 안에서 자르지 않고 줄을 바꾼다", async (context) => {
    const page = await openPage(context.task.name, { width: 1280, height: 800 });
    await page.goto(`/runners?ws=${workspaceId}&sel=${longRunner}`);
    await hydrated(page);

    const panel = page.getByRole("region", { name: runners.panel.label });
    const longCheckName = `GitHub push · ${longProject}`;
    const checkName = panel.getByText(longCheckName, { exact: true });
    const title = panel.getByRole("heading", { name: longRunnerName, exact: true });
    await checkName.waitFor();

    const panelBox = await panel.boundingBox();
    for (const [target, text] of [
      [checkName, longCheckName],
      [title, longRunnerName],
    ] as const) {
      const layout = await textLayout(page, "aside", text);
      expect(layout.whiteSpace).not.toBe("nowrap");
      expect(layout.textOverflow).not.toBe("ellipsis");
      expect(layout.overflowing).toBe(false);
      expect(layout.lines).toBeGreaterThan(1);
      const box = await target.boundingBox();
      expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(
        (panelBox?.x ?? 0) + (panelBox?.width ?? 0),
      );
    }
  });

  it("문제 러너의 해결 상자에서 다시 확인을 누르면 확인을 요청했다고 알린다", async (context) => {
    const page = await openPage(context.task.name, { width: 1280, height: 800 });
    await page.goto(`/runners?ws=${workspaceId}&sel=${selectedRunner}`);
    await hydrated(page);

    const panel = page.getByRole("region", { name: runners.panel.label });
    const fix = panel.getByRole("region", { name: runners.panel.fix.offline.title });
    await fix.getByRole("button", { name: runners.panel.recheck }).click();
    await expect
      .poll(async () => panel.getByRole("status").textContent())
      .toBe(runners.panel.recheckStatus.requested);
  });

  it("모두 통과한 확인 항목은 한 줄로 접혀 있고 눌러 펼치고 접는다(0165)", async (context) => {
    const page = await openPage(context.task.name, { width: 1440, height: 900 });
    await page.goto(`/runners?ws=${workspaceId}&sel=${passingRunner}`);
    await hydrated(page);

    const panel = page.getByRole("region", { name: runners.panel.label });
    const summary = panel.getByRole("button", {
      name: runners.panel.checksAllPassed.replace("{count}", "2"),
    });
    const line = panel.getByText("Orca 상시 서비스", { exact: true });
    expect(await summary.getAttribute("aria-expanded")).toBe("false");
    expect(await line.count()).toBe(0);
    await summary.click();
    await line.waitFor();
    expect(await summary.getAttribute("aria-expanded")).toBe("true");
    await summary.click();
    await line.waitFor({ state: "detached" });
    expect(await summary.getAttribute("aria-expanded")).toBe("false");
  });

  it("확인 항목의 다시 확인을 누르면 결과가 올 때까지 확인 중과 경과 시간을 보인다 (0096)", async (context) => {
    const page = await openPage(context.task.name, { width: 1280, height: 800 });
    await page.goto(`/runners?ws=${workspaceId}&sel=${longRunner}`);
    await hydrated(page);

    const panel = page.getByRole("region", { name: runners.panel.label });
    await panel.getByRole("button", { name: runners.panel.recheck }).click();
    await panel.getByText("1분 미만", { exact: true }).waitFor();
    expect(await panel.getByRole("button", { name: runners.panel.checking }).isDisabled()).toBe(
      true,
    );
  });
});

describe("Runners 다듬기(브라우저, GAN-125)", () => {
  it("패널의 'Runs에서 보기'는 누르는 영역이 글자 폭이고 높이 24px 이상이다(E5)", async (context) => {
    const page = await openPage(context.task.name, { width: 1280, height: 800 });
    await page.goto(`/runners?ws=${workspaceId}&sel=${longRunner}`);
    await hydrated(page);

    const panel = page.getByRole("region", { name: runners.panel.label });
    const box = await panel.getByRole("link", { name: runners.panel.viewRuns }).evaluate((link) => {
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

  it("'Runs에서 보기'로 연 Runs 는 러너 조건 칩 줄 없이 러너 고르기 칸 하나로 조건을 보이고, 툴바 y가 다른 진입과 같다(GAN-146 S5)", async (context) => {
    const page = await openPage(context.task.name, { width: 1280, height: 800 });
    const toolbarTop = async () =>
      (await page.getByRole("tablist", { name: runsJson.views.label }).boundingBox())?.y ??
      Number.NaN;
    await page.goto(`/runs?ws=${workspaceId}`);
    await hydrated(page);
    const plainTop = await toolbarTop();

    await page.goto(`/runners?ws=${workspaceId}&sel=${longRunner}`);
    await hydrated(page);
    await page
      .getByRole("region", { name: runners.panel.label })
      .getByRole("link", { name: runners.panel.viewRuns })
      .click();
    await page.waitForURL(/\/runs\?/);
    await hydrated(page);
    expect(new URL(page.url()).searchParams.get("runner")).toBe(longRunner);
    await expect
      .poll(() => page.getByRole("combobox", { name: runsJson.list.runnerLabel }).textContent())
      .toContain(longRunnerName);
    expect(await page.getByRole("group", { name: runsJson.conditions.label }).count()).toBe(0);
    expect(Math.abs((await toolbarTop()) - plainTop)).toBeLessThanOrEqual(1);
  });

  it("900px에서 행의 문제 문장이 말줄임 없이 보인다(E9)", async (context) => {
    const page = await openPage(context.task.name, { width: 900, height: 800 });
    await page.goto(`/runners?ws=${workspaceId}&sel=${selectedRunner}`);
    await hydrated(page);

    const row = page.getByRole("option").filter({ has: page.locator(`#runner-${selectedRunner}`) });
    const sentence = row.locator("[data-runner-sentence] > *");
    expect(await sentence.textContent()).toBe(runners.row.offline);
    const layout = await sentence.evaluate((node) => ({
      textOverflow: getComputedStyle(node).textOverflow,
      clipped: node.scrollWidth > node.clientWidth + 1,
    }));
    expect(layout).toEqual({ textOverflow: "clip", clipped: false });
  });

  it("900px에서 행의 문제 문장이 자리·사용량 열과 겹치지 않는다(GAN-140 M3)", async (context) => {
    const page = await openPage(context.task.name, { width: 900, height: 800 });
    await page.goto(`/runners?ws=${workspaceId}&sel=${selectedRunner}`);
    await hydrated(page);

    const row = page.getByRole("option").filter({ has: page.locator(`#runner-${selectedRunner}`) });
    const boxes = await row.locator('[data-columns="responsive"]').evaluate((grid) => {
      const sentence = grid.querySelector("[data-runner-sentence] > *");
      if (sentence === null) throw new Error("runner sentence not found");
      const range = document.createRange();
      range.selectNodeContents(sentence);
      const text = [...range.getClientRects()].map((rect) => ({
        left: rect.left,
        right: rect.right,
        top: rect.top,
        bottom: rect.bottom,
      }));
      const cells = [...grid.children].slice(1, 3).map((cell) => {
        const rect = cell.getBoundingClientRect();
        return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom };
      });
      return { text, cells };
    });
    expect(boxes.text.length).toBeGreaterThan(0);
    const overlaps = boxes.text.flatMap((line) =>
      boxes.cells.filter(
        (cell) =>
          line.left < cell.right - 1 &&
          cell.left < line.right - 1 &&
          line.top < cell.bottom - 1 &&
          cell.top < line.bottom - 1,
      ),
    );
    expect({ overlaps, boxes }).toMatchObject({ overlaps: [] });
  });

  it("러너 추가 패널은 열면 제목에 포커스하고, 이 방법으로 계속이 주 버튼, 주소 직접 입력은 보조 링크, 범례는 누를 수 없는 글이다(E8)", async (context) => {
    const page = await openPage(context.task.name, { width: 1280, height: 900 });
    await page.goto(`/runners?ws=${workspaceId}`);
    await hydrated(page);

    await page.getByRole("link", { name: runners.add, exact: true }).click();
    const title = page.locator("[data-add-runner-title]");
    await expect.poll(() => title.evaluate((el) => el === document.activeElement)).toBe(true);
    expect(await title.textContent()).toBe(runners.add);

    const panel = page.getByRole("region", { name: runners.add });
    const proceed = panel.getByRole("button", { name: runnerSetup.choose.continue });
    expect(await proceed.getAttribute("data-variant")).toBe("primary");
    expect(
      await page.getByRole("link", { name: runners.add, exact: true }).getAttribute("data-variant"),
    ).toBe("secondary");
    const direct = panel.getByRole("link", { name: runnerSetup.choose.directLink });
    const look = await direct.evaluate((link) => ({
      weight: getComputedStyle(link).fontWeight,
      underline: getComputedStyle(link).textDecorationLine,
    }));
    expect(look).toEqual({ weight: "400", underline: "none" });
    const legend = panel.locator("[data-step-legend]");
    expect(await legend.locator("[data-chip-swatch]").count()).toBe(2);
    expect(
      await legend.evaluate((node) =>
        [...node.querySelectorAll("*")].some(
          (child) => getComputedStyle(child).borderRadius !== "0px" && child.textContent !== "",
        ),
      ),
    ).toBe(false);
  });
});

describe("Runners 다시 그리기(브라우저, 0092)", () => {
  it("1280px에서 행의 세 칸이 열 머리와 같은 x에서 시작하고 목록은 900px를 넘지 않는다", async (context) => {
    const page = await openPage(context.task.name, { width: 1280, height: 800 });
    await page.goto(`/runners?ws=${workspaceId}&sel=${longRunner}`);
    await hydrated(page);

    const header = page
      .getByRole("main")
      .locator("span")
      .filter({ hasText: new RegExp(`^${runners.columns.capacity}$`) })
      .first();
    const usageHeader = page.getByText(runners.columns.usage, { exact: true });
    const row = page.getByRole("option").filter({ has: page.locator(`#runner-${longRunner}`) });
    const capacityCells = row.getByRole("img", { name: "2자리 중 0자리 사용" });
    const meter = row.getByRole("meter");
    const [headerBox, usageHeaderBox, capacityBox, meterBox, listBox] = await Promise.all([
      header.boundingBox(),
      usageHeader.boundingBox(),
      capacityCells.boundingBox(),
      meter.boundingBox(),
      page.getByRole("listbox", { name: runners.listLabel }).boundingBox(),
    ]);
    expect(Math.round(capacityBox?.x ?? -1)).toBe(Math.round(headerBox?.x ?? -2));
    expect(Math.round(meterBox?.x ?? -1)).toBe(Math.round(usageHeaderBox?.x ?? -2));
    expect(listBox?.width ?? Number.POSITIVE_INFINITY).toBeLessThanOrEqual(900);
  });

  it("한도에 닿은 창은 막대 아래 작은 글로 초기화 시각과 함께 알린다(0165)", async (context) => {
    const page = await openPage(context.task.name, { width: 1280, height: 1000 });
    await page.goto(`/runners?ws=${workspaceId}&sel=${longRunner}`);
    await hydrated(page);

    const panel = page.getByRole("region", { name: runners.panel.label });
    await panel.getByRole("meter").first().waitFor();
    expect(await panel.getByText(runners.panel.usage.atLimit, { exact: false }).count()).toBe(1);
  });

  it("열 머리와 첫 행 사이에 8px 을 두고, 열 머리를 숨긴 좁은 폭에서는 빈 틈을 남기지 않는다(0141)", async (context) => {
    const headGapAt = async (width: number) => {
      const page = await openPage(`${context.task.name}-${width}`, { width, height: 800 });
      await page.goto(`/runners?ws=${workspaceId}&sel=${longRunner}`);
      await hydrated(page);
      return page.getByRole("listbox", { name: runners.listLabel }).evaluate((listbox) => {
        const table = listbox.parentElement;
        const headFrame = listbox.previousElementSibling;
        const head = headFrame?.querySelector('[data-columns="head"]') ?? null;
        const firstRow = listbox.querySelector('[role="option"]');
        if (table === null || head === null || firstRow === null)
          throw new Error("runners table not found");
        const rowTop = firstRow.getBoundingClientRect().top;
        return {
          headShown: getComputedStyle(head).display !== "none",
          belowHead: Math.round(rowTop - head.getBoundingClientRect().bottom),
          belowTableTop: Math.round(rowTop - table.getBoundingClientRect().top),
        };
      });
    };

    expect(await headGapAt(1280)).toMatchObject({ headShown: true, belowHead: 8 });
    expect(await headGapAt(400)).toMatchObject({ headShown: false, belowTableTop: 0 });
  });

  it("400px에서 페이지가 가로로 넘치지 않는다", async (context) => {
    const page = await openPage(context.task.name, { width: 400, height: 800 });
    await page.goto(`/runners?ws=${workspaceId}&sel=${longRunner}`);
    await hydrated(page);

    const overflow: unknown = await page.evaluate(
      "document.documentElement.scrollWidth - document.documentElement.clientWidth",
    );
    expect(overflow).toBe(0);
    expect(await page.getByText(runners.columns.usage, { exact: true }).isVisible()).toBe(false);
  });

  it("넓은 창에서 목록이 패널 바로 앞까지 채우고, 어느 폭에서도 가로로 넘치지 않는다(0101)", async (context) => {
    const layoutAt = async (width: number) => {
      const page = await openPage(`${context.task.name}-${String(width)}`, { width, height: 900 });
      await page.goto(`/runners?ws=${workspaceId}`);
      await hydrated(page);
      const layout = await page.evaluate(() => {
        const list = document.querySelector('[role="listbox"]');
        const panel = document.querySelector("main aside");
        if (list === null || panel === null) throw new Error("runners layout not found");
        const listBox = list.getBoundingClientRect();
        const panelBox = panel.getBoundingClientRect();
        return {
          overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          gap: Math.round(panelBox.left - listBox.right),
          beside: panelBox.top < listBox.bottom && panelBox.left > listBox.left,
        };
      });
      await page.context().close();
      return layout;
    };

    const wide = await layoutAt(1728);
    expect(wide).toMatchObject({ overflow: 0, beside: true });
    expect(wide.gap).toBeLessThanOrEqual(64);
    for (const width of [1280, 900, 400]) {
      expect((await layoutAt(width)).overflow).toBe(0);
    }
  });
});

interface TextLayout {
  whiteSpace: string;
  textOverflow: string;
  overflowing: boolean;
  lines: number;
}

async function textLayout(page: Page, scope: string, text: string): Promise<TextLayout> {
  const raw: unknown = await page.evaluate(`(() => {
    const el = [...document.querySelectorAll(${JSON.stringify(`${scope} h2, ${scope} span`)})].find(
      (e) => e.textContent === ${JSON.stringify(text)},
    );
    if (el === undefined) return null;
    const style = getComputedStyle(el);
    return {
      whiteSpace: style.whiteSpace,
      textOverflow: style.textOverflow,
      overflowing: el.scrollWidth > el.clientWidth,
      lines: Math.round(el.getBoundingClientRect().height / Number.parseFloat(style.lineHeight)),
    };
  })()`);
  if (
    typeof raw !== "object" ||
    raw === null ||
    !("whiteSpace" in raw && typeof raw.whiteSpace === "string") ||
    !("textOverflow" in raw && typeof raw.textOverflow === "string") ||
    !("overflowing" in raw && typeof raw.overflowing === "boolean") ||
    !("lines" in raw && typeof raw.lines === "number")
  ) {
    throw new Error(`unexpected layout: ${JSON.stringify(raw)}`);
  }
  return {
    whiteSpace: raw.whiteSpace,
    textOverflow: raw.textOverflow,
    overflowing: raw.overflowing,
    lines: raw.lines,
  };
}

async function openPage(
  testName: string,
  viewport: { width: number; height: number },
): Promise<Page> {
  const browserContext = await browser.newContext({ baseURL: baseUrl, locale: "ko-KR", viewport });
  const page = await browserContext.newPage();
  page.setDefaultTimeout(30_000);
  onTestFailed(async () => {
    mkdirSync(resultsDir, { recursive: true });
    const name = testName.replace(/[^\p{L}\p{N}_-]+/gu, "-");
    await page.screenshot({ path: join(resultsDir, `${name}.png`), fullPage: true });
  });
  return page;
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
  saveMapping(db, {
    connection,
    trackerProject,
    runnerProject: longProjectId,
    agent: toAgentId("claude"),
  });
  saveAutoAssignLabel(db, { workspaceId, connection, labelId: toLabelId("factory") });

  saveRunner(db, {
    id: longRunner,
    kind: toRunnerKind("fake"),
    name: longRunnerName,
    config: {},
    capacity: 2,
  });
  recordRunnerCheck(db, {
    runnerId: longRunner,
    online: true,
    checkedAt: new Date(),
    error: null,
    projects: [{ id: longProjectId, displayName: longProject, setupState: "ready" as const }],
    assignmentBlocked: false,
    prerequisites: [
      {
        id: `github-push:${longProjectId}`,
        name: `GitHub push access: ${longProject}`,
        satisfied: false,
        hint: null,
        blocksAssignment: false,
        project: longProjectId,
        failure: { kind: "auth", reason: `Permission to ${longProject}.git denied to someone.` },
      },
    ],
  });

  recordProviderUsage(db, {
    runnerId: longRunner,
    readAt: new Date(),
    reading: {
      kind: "read",
      providers: [
        {
          provider: "claude",
          status: "ok",
          windows: [
            { kind: "session", usedPercent: 100, resetsAt: new Date(Date.now() + 60 * 60_000) },
            { kind: "weekly", usedPercent: 42, resetsAt: null },
          ],
        },
      ],
    },
  });

  saveRunner(db, {
    id: passingRunner,
    kind: toRunnerKind("fake"),
    name: "runner-pass",
    config: {},
    capacity: 2,
  });
  recordRunnerCheck(db, {
    runnerId: passingRunner,
    online: true,
    checkedAt: new Date(),
    error: null,
    projects: null,
    assignmentBlocked: false,
    prerequisites: [
      {
        id: "orca-service",
        name: "Orca service",
        satisfied: true,
        hint: null,
        blocksAssignment: false,
      },
      {
        id: "claude-code",
        name: "Claude Code",
        satisfied: true,
        hint: null,
        blocksAssignment: false,
      },
    ],
  });

  for (let i = 0; i < fillerCount; i += 1) {
    saveRunner(db, {
      id: toRunnerId(`runner-${String(i)}`),
      kind: toRunnerKind("fake"),
      name: `runner-${String(i)}`,
      config: {},
      capacity: 2,
    });
  }
  saveRunner(db, {
    id: selectedRunner,
    kind: toRunnerKind("fake"),
    name: "runner-z",
    config: {},
    capacity: 2,
  });
}

async function hydrated(page: Page): Promise<void> {
  await page.waitForFunction(() => "__TSR_ROUTER__" in globalThis);
  await page.waitForLoadState("networkidle");
}
