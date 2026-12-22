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
  forgetWebhookReceipt,
  getAutoAssignLabel,
  getInstallSettings,
  getWorkspaceBrief,
  getMapping,
  getWorkspaceTrackerProject,
  migrate,
  openDatabase,
  recordRunnerCheck,
  replaceMapping,
  saveAutoAssignLabel,
  saveCheckedWebhookAddress,
  saveCodeHostConnection,
  saveInstallAddresses,
  saveMapping,
  saveRunner,
  saveTrackerConnection,
  saveWorkspace,
  saveWorkspaceBrief,
  saveWorkspaceTrackerProject,
  toCodeHostConnectionId,
  trackerReadGeneration,
} from "@ganger/db";
import type { Database } from "@ganger/db";
import { chromium } from "playwright-core";
import type { Browser, Locator, Page, Route } from "playwright-core";
import type { Plugin, ViteDevServer } from "vite";
import { afterAll, beforeAll, beforeEach, describe, expect, it, onTestFailed, vi } from "vitest";
import settings from "../../apps/web/messages/ko/settings.json" with { type: "json" };
import runners from "../../apps/web/messages/ko/runners.json" with { type: "json" };
import { connection, fakeKind, trackerProject, workspaceId } from "./browser/fixtures.js";
import { startWebServer } from "./web-server.js";

const webRoot = fileURLToPath(new URL("../../apps/web", import.meta.url));
const adaptersModule = join(webRoot, "src/server/adapters.ts");
const settingsAdaptersModule = fileURLToPath(new URL("./settings-adapters.ts", import.meta.url));
const resultsDir = fileURLToPath(new URL("../test-results", import.meta.url));

const encryptionKey = new Uint8Array(32).fill(7);

let dir: string;
let db: Database;
let web: ViteDevServer;
let baseUrl: string;
let browser: Browser;
let page: Page;

const lockedHost = "settings.example.test";
const projectPath = `/settings/projects/${connection}/${trackerProject}`;
const connectionPath = `/settings/connections/${connection}`;
const tokenOpen = `${settings.github.token} ${settings.github.tokenChange}`;
const keyChange = `${settings.connection.apiKey} ${settings.change}`;

const settingsAdapters: Plugin = {
  name: "e2e-settings-adapters",
  enforce: "pre",
  config: () => ({ server: { allowedHosts: true } }),
  async resolveId(source, importer, options) {
    if (importer === undefined || !source.endsWith("/adapters")) return null;
    const resolved = await this.resolve(source, importer, { ...options, skipSelf: true });
    return resolved?.id === adaptersModule ? settingsAdaptersModule : null;
  },
};

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "ganger-settings-"));
  const dbPath = join(dir, "ganger.db");
  db = openDatabase(dbPath);
  migrate(db);
  seed(db);

  process.env["DATABASE_PATH"] = dbPath;
  process.env["ENCRYPTION_KEY"] = Buffer.from(encryptionKey).toString("base64");
  process.env["GANGER_TAILSCALE_CLI"] = join(dir, "no-tailscale");
  ({ server: web, baseUrl } = await startWebServer({
    plugins: [settingsAdapters],
    cacheDir: join(dir, "vite-cache"),
  }));

  browser = await chromium.launch({
    channel: "chrome",
    args: [`--host-resolver-rules=MAP ${lockedHost} 127.0.0.1`],
  });

  const warm = await browser.newPage({ baseURL: baseUrl, locale: "ko-KR" });
  warm.setDefaultTimeout(110_000);
  await openSettings(warm);
  await warm.close();
}, 240_000);

afterAll(async () => {
  await browser?.close();
  await web?.close();
  db?.$client.close();
  delete process.env["DATABASE_PATH"];
  delete process.env["ENCRYPTION_KEY"];
  delete process.env["GANGER_TAILSCALE_CLI"];
  if (dir !== undefined) rmSync(dir, { recursive: true, force: true });
});

beforeEach(async (context) => {
  page = await browser.newPage({ baseURL: baseUrl, locale: "ko-KR" });
  page.setDefaultTimeout(30_000);
  const current = page;
  onTestFailed(async () => {
    mkdirSync(resultsDir, { recursive: true });
    const name = context.task.name.replace(/[^\p{L}\p{N}_-]+/gu, "-");
    await current.screenshot({ path: join(resultsDir, `${name}.png`), fullPage: true });
  });
});

describe("Settings 페이지(브라우저, 0214)", () => {
  it("/settings 는 일반으로 보내고, 메뉴 링크는 Workspace 를 이어 페이지를 옮기며 지금 페이지를 표시한다", async () => {
    await page.setViewportSize({ width: 1280, height: 700 });
    await openSettings(page);
    await page.waitForURL((url) => url.pathname === "/settings/general");
    const nav = page.getByRole("navigation", { name: settings.nav.label });
    await expect.poll(() => current(nav)).toBe(settings.pages.general);
    await page.evaluate(() => Object.assign(globalThis, { settingsPageMarker: true }));

    await nav.getByRole("link", { name: settings.pages.mcp }).click();
    await page.waitForURL((url) => url.pathname === "/settings/mcp");
    expect(new URL(page.url()).searchParams.get("ws")).toBe(workspaceId);
    await page.getByRole("heading", { level: 1, name: settings.pages.mcp }).waitFor();
    await expect.poll(() => current(nav)).toBe(settings.pages.mcp);
    expect(await page.evaluate(() => "settingsPageMarker" in globalThis)).toBe(true);
    expect(await nav.getByText(settings.navGroups.install).count()).toBe(1);
    expect(await nav.getByRole("link", { name: settings.pages.notifications }).count()).toBe(0);
  });

  it("없어진 /settings/brief 주소는 Workspace 를 이어 일반으로 보낸다", async () => {
    await page.goto(`/settings/brief?ws=${workspaceId}`);
    await page.waitForURL((url) => url.pathname === "/settings/general");
    expect(new URL(page.url()).searchParams.get("ws")).toBe(workspaceId);
    await page
      .getByRole("main")
      .getByRole("button", { name: `${settings.brief.title} ${settings.change}` })
      .waitFor();
  });

  it("예전 /settings#구역 주소는 그 설정이 옮겨 간 페이지로 보낸다", async () => {
    await page.goto(`/settings?ws=${workspaceId}#connections`);
    await page.waitForURL((url) => url.pathname === "/settings/connections");
    await page.getByRole("heading", { level: 1, name: settings.pages.connections }).waitFor();
    await page.goto(`/settings?ws=${workspaceId}#logs`);
    await page.waitForURL((url) => url.pathname === "/settings/server");
    await page.goto(`/settings?ws=${workspaceId}#connection-${connection}`);
    await page.waitForURL((url) => url.pathname === connectionPath);
    expect(new URL(page.url()).searchParams.get("ws")).toBe(workspaceId);
  });

  it("최대 실행 시간은 바꾸기로 열고 칸에서 나가도 저장하지 않으며, 바꾸는 동안 라벨 자리와 줄 높이를 지키고 Enter 로 저장한다(0240)", async () => {
    await openSettings(page, "/settings/general");
    const workspace = page.getByRole("main");
    const change = workspace.getByRole("button", {
      name: `${settings.workspace.maxRun} ${settings.change}`,
    });
    expect(await workspace.getByRole("textbox").count()).toBe(0);
    const label = workspace.getByText(settings.workspace.maxRun, { exact: true });
    const closedLabel = await label.boundingBox();
    const closedRow = await label.locator("xpath=../..").boundingBox();

    await change.click();
    const minutes = workspace.getByRole("textbox", { name: settings.workspace.maxRun });
    await expect.poll(() => minutes.evaluate((el) => el === document.activeElement)).toBe(true);
    expect(await minutes.getAttribute("inputmode")).toBe("numeric");
    const openLabel = await label.boundingBox();
    const openRow = await label.locator("xpath=../..").boundingBox();
    expect(openLabel?.x).toBe(closedLabel?.x);
    expect(openLabel?.y).toBe(closedLabel?.y);
    expect(openRow?.height).toBe(closedRow?.height);

    await minutes.fill("0");
    await workspace.getByRole("button", { name: settings.close }).focus();
    expect(await workspace.getByText(settings.workspace.maxRunInvalid).count()).toBe(0);
    await minutes.press("Enter");
    await workspace.getByText(settings.workspace.maxRunInvalid).waitFor();
    expect(await minutes.getAttribute("aria-invalid")).toBe("true");

    await minutes.fill("90");
    await minutes.press("Enter");
    await workspace.getByRole("status").getByText(settings.saved, { exact: true }).waitFor();
    await expect.poll(focused).toBe(settings.change);
    await workspace.getByText("90분", { exact: true }).waitFor();
    await page.reload();
    await page.waitForFunction(() => "__TSR_ROUTER__" in globalThis);
    await workspace.getByText("90분", { exact: true }).waitFor();
  });

  it("바로 저장하는 스위치는 저장하지 못하면 원래 값으로 되돌리고 이유를 보인다", async () => {
    await openSettings(page, "/settings/mcp");
    const write = page.getByRole("switch", { name: settings.mcp.writeToggle });
    expect(await write.getAttribute("aria-checked")).toBe("false");

    await page.route("**/_serverFn/**", (route) =>
      route.request().method() === "POST" ? route.abort() : route.continue(),
    );
    await write.click();
    await page.getByText(settings.status.reverted, { exact: true }).waitFor();
    await page.getByRole("alert").getByText("저장하지 못해 되돌렸어요", { exact: false }).waitFor();
    expect(await write.getAttribute("aria-checked")).toBe("false");

    await page.unrouteAll();
    await write.click();
    await page.getByText(settings.status.saved, { exact: true }).waitFor();
    expect(await write.getAttribute("aria-checked")).toBe("true");
    await page.reload();
    await page.waitForFunction(() => "__TSR_ROUTER__" in globalThis);
    await expect.poll(() => write.getAttribute("aria-checked")).toBe("true");
  });

  it("비밀값은 펼친 뒤에만 입력칸이 생기고, 새 비밀번호를 권하지 않고 비밀번호 관리자가 건너뛴다", async () => {
    await openSettings(page, "/settings/connections");
    expect(await page.locator('input[type="password"]').count()).toBe(0);
    const github = section(settings.github.label);
    await github.getByRole("button", { name: tokenOpen }).click();
    await page.getByRole("textbox", { name: settings.github.token, exact: true }).waitFor();
    const githubSecrets = await secretAttributes();
    expect(githubSecrets.length).toBe(1);
    await github.getByRole("link", { name: new RegExp(settings.github.guideLink) }).waitFor();
    expect(await github.getByText("mple").count()).toBe(0);
    await github.getByRole("button", { name: settings.close }).click();

    await page.getByRole("button", { name: keyChange }).click();
    const keySecrets = await secretAttributes();
    expect(keySecrets.length).toBe(1);
    for (const secret of [...keySecrets, ...githubSecrets]) {
      expect(secret).toEqual({ autocomplete: "off", onePassword: true, lastPass: "true" });
    }
    expect(await page.getByText("lin_api_example").count()).toBe(0);
  });

  it("옛 /settings/devices 주소는 Workspace 를 이어 모바일로 보낸다", async () => {
    await openSettings(page, "/settings/devices");
    await page.waitForURL(
      (url) => url.pathname === "/settings/mobile" && url.searchParams.get("ws") === workspaceId,
    );
    await page.getByRole("heading", { level: 1, name: settings.pages.mobile }).waitFor();
    const nav = page.getByRole("navigation", { name: settings.nav.label });
    await expect.poll(() => current(nav)).toContain(settings.pages.mobile);
  });

  it("지금 보는 주소로 연 화면에서는 휴대폰에서 열기를 끄지 않고 이유를 알린다", async () => {
    const port = new URL(baseUrl).port;
    saveInstallAddresses(
      db,
      { webAddress: `http://${lockedHost}:${port}`, webhookAddress: null },
      new Date(),
    );
    try {
      await page.goto(`http://${lockedHost}:${port}/settings/mobile?ws=${workspaceId}`);
      await page.waitForFunction(() => "__TSR_ROUTER__" in globalThis);
      await page.waitForLoadState("networkidle");
      const main = page.getByRole("main");
      await main.getByText(`http://${lockedHost}:${port}`).waitFor();
      await main.getByRole("switch", { name: settings.mobile.open }).click();
      await main.getByRole("alert").getByText(settings.mobile.refusal["locks-out"]).waitFor();
      expect(
        await main.getByRole("switch", { name: settings.mobile.open }).getAttribute("aria-checked"),
      ).toBe("true");
      expect(getInstallSettings(db).webAddress).toBe(`http://${lockedHost}:${port}`);
      await shot(page, "settings-row-error-1280");
    } finally {
      saveInstallAddresses(db, { webAddress: null, webhookAddress: null }, new Date());
    }
  });

  it("연결 상자의 webhook 줄은 상태를 보이고 설정은 그 연결의 webhook 단계로 간다", async () => {
    await openSettings(page, "/settings/connections");
    const acme = page.getByRole("group", { name: "Acme", exact: true });
    await acme.getByText(settings.connections.rowOff).waitFor();
    await acme
      .getByRole("link", { name: fill(settings.connections.webhookOnLabel, { name: "Acme" }) })
      .click();
    await page.waitForURL((url) => url.pathname === connectionPath);
    await page.getByRole("heading", { level: 1, name: "Acme" }).waitFor();
    const nav = page.getByRole("navigation", { name: settings.nav.label });
    await expect.poll(() => current(nav)).toContain(settings.pages.connections);
  });

  it("프로젝트 상세의 선택은 고르는 즉시 저장한다", async () => {
    await openSettings(page, "/settings/projects");
    await page.getByRole("main").getByRole("link", { name: /^Web/ }).click();
    await page.waitForURL(/\/settings\/projects\/conn-acme\/tp-web/);
    const crumb = page.locator("header").getByRole("link", { name: settings.pages.projects });
    expect(await crumb.getAttribute("aria-current")).toBeNull();
    expect(await page.getByRole("combobox", { name: /바로 할당 라벨/ }).count()).toBe(0);
    await shot(page, "settings-project-1280");
    const state = page.getByRole("combobox", { name: settings.project.state });
    await state.click();
    await page.getByRole("option", { name: "Todo", exact: true }).click();
    await page.getByText(settings.status.saved, { exact: true }).first().waitFor();
  });

  it("머지 때 바꿀 상태는 고른 상태와 바꾸지 않음을 저장한다", async () => {
    await openSettings(page, projectPath);
    const merged = page.getByRole("combobox", { name: settings.project.mergedState });
    expect(await merged.textContent()).toContain(settings.project.mergedStateKeep);

    await pick(page, settings.project.mergedState, "Todo");
    await vi.waitFor(() => {
      expect(getWorkspaceTrackerProject(db, connection, trackerProject)?.mergedStateId).toBe(
        "todo",
      );
    });

    await pick(page, settings.project.mergedState, settings.project.mergedStateKeep);
    await vi.waitFor(() => {
      expect(getWorkspaceTrackerProject(db, connection, trackerProject)?.mergedStateId).toBeNull();
    });
    await page.reload();
    await merged.waitFor();
    expect(await merged.textContent()).toContain(settings.project.mergedStateKeep);
  });

  it("MCP 페이지는 클라이언트 설정을 탭으로 바꿔 보이고 위험을 도움말로 알린다", async () => {
    await openSettings(page, "/settings/mcp");
    await page.getByText("mcp_servers:", { exact: false }).waitFor();
    await page.getByRole("tab", { name: settings.mcp.json }).click();
    await page.getByText('"mcpServers"', { exact: false }).waitFor();
    await page.getByRole("button", { name: settings.mcp.writeRiskLabel }).hover();
    await page.getByRole("tooltip").getByText("확인을 받는지", { exact: false }).waitFor();
    expect(
      await page.getByRole("tab", { name: settings.mcp.json }).getAttribute("aria-selected"),
    ).toBe("true");
    await shot(page, "settings-mcp-1280");
  });

  it("400px 에서는 메뉴가 가로 칩 줄이 되고 가로로 넘치지 않는다", async () => {
    await page.setViewportSize({ width: 400, height: 900 });
    await openSettings(page, "/settings/general");
    const nav = page.getByRole("navigation", { name: settings.nav.label });
    const first = await nav.getByRole("link", { name: settings.pages.general }).boundingBox();
    const second = await nav.getByRole("link", { name: settings.pages.projects }).boundingBox();
    expect(first?.y).toBe(second?.y);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      400,
    );
    await shot(page, "settings-400");
  });

  it("브라우저의 알림 페이지는 데스크톱 앱에서 받는다는 한 줄을 보인다", async () => {
    await openSettings(page, "/settings/notifications");
    await page.getByText(settings.notifications.browser).waitFor();
    expect(await page.getByRole("switch").count()).toBe(0);
  });
});

describe("Settings 폼과 도움말(브라우저, 0119 리뷰 후속)", () => {
  it("도움말 단추는 눌러도 열리고 다시 누르면 닫힌다", async () => {
    await openSettings(page, "/settings/general");
    const tip = page.getByRole("button", { name: "최대 실행 시간 도움말" });
    await tip.click();
    await page.getByRole("tooltip").getByText("Failed로 끝내요", { exact: false }).waitFor();
    await tip.click();
    await expect.poll(() => page.getByRole("tooltip").filter({ visible: true }).count()).toBe(0);
  });

  it("고친 값이 남은 줄이 펼쳐져 있으면 다른 줄을 펼치기 전에 저장·버리고 옮기기·계속 고치기를 묻는다(F13)", async () => {
    await openSettings(page, "/settings/connections");
    const acme = page.getByRole("group", { name: "Acme", exact: true });
    await acme.getByRole("button", { name: keyChange }).click();
    const key = page.getByRole("textbox", { name: settings.connection.apiKey, exact: true });
    await key.fill("lin_api_draft");
    await page.getByRole("button", { name: tokenOpen }).click();
    await leave(settings.leave.keep);
    expect(await page.getByText("한 번 더 누르면", { exact: false }).count()).toBe(0);
    await expect.poll(() => key.evaluate((el) => el === document.activeElement)).toBe(true);
    expect(await key.inputValue()).toBe("lin_api_draft");
    expect(await page.getByRole("textbox", { name: settings.github.token }).count()).toBe(0);
    await page.getByRole("button", { name: tokenOpen }).click();
    await leave(settings.leave.discard);
    await page.getByRole("textbox", { name: settings.github.token }).waitFor();
    expect(await key.count()).toBe(0);
  });

  it("연결 더하기는 목록을 밀지 않는 오른쪽 Sheet 이고, 키를 비운 채 저장하면 키 칸 아래에 알리며 닫으면 더하기로 포커스를 돌린다(0240)", async () => {
    await openSettings(page, "/settings/connections");
    const linear = section(settings.connections.linear);
    const acme = page.getByRole("group", { name: "Acme", exact: true });
    const before = await acme.boundingBox();
    await linear.getByRole("button", { name: settings.connections.add }).click();
    const sheet = page.getByRole("dialog", { name: settings.connections.addLabel });
    const steps = sheet.getByRole("list", { name: settings.connections.addSteps });
    await expect.poll(() => steps.getByRole("listitem").count()).toBe(3);
    expect(await acme.boundingBox()).toEqual(before);
    const key = sheet.getByRole("textbox", { name: settings.connections.stepKey, exact: true });
    await expect.poll(() => key.evaluate((el) => el === document.activeElement)).toBe(true);
    expect(await key.getAttribute("type")).toBe("password");

    await sheet.getByRole("button", { name: settings.save, exact: true }).click();
    await sheet.getByText(settings.credentials.keyRequired).waitFor();
    await key.fill("lin_api");
    await sheet.getByText(settings.credentials.keyRequired).waitFor({ state: "detached" });
    await key.fill("lin_api_example_new");
    await sheet.getByText(settings.connections.keyCheckedNoName).waitFor();
    await sheet.getByText("••••_new", { exact: true }).waitFor();
    await shot(page, "connection-add-sheet-1280");

    await page.keyboard.press("Escape");
    await sheet.waitFor({ state: "detached" });
    await expect.poll(focused).toBe(settings.connections.add);
  });

  it("GitHub 토큰을 비운 채 저장하면 칸 아래에 토큰을 넣으라고 알린다", async () => {
    await openSettings(page, "/settings/connections");
    const github = section(settings.github.label);
    await github.getByRole("button", { name: tokenOpen }).click();
    await github.getByRole("button", { name: settings.save, exact: true }).click();
    await github.getByText(settings.credentials.tokenRequired, { exact: true }).waitFor();
    const token = page.getByRole("textbox", { name: settings.github.token, exact: true });
    expect(await token.getAttribute("aria-invalid")).toBe("true");
  });

  it("계속 고치기를 고르면 고친 값이 남은 줄을 화면에 보이고 그 칸으로 포커스를 옮긴다(F13)", async () => {
    await page.setViewportSize({ width: 1280, height: 700 });
    await openSettings(page, "/settings/connections");
    await page
      .getByRole("button", {
        name: `${settings.connections.webhookAddress} ${settings.addresses.set}`,
      })
      .click();
    const webhook = page.getByRole("textbox", { name: settings.webhook.address.field });
    await webhook.fill("https://draft.example.com");
    await page.getByRole("button", { name: keyChange }).click();
    await leave(settings.leave.keep);
    await expect.poll(() => webhook.evaluate((el) => el === document.activeElement)).toBe(true);
    expect(await webhook.isVisible()).toBe(true);
    await page.keyboard.press("Escape");
  });

  it("고친 값이 남아 있으면 다른 메뉴로 옮기기 전에 묻고, 계속 고치기는 머물고 버리고 옮기기는 옮긴다(F13)", async () => {
    await openSettings(page, "/settings/general");
    const main = page.getByRole("main");
    await main
      .getByRole("button", { name: `${settings.workspace.name} ${settings.change}` })
      .click();
    const name = main.getByRole("textbox", { name: settings.workspace.name, exact: true });
    await name.fill("Acme Leaving");
    const nav = page.getByRole("navigation", { name: settings.nav.label });
    await nav.getByRole("link", { name: settings.pages.mcp }).click();
    await leave(settings.leave.keep);
    expect(new URL(page.url()).pathname).toBe("/settings/general");
    expect(await name.inputValue()).toBe("Acme Leaving");
    await nav.getByRole("link", { name: settings.pages.mcp }).click();
    await leave(settings.leave.discard);
    await page.waitForURL(/\/settings\/mcp/);
  });

  it("펼친 편집 영역의 행동 줄은 바닥줄 오른쪽 끝에 [닫기][저장] 순서로 같은 높이이고, 긴 지시 편집기는 행동 줄이 늘 보인다(F2)", async () => {
    await page.setViewportSize({ width: 1280, height: 600 });
    await openSettings(page, "/settings/general");
    const main = page.getByRole("main");
    await main
      .getByRole("button", { name: `${settings.workspace.name} ${settings.change}` })
      .click();
    const row = main.locator("form[data-editing]");
    const actionsOf = async (scope: Locator) => {
      const close = await scope
        .getByRole("button", { name: settings.close, exact: true })
        .boundingBox();
      const save = await scope.locator('button[type="submit"]').last().boundingBox();
      const box = await scope.boundingBox();
      if (close === null || save === null || box === null) throw new Error("행동 줄이 없다");
      return { close, save, box };
    };
    const inline = await actionsOf(row);
    expect(inline.close.x + inline.close.width).toBeLessThan(inline.save.x);
    expect(inline.close.height).toBe(inline.save.height);
    expect(inline.save.height).toBeGreaterThanOrEqual(32);
    expect(inline.box.x + inline.box.width - (inline.save.x + inline.save.width)).toBeLessThan(32);
    await main.getByRole("button", { name: settings.close, exact: true }).click();

    await main.getByRole("button", { name: `${settings.brief.title} ${settings.change}` }).click();
    const editor = main.locator("[data-editing]");
    const bar = editor.locator("[data-editor-actions]");
    expect(await bar.evaluate((node) => getComputedStyle(node).position)).toBe("sticky");
    const brief = await actionsOf(editor);
    expect(brief.close.x + brief.close.width).toBeLessThan(brief.save.x);
    expect(brief.close.height).toBe(brief.save.height);
    expect(brief.save.y + brief.save.height).toBeLessThanOrEqual(600);
    await main.getByRole("button", { name: settings.close, exact: true }).click();
  });

  it("스위치 줄의 이름을 눌러도 스위치가 바뀐다", async () => {
    await openSettings(page, "/settings/mcp");
    const write = page.getByRole("switch", { name: settings.mcp.writeToggle });
    const before = await write.getAttribute("aria-checked");
    await page.locator("label", { hasText: settings.mcp.writeToggle }).click();
    await expect.poll(() => write.getAttribute("aria-checked")).not.toBe(before);
    await page.getByText(settings.status.saved, { exact: true }).waitFor();
    await write.click();
    await expect.poll(() => write.getAttribute("aria-checked")).toBe(before);
  });
});

describe("Runners 의 러너 고치기(브라우저, 0119)", () => {
  it("상세 패널에서 고치기를 눌러 줄 안에서 고치고, 닫으면 고치기로 포커스가 돌아온다", async () => {
    await openSettings(page, "/runners");
    await page
      .getByRole("button", { name: runners.panel.editLabel.replace("{name}", "runner-a") })
      .click();
    const capacity = page.getByRole("textbox", { name: settings.runners.capacity, exact: true });
    expect(await capacity.getAttribute("inputmode")).toBe("numeric");
    await capacity.fill("");
    await page.getByRole("textbox", { name: settings.runners.name, exact: true }).focus();
    await page.getByText(settings.runners.capacityInvalid).waitFor();
    await page.keyboard.press("Escape");
    await capacity.waitFor({ state: "detached" });
    await expect
      .poll(() => page.locator(":focus").getAttribute("aria-label"))
      .toBe(runners.panel.editLabel.replace("{name}", "runner-a"));

    await page.getByRole("button", { name: runners.panel.edit }).click();
    await page.getByRole("textbox", { name: settings.runners.capacity, exact: true }).fill("4");
    await page
      .getByRole("textbox", { name: settings.runners.sshTarget, exact: true })
      .fill("ganger@runner-a.example.com");
    await page
      .getByRole("textbox", { name: settings.runners.orcaPath, exact: true })
      .fill("/opt/orca/bin/orca");
    await page.getByRole("button", { name: settings.runners.save }).click();
    await capacity.waitFor({ state: "detached" });
    await page.getByText(settings.runners.savedAndChecking).waitFor();
  });
});

describe("Runners 고치는 중 다른 러너 고르기(브라우저, 0119 리뷰 후속)", () => {
  it("고친 값을 저장하지 않았으면 다른 러너로 옮기지 않고 알리고, 한 번 더 고르면 버리고 옮긴다", async () => {
    saveRunner(db, {
      id: toRunnerId("runner-b"),
      kind: toRunnerKind("fake"),
      name: "runner-b",
      config: {},
      capacity: 2,
    });
    await page.goto(`/runners?ws=${workspaceId}&sel=runner-a`);
    await page.waitForFunction(() => "__TSR_ROUTER__" in globalThis);
    await page.waitForLoadState("networkidle");
    await page
      .getByRole("button", { name: runners.panel.editLabel.replace("{name}", "runner-a") })
      .click();
    const capacity = page.getByRole("textbox", { name: settings.runners.capacity, exact: true });
    await capacity.fill("5");
    await page.getByRole("option", { name: /runner-b/ }).click();
    await page.getByRole("alert").getByText(runners.panel.unsavedBlocked).waitFor();
    expect(await capacity.inputValue()).toBe("5");
    await page.getByRole("option", { name: /runner-b/ }).click();
    await page.waitForURL(/sel=runner-b/);
  });
});

async function current(nav: Locator): Promise<string | null> {
  const link = nav.locator('[aria-current="page"]');
  return (await link.count()) === 0 ? null : link.first().textContent();
}

function section(name: string): Locator {
  return page.getByRole("region", { name, exact: true });
}

async function shot(target: Page, name: string): Promise<void> {
  const dir = process.env["UPDATE_SCREENSHOTS"];
  if (dir === undefined) return;
  mkdirSync(dir, { recursive: true });
  await target.screenshot({ path: join(dir, `${name}.png`), fullPage: true });
}
describe("프로젝트 상세의 저장소 여러 개와 즉시 저장(브라우저, 0115·0119)", () => {
  beforeEach(() => resetMapping());

  it("저장소를 더하고 라벨을 붙이면 바로 저장하고 그 행에 저장했어요를 보인다", async () => {
    await openSettings(page, projectPath);
    await addRepo(page, "Web", "acme/api");
    await page.getByRole("status").getByText(settings.status.saved).first().waitFor();
    await expect
      .poll(() => savedRepos().map((r) => r.project))
      .toEqual(["fake:acme/web", "fake:acme/api"]);

    await pick(page, fill(settings.mapping.repoLabel, { repo: "acme/api" }), "api");
    await expect.poll(() => savedRepos()[1]?.labelId ?? null).toBe("label-api");

    await addRepo(page, "Web", "acme/infra");
    await page
      .getByRole("combobox", { name: fill(settings.mapping.repoLabel, { repo: "acme/infra" }) })
      .click();
    const used = page.getByRole("option", {
      name: fill(settings.mapping.labelUsed, { label: "api", repo: "acme/api" }),
    });
    expect(await used.getAttribute("aria-disabled")).toBe("true");
    await page.keyboard.press("Escape");

    await page
      .getByRole("button", { name: fill(settings.mapping.rowMenu, { repo: "acme/api" }) })
      .click();
    await page.getByRole("menuitem", { name: settings.mapping.makeDefault }).click();
    await expect
      .poll(() => savedRepos().find((r) => r.isDefault)?.project ?? null)
      .toBe("fake:acme/api");
    expect(savedRepos().find((r) => r.project === "fake:acme/api")?.labelId ?? null).toBeNull();
    await page
      .getByRole("status")
      .getByText(fill(settings.mapping.labelDropped, { repo: "acme/api", label: "api" }))
      .waitFor();
    await expect
      .poll(() => page.locator(":focus").getAttribute("aria-label"))
      .toBe(fill(settings.mapping.rowMenu, { repo: "acme/web" }));
  });

  it("저장하지 못하면 원래 값으로 되돌리고 이유를 그 행 아래에 보인다", async () => {
    await openSettings(page, projectPath);
    const fail = (route: Route) =>
      route.request().method() === "POST" ? route.abort() : route.continue();
    await page.route("**/_serverFn/**", fail);
    await addRepo(page, "Web", "acme/api");

    await page.getByRole("status").getByText(settings.status.reverted).waitFor();
    await page.getByRole("alert").getByText(settings.revertedRetry).waitFor();
    expect(
      await page
        .getByRole("button", { name: fill(settings.mapping.rowMenu, { repo: "acme/api" }) })
        .count(),
    ).toBe(0);
    expect(
      await page.evaluate(() => document.activeElement?.closest('[role="group"]') !== null),
    ).toBe(true);
    await page.unroute("**/_serverFn/**", fail);
    expect(savedRepos().map((r) => r.project)).toEqual(["fake:acme/web"]);
  });

  it("에이전트를 바꾸면 모델을 기본값으로 비우고 그 줄에 알리며, 잘못된 모델은 모델 줄 오류로 알리고 연결을 탓하지 않는다(F4·F5)", async () => {
    replaceMapping(db, {
      connection,
      trackerProject,
      agent: toAgentId("claude"),
      model: "sonnet",
      repos: [{ project: toRunnerProjectId("fake:acme/web"), isDefault: true, labelId: null }],
    });
    await openSettings(page, projectPath);
    const model = page.getByRole("textbox", { name: settings.mapping.model, exact: true });
    expect(await model.inputValue()).toBe("sonnet");
    await pick(page, settings.mapping.agent, "Codex");
    await page
      .getByRole("status")
      .getByText(settings.mapping.modelReset, { exact: true })
      .waitFor();
    const resetLine = page
      .locator("[data-expand]")
      .filter({ hasText: settings.mapping.modelReset })
      .last();
    await expect.poll(() => resetLine.getAttribute("data-expand")).toBe("open");
    expect(await resetLine.evaluate((node) => getComputedStyle(node).transitionProperty)).toBe(
      "grid-template-rows",
    );
    await expect.poll(() => model.inputValue()).toBe("");
    await expect
      .poll(() => getMapping(db, connection, trackerProject))
      .toMatchObject({ agent: "codex", model: null });

    await model.fill("-sonnet");
    await model.press("Enter");
    await page.getByRole("alert").getByText(settings.mapping.modelInvalid).waitFor();
    expect(await model.getAttribute("aria-invalid")).toBe("true");
    expect(await page.getByText("연결을 확인", { exact: false }).count()).toBe(0);
    expect(getMapping(db, connection, trackerProject)?.model ?? null).toBeNull();
    await model.fill("opus");
    await model.press("Enter");
    await expect.poll(() => getMapping(db, connection, trackerProject)?.model).toBe("opus");
    expect(await page.getByRole("alert").getByText(settings.mapping.modelInvalid).count()).toBe(0);
  });

  it("저장소 줄을 빼면 토스트의 되돌리기로 다시 넣는다(F11)", async () => {
    replaceMapping(db, {
      connection,
      trackerProject,
      agent: toAgentId("claude"),
      repos: [
        { project: toRunnerProjectId("fake:acme/web"), isDefault: true, labelId: null },
        { project: toRunnerProjectId("fake:acme/api"), isDefault: false, labelId: null },
      ],
    });
    await openSettings(page, projectPath);
    await page
      .getByRole("button", { name: fill(settings.mapping.rowMenu, { repo: "acme/api" }) })
      .click();
    await page.getByRole("menuitem", { name: settings.mapping.remove }).click();
    await expect.poll(() => savedRepos().map((r) => r.project)).toEqual(["fake:acme/web"]);
    await page.getByText(fill(settings.mapping.removedRepo, { repo: "acme/api" })).waitFor();
    await page.getByRole("button", { name: settings.mapping.undo, exact: true }).click();
    await expect
      .poll(() => savedRepos().map((r) => r.project))
      .toEqual(["fake:acme/web", "fake:acme/api"]);
  });

  it("Linear에서 다시 읽으면 지금 값을 둔 채 새 값을 읽어 온다", async () => {
    await openSettings(page, projectPath);
    replaceMapping(db, {
      connection,
      trackerProject,
      agent: toAgentId("claude"),
      repos: [
        { project: toRunnerProjectId("fake:acme/web"), isDefault: true, labelId: null },
        { project: toRunnerProjectId("fake:acme/infra"), isDefault: false, labelId: null },
      ],
    });
    expect(await page.getByText("acme/infra", { exact: true }).count()).toBe(0);
    const generation = trackerReadGeneration(db, connection);
    await page.getByRole("button", { name: settings.mapping.reload }).first().click();
    await page.getByRole("status").getByText(settings.mapping.reloaded).first().waitFor();
    expect(trackerReadGeneration(db, connection)).toBeGreaterThan(generation);
    await page.getByText("acme/infra", { exact: true }).waitFor();
    await page.getByText("acme/web", { exact: true }).waitFor();
  });
});

describe("프로젝트 페이지의 바로 할당 라벨(브라우저, 0115·0119·0214)", () => {
  it("연결 묶음 맨 위에서 고르면 저장하고, Linear에 없는 라벨은 ganger 라벨을 만들어 고른다", async () => {
    saveAutoAssignLabel(db, { workspaceId, connection, labelId: toLabelId("factory") });
    await openSettings(page, "/settings/projects");
    await page.getByText(fill(settings.label.gone, { name: "ganger" })).waitFor();

    const select = fill(settings.projects.autoLabelSelect, { connection: "Acme" });
    await pick(page, select, fill(settings.label.create, { name: "ganger" }));
    const confirm = page.getByRole("dialog", { name: settings.label.confirmTitle });
    await confirm.getByText("ganger 라벨이 붙은 티켓이 바로 할당돼요.", { exact: true }).waitFor();
    await confirm.getByRole("button", { name: settings.label.confirmKeep }).click();
    await confirm.waitFor({ state: "detached" });
    expect(getAutoAssignLabel(db, workspaceId, connection)).toBe("factory");
    await pick(page, select, fill(settings.label.create, { name: "ganger" }));
    await confirm.getByRole("button", { name: "ganger로 바꾸기", exact: true }).click();
    await confirm.waitFor({ state: "detached" });
    await expect
      .poll(() => getAutoAssignLabel(db, workspaceId, connection))
      .toBe("label-created-1");
    await page
      .getByText(fill(settings.label.gone, { name: "ganger" }))
      .waitFor({ state: "detached" });

    await page.getByRole("combobox", { name: select }).click();
    await page
      .getByRole("option", { name: fill(settings.label.pickExisting, { name: "ganger" }) })
      .waitFor();
    expect(
      await page
        .getByRole("option", { name: fill(settings.label.create, { name: "ganger" }) })
        .count(),
    ).toBe(0);
    await page.keyboard.press("Escape");
  });
});

async function secretAttributes(): Promise<
  Array<{ autocomplete: string | null; onePassword: boolean; lastPass: string | null }>
> {
  return page.locator('input[type="password"]').evaluateAll((inputs) =>
    inputs.map((input) => ({
      autocomplete: input.getAttribute("autocomplete"),
      onePassword: input.hasAttribute("data-1p-ignore"),
      lastPass: input.getAttribute("data-lpignore"),
    })),
  );
}

async function leave(choice: string): Promise<void> {
  const dialog = page.getByRole("dialog", { name: settings.leave.title });
  await dialog.waitFor();
  expect(await dialog.getByRole("button").allTextContents()).toEqual([
    settings.leave.keep,
    settings.leave.discard,
    expect.stringContaining(settings.leave.save),
  ]);
  await dialog.getByRole("button", { name: choice, exact: true }).click();
  await dialog.waitFor({ state: "detached" });
}

async function openSettings(target: Page, path = "/settings"): Promise<void> {
  await target.goto(`${path}?ws=${workspaceId}`);
  await target.waitForFunction(() => "__TSR_ROUTER__" in globalThis);
  await target.waitForLoadState("networkidle");
}

async function focused(): Promise<string | null> {
  const active = page.locator(":focus");
  return (await active.count()) === 0 ? null : active.first().textContent();
}

function seed(target: Database): void {
  saveTrackerConnection(target, new SecretBox(encryptionKey), {
    id: connection,
    kind: fakeKind,
    name: "Acme",
    config: {},
    secrets: { apiKey: "lin_api_example" },
  });
  saveCodeHostConnection(target, new SecretBox(encryptionKey), {
    id: toCodeHostConnectionId("github"),
    kind: toCodeHostKind("github"),
    name: "github",
    config: {},
    secrets: { token: "github_pat_example" },
  });
  saveWorkspace(target, { id: workspaceId, name: "Acme" });
  saveWorkspaceTrackerProject(target, {
    workspaceId,
    connection,
    projectId: trackerProject,
    name: "Web",
    inProgressStateId: toTrackerStateId("in-progress"),
  });
  saveMapping(target, {
    connection,
    trackerProject,
    runnerProject: toRunnerProjectId("fake:acme/web"),
    agent: toAgentId("claude"),
  });
  saveAutoAssignLabel(target, { workspaceId, connection, labelId: toLabelId("factory") });
  saveRunner(target, {
    id: toRunnerId("runner-a"),
    kind: toRunnerKind("fake"),
    name: "runner-a",
    config: {},
    capacity: 8,
  });
  recordRunnerCheck(target, {
    runnerId: toRunnerId("runner-a"),
    online: true,
    checkedAt: new Date(),
    error: null,
    assignmentBlocked: false,
    projects: ["web", "api", "infra"].map((name) => ({
      id: toRunnerProjectId(`fake:acme/${name}`),
      displayName: `acme/${name}`,
      setupState: "ready" as const,
    })),
  });
}

function resetMapping(): void {
  replaceMapping(db, {
    connection,
    trackerProject,
    agent: toAgentId("claude"),
    repos: [{ project: toRunnerProjectId("fake:acme/web"), isDefault: true, labelId: null }],
  });
}

function savedRepos() {
  return getMapping(db, connection, trackerProject)?.repos ?? [];
}

async function pick(target: Page, combobox: string, option: string): Promise<void> {
  await target.getByRole("combobox", { name: combobox }).click();
  await target.getByRole("option", { name: option, exact: true }).click();
}

async function addRepo(target: Page, project: string, repo: string): Promise<void> {
  await target.getByRole("button", { name: fill(settings.mapping.addLabel, { project }) }).click();
  await target.getByRole("option", { name: new RegExp(`^${repo}`, "u") }).click();
}

function fill(message: string, values: Record<string, string>): string {
  return message.replace(/\{(\w+)\}/g, (all, name: string) => values[name] ?? all);
}

describe("트래커 연결 상세의 webhook 켜기(브라우저, 0130)", () => {
  const address = "https://hooks.example.com";
  const webhookUrl = `${address}/api/webhooks/tracker/${connection}`;

  const deliver = (body: string) =>
    fetch(new URL(`/api/webhooks/tracker/${connection}`, baseUrl), { method: "POST", body });

  const resetWebhook = () => {
    saveInstallAddresses(db, { webAddress: null, webhookAddress: null }, new Date());
    saveTrackerConnection(db, new SecretBox(encryptionKey), {
      id: connection,
      kind: fakeKind,
      name: "Acme",
      config: {},
      secrets: { apiKey: "lin_api_example" },
    });
    forgetWebhookReceipt(db, connection);
  };

  beforeEach(() => resetWebhook());

  it("닿을 주소를 정하기 전에는 2·3단계가 잠겨 있고, 주소는 연결 페이지 한 줄에서 정하며 형식이 틀리면 이유를 보인다", async () => {
    await openSettings(page, connectionPath);
    const steps = page.getByRole("list", { name: settings.webhook.steps });
    const current = steps.locator('[aria-current="step"]');
    await current.getByText(settings.webhook.address.label, { exact: true }).waitFor();
    expect(await steps.getByText(settings.webhook.create.urlLabel).count()).toBe(0);
    expect(await steps.getByRole("textbox", { name: settings.webhook.secret.field }).count()).toBe(
      0,
    );
    expect(await steps.getByText(settings.webhook.stepState.locked).count()).toBe(2);
    expect(await steps.getByRole("textbox").count()).toBe(0);

    await steps.getByRole("link", { name: settings.webhook.address.setOnConnections }).click();
    await page.waitForURL((url) => url.pathname === "/settings/connections");
    await page
      .getByRole("button", {
        name: `${settings.connections.webhookAddress} ${settings.addresses.set}`,
      })
      .click();
    const field = page.getByRole("textbox", { name: settings.webhook.address.field });
    await field.fill("http://hooks.example.com");
    await page.getByRole("button", { name: settings.save, exact: true }).click();
    await page.getByText(settings.webhook.address.error["invalid-address"]).waitFor();
    expect(await field.getAttribute("aria-invalid")).toBe("true");
    await expect.poll(() => field.evaluate((el) => el === document.activeElement)).toBe(true);
  });

  it("주소를 확인한 뒤 secret 을 넣고 켜면 기다리고, 가짜 webhook 을 받으면 켜짐으로 바뀐다", async () => {
    saveCheckedWebhookAddress(db, address, new Date());
    await page.setViewportSize({ width: 1280, height: 1000 });
    await openSettings(page, connectionPath);
    const webhook = section(settings.webhook.title);
    await webhook.getByText(settings.webhook.status.off).waitFor();
    await webhook.getByText(address, { exact: true }).waitFor();
    await webhook.getByText(webhookUrl, { exact: true }).waitFor();
    await webhook.getByRole("link", { name: new RegExp(settings.webhook.create.open) }).waitFor();
    await shot(page, "webhook-create-open-1280");

    await webhook
      .getByRole("link", { name: settings.webhook.address.changeOnConnections })
      .waitFor();

    const secret = webhook.getByRole("textbox", { name: settings.webhook.secret.field });
    await webhook.getByRole("button", { name: settings.webhook.secret.turnOn }).click();
    await webhook.getByText(settings.webhook.secret.required).waitFor();
    await secret.fill("whsec_example");
    await webhook.getByRole("button", { name: settings.webhook.secret.turnOn }).click();
    await webhook.getByRole("status").getByText(settings.webhook.status.waiting).waitFor();
    const waiting = webhook.locator("#webhook-waiting");
    await waiting.waitFor();
    await expect
      .poll(() => waiting.evaluate((el) => el.contains(document.activeElement)))
      .toBe(true);
    await shot(page, "webhook-waiting-1280");

    expect((await deliver("signed:delivery-1")).status).toBe(200);
    await webhook.getByText(settings.webhook.status.receiving).waitFor({ timeout: 15_000 });
    await webhook.getByText(settings.webhook.lastReceived).waitFor();
    await shot(page, "webhook-receiving-1280");

    expect((await deliver("tampered")).status).toBe(401);
    expect((await deliver("tampered")).status).toBe(401);
    await page.reload();
    await page.waitForFunction(() => "__TSR_ROUTER__" in globalThis);
    await webhook.getByText(fill(settings.webhook.rejected.title, { count: "2" })).waitFor();
    await webhook.getByText(settings.webhook.status.rejected).waitFor();
    await shot(page, "webhook-rejected-1280");

    await openSettings(page, "/settings/connections");
    const acme = page.getByRole("group", { name: "Acme", exact: true });
    await acme.getByText("서명이 맞지 않아 받지 못해요", { exact: false }).waitFor();
    const nav = page.getByRole("navigation", { name: settings.nav.label });
    await nav
      .getByRole("link", { name: settings.pages.connections })
      .getByText(settings.nav.problem)
      .waitFor();
    await shot(page, "webhook-settings-rows-1280");

    await page
      .getByRole("button", { name: `${settings.connections.webhookAddress} ${settings.change}` })
      .click();
    const addressField = page.getByRole("textbox", { name: settings.webhook.address.field });
    await expect
      .poll(() => addressField.evaluate((el) => el === document.activeElement))
      .toBe(true);
    await page.keyboard.press("Escape");
    await expect.poll(focused).toBe(settings.change);

    await openSettings(page, connectionPath);
    await webhook
      .getByRole("button", { name: settings.webhook.rejected.reenter, exact: true })
      .click();
    const again = webhook.getByRole("textbox", { name: settings.webhook.secret.field });
    await expect.poll(() => again.evaluate((el) => el === document.activeElement)).toBe(true);
    await again.fill("whsec_new");
    await webhook.getByRole("button", { name: settings.webhook.secret.save }).click();
    await webhook.getByText(settings.webhook.status.waiting).waitFor();
    await again.waitFor({ state: "detached" });
    await webhook.getByText(settings.status.saved, { exact: true }).waitFor();

    await webhook.getByRole("button", { name: settings.webhook.off.trigger, exact: true }).click();
    const offDialog = page.getByRole("dialog");
    expect(await offDialog.getByRole("button").allTextContents()).toEqual([
      settings.webhook.off.cancel,
      settings.webhook.off.confirm,
    ]);
    expect(settings.webhook.off.cancel).toBe("그대로 두기");
    await offDialog.getByRole("button", { name: settings.webhook.off.confirm }).click();
    await webhook.getByText(settings.webhook.status.off).waitFor();
    await expect.poll(focused).toContain(settings.webhook.title);
    await openSettings(page, "/settings/connections");
    await page
      .getByRole("group", { name: "Acme", exact: true })
      .getByText(settings.connections.rowOff)
      .waitFor();
  });

  it("400px 에서도 단계와 주소가 가로로 넘치지 않는다", async () => {
    saveCheckedWebhookAddress(db, address, new Date());
    await page.setViewportSize({ width: 400, height: 1000 });
    await openSettings(page, connectionPath);
    await page.getByText(webhookUrl, { exact: true }).waitFor();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      400,
    );
    await shot(page, "webhook-400");
  });
});

describe("Workspace 앞뒤 지시(브라우저, 0146)", () => {
  const briefRow = () =>
    page.getByRole("main").getByRole("button", {
      name: `${settings.brief.title} ${settings.change}`,
    });
  const field = (label: string) => page.getByRole("textbox", { name: label, exact: true });
  const preview = () => page.getByRole("region", { name: settings.brief.preview.title });

  beforeEach(() => {
    saveWorkspaceBrief(db, { id: workspaceId, brief: { before: "", after: "" } });
  });

  it("두 칸에 쓰면 미리 보기가 바로 바뀌고, 저장하면 다시 열어도 같은 값이 보인다", async () => {
    await openSettings(page, "/settings/general");
    await page.getByRole("main").getByText(settings.brief.summaryEmpty).waitFor();
    await briefRow().click();
    const before = field(settings.brief.before.label);
    await expect.poll(() => before.evaluate((el) => el === document.activeElement)).toBe(true);
    await preview().getByText(settings.brief.example.title, { exact: false }).waitFor();
    expect(await preview().getByText(settings.brief.preview.before).count()).toBe(0);

    await before.fill("Read AGENTS.md first.");
    await field(settings.brief.after.label).fill("Push the branch.\nOpen a PR to develop.");
    await preview().getByText(settings.brief.preview.before).waitFor();
    await preview().getByText("Open a PR to develop.", { exact: false }).waitFor();
    await page.getByText(settings.brief.appliesToNewRuns).waitFor();
    await shot(page, "settings-workspace-brief-1280");

    await page.getByRole("main").getByRole("button", { name: settings.save }).click();
    await briefRow().waitFor();
    expect(getWorkspaceBrief(db, workspaceId)).toEqual({
      before: "Read AGENTS.md first.",
      after: "Push the branch.\nOpen a PR to develop.",
    });
    await page.reload();
    await page.waitForFunction(() => "__TSR_ROUTER__" in globalThis);
    await page.getByRole("main").getByText("티켓 앞 1줄 · 티켓 뒤 2줄").waitFor();
  });

  it("8,000자를 넘기면 저장하지 않고 그 칸에 이유를 보이며 포커스를 옮긴다", async () => {
    await openSettings(page, "/settings/general");
    await briefRow().click();
    const after = field(settings.brief.after.label);
    await after.fill("a".repeat(8_001));
    await page.getByRole("main").getByRole("button", { name: settings.save }).click();
    await page.getByText(settings.brief.tooLong.replace("{max, number}", "8,000")).waitFor();
    expect(await after.getAttribute("aria-invalid")).toBe("true");
    await expect.poll(() => after.evaluate((el) => el === document.activeElement)).toBe(true);
    expect(getWorkspaceBrief(db, workspaceId)).toEqual({ before: "", after: "" });
    await page.keyboard.press("Escape");
  });

  it("400px 에서도 두 칸과 미리 보기가 가로로 넘치지 않는다", async () => {
    await page.setViewportSize({ width: 400, height: 900 });
    await openSettings(page, "/settings/general");
    await briefRow().click();
    await field(settings.brief.after.label).fill("Push the branch and open a pull request.");
    await preview().getByText(settings.brief.preview.protocol).waitFor();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      400,
    );
    await shot(page, "settings-workspace-brief-400");
  });
});

describe("Settings 다시 써 본 뒤 다듬기(브라우저, GAN-141)", () => {
  type ExpandMotion = {
    state: string | undefined;
    property: string;
    height: string;
    fade: string;
    easing: string;
  } | null;

  const motionOf = (frame: Locator): Promise<ExpandMotion> =>
    frame.evaluate((node) => {
      const content = node.firstElementChild?.firstElementChild;
      if (!(node instanceof HTMLElement) || !(content instanceof HTMLElement)) return null;
      const style = getComputedStyle(node);
      return {
        state: node.dataset["expand"],
        property: style.transitionProperty,
        height: style.transitionDuration,
        fade: getComputedStyle(content).transitionDuration,
        easing: style.transitionTimingFunction,
      };
    });

  const motionWhenClosing = (frame: Locator): Promise<ExpandMotion> =>
    frame.evaluate(
      (node) =>
        new Promise<ExpandMotion>((resolve) => {
          const content = node.firstElementChild?.firstElementChild;
          if (!(node instanceof HTMLElement) || !(content instanceof HTMLElement)) {
            resolve(null);
            return;
          }
          const watch = new MutationObserver(() => {
            if (node.dataset["expand"] !== "closed") return;
            watch.disconnect();
            const style = getComputedStyle(node);
            resolve({
              state: node.dataset["expand"],
              property: style.transitionProperty,
              height: style.transitionDuration,
              fade: getComputedStyle(content).transitionDuration,
              easing: style.transitionTimingFunction,
            });
          });
          watch.observe(node, { attributes: true, attributeFilter: ["data-expand"] });
        }),
    );

  async function closingMotion(frame: Locator, close: () => Promise<void>): Promise<ExpandMotion> {
    const closing = motionWhenClosing(frame);
    await close();
    return closing;
  }

  const easeOut = "cubic-bezier(0.23, 1, 0.32, 1)";

  it("펼친 편집은 열 때 220ms·닫을 때 160ms 높이를 펼치고 접으며, 에이전트 지시 편집기도 같고, 움직임 줄이기에서는 흐려지기만 한다(N1)", async () => {
    for (const [mode, opening, closing] of [
      [
        "no-preference",
        { height: "0.22s", fade: "0.22s", easing: easeOut },
        { height: "0.16s", fade: "0.16s" },
      ],
      ["reduce", { height: "0s", fade: "0.15s" }, { height: "0s", fade: "0.15s" }],
    ] as const) {
      const context = await browser.newContext({
        baseURL: baseUrl,
        locale: "ko-KR",
        reducedMotion: mode,
        viewport: { width: 1280, height: 900 },
      });
      const motionPage = await context.newPage();
      motionPage.setDefaultTimeout(30_000);
      try {
        await openSettings(motionPage, "/settings/connections");
        const github = motionPage.getByRole("region", { name: settings.github.label, exact: true });
        await github.getByRole("button", { name: tokenOpen }).click();
        const row = github.locator("form[data-editing]");
        const below = row.locator("[data-expand]").filter({
          has: motionPage.getByRole("link", { name: new RegExp(settings.github.guideLink) }),
        });
        await expect.poll(async () => (await motionOf(below))?.state).toBe("open");
        expect(await motionOf(below)).toMatchObject({
          property: "grid-template-rows",
          ...opening,
        });
        expect(
          await closingMotion(below, () =>
            github.getByRole("button", { name: settings.close, exact: true }).click(),
          ),
        ).toMatchObject({ state: "closed", ...closing });

        await openSettings(motionPage, "/settings/general");
        const main = motionPage.getByRole("main");
        await main
          .getByRole("button", { name: `${settings.brief.title} ${settings.change}` })
          .click();
        const editor = main
          .locator("[data-editing] [data-expand]")
          .filter({ has: motionPage.locator("textarea") });
        await expect.poll(async () => (await motionOf(editor))?.state).toBe("open");
        expect(await motionOf(editor)).toMatchObject({
          property: "grid-template-rows",
          ...opening,
        });
        expect(
          await closingMotion(editor, () =>
            main.getByRole("button", { name: settings.close, exact: true }).click(),
          ),
        ).toMatchObject({ state: "closed", ...closing });
        await main
          .getByRole("button", { name: `${settings.brief.title} ${settings.change}` })
          .waitFor();
        await expect.poll(() => main.locator("textarea").count()).toBe(0);
      } finally {
        await context.close();
      }
    }
  });

  it("떠나기 확인은 고친 줄 이름으로 묻고, 저장하고 옮기면 옮긴 화면에 '<줄 이름>을 저장했어요' 토스트가 한 번 뜬다(N2, GAN-147 T4)", async () => {
    await openSettings(page, "/settings/general");
    const main = page.getByRole("main");
    await main
      .getByRole("button", { name: `${settings.workspace.maxRun} ${settings.change}` })
      .click();
    await main.getByRole("textbox", { name: settings.workspace.maxRun }).fill("45");
    const nav = page.getByRole("navigation", { name: settings.nav.label });
    await nav.getByRole("link", { name: settings.pages.mcp }).click();
    await page
      .getByRole("dialog", { name: settings.leave.title })
      .getByText("최대 실행 시간을 저장하고 옮길까요?", { exact: true })
      .waitFor();
    await leave(settings.leave.save);
    await page.waitForURL(/\/settings\/mcp/);
    const toasts = page.getByRole("region", { name: "알림" }).getByText(/저장했어요$/u);
    await toasts.first().waitFor();
    expect(await toasts.allTextContents()).toEqual([`${settings.workspace.maxRun}을 저장했어요`]);
    await page.waitForTimeout(500);
    expect(await toasts.count()).toBe(1);
  });

  it("다 갖춘 프로젝트 상세의 첫 구역 제목은 다른 Settings 화면 첫 구역 제목과 같은 높이에 있다(N6)", async () => {
    resetMapping();
    const firstHeadingY = async () => {
      const heading = page.getByRole("main").locator("h2[data-section-heading]").first();
      await heading.waitFor();
      return (await heading.boundingBox())?.y ?? Number.NaN;
    };
    await openSettings(page, "/settings/connections");
    const connections = await firstHeadingY();
    await openSettings(page, projectPath);
    const project = await firstHeadingY();
    expect(Math.abs(project - connections)).toBeLessThanOrEqual(1);
  });

  it("저장소 표를 바꿔 저장했어요가 떠도 표가 내려가지 않고 구역 제목 줄에 보이며, 되돌리기 토스트는 8초 넘게 남고 마우스·포커스가 있으면 사라지지 않는다(N7·N10)", async () => {
    replaceMapping(db, {
      connection,
      trackerProject,
      agent: toAgentId("claude"),
      repos: [
        { project: toRunnerProjectId("fake:acme/web"), isDefault: true, labelId: null },
        { project: toRunnerProjectId("fake:acme/api"), isDefault: false, labelId: null },
        { project: toRunnerProjectId("fake:acme/infra"), isDefault: false, labelId: null },
      ],
    });
    await page.setViewportSize({ width: 1280, height: 900 });
    await openSettings(page, projectPath);
    const table = page.getByRole("table", { name: settings.mapping.routesTitle });
    const tableY = async () => (await table.boundingBox())?.y ?? Number.NaN;
    const before = await tableY();
    const removeRepo = async (repo: string) => {
      await page.getByRole("button", { name: fill(settings.mapping.rowMenu, { repo }) }).click();
      await page.getByRole("menuitem", { name: settings.mapping.remove }).click();
    };
    const toastOf = (repo: string) =>
      page
        .getByRole("region", { name: "알림" })
        .getByText(fill(settings.mapping.removedRepo, { repo }), { exact: true });

    await removeRepo("acme/infra");
    const repoSection = page.locator("section#repo");
    await repoSection
      .locator("h2 ~ div")
      .getByRole("status")
      .getByText(settings.status.saved, { exact: true })
      .waitFor();
    expect(await tableY()).toBe(before);
    const shownAt = Date.now();
    await toastOf("acme/infra").waitFor();
    await page.waitForTimeout(Math.max(0, 7_500 - (Date.now() - shownAt)));
    expect(await toastOf("acme/infra").count()).toBe(1);
    await toastOf("acme/infra").waitFor({ state: "detached", timeout: 10_000 });

    await removeRepo("acme/api");
    const toast = toastOf("acme/api");
    await toast.hover();
    await page.waitForTimeout(9_000);
    expect(await toast.count()).toBe(1);
    const undo = page.getByRole("button", { name: settings.mapping.undo, exact: true });
    await undo.focus();
    await page.mouse.move(10, 10);
    await page.waitForTimeout(1_500);
    expect(await toast.count()).toBe(1);
    await undo.click();
    await expect
      .poll(() => savedRepos().map((r) => r.project))
      .toEqual(["fake:acme/web", "fake:acme/api"]);
  }, 60_000);

  it("바로 할당 라벨 확인 대화상자는 옛 라벨과 새 라벨 이름을 문장에, 새 라벨을 위험 버튼에 넣는다(N9, GAN-147 T7)", async () => {
    resetMapping();
    saveAutoAssignLabel(db, { workspaceId, connection, labelId: toLabelId("label-api") });
    await openSettings(page, "/settings/projects");
    const select = fill(settings.projects.autoLabelSelect, { connection: "Acme" });
    await pick(page, select, "infra");
    const confirm = page.getByRole("dialog", { name: settings.label.confirmTitle });
    await confirm
      .getByText("이제 api 대신 infra 라벨이 붙은 티켓이 바로 할당돼요.", { exact: true })
      .waitFor();
    await confirm.getByRole("button", { name: "infra로 바꾸기", exact: true }).waitFor();
    await confirm.getByRole("button", { name: settings.label.confirmKeep }).click();
    await confirm.waitFor({ state: "detached" });
    expect(getAutoAssignLabel(db, workspaceId, connection)).toBe("label-api");
    saveAutoAssignLabel(db, { workspaceId, connection, labelId: toLabelId("factory") });
  });

  it("레일 Settings 는 빈 /settings 를 거치지 않고 바로 일반 화면으로 간다(N11)", async () => {
    await page.goto(`/?ws=${workspaceId}`);
    await page.waitForFunction(() => "__TSR_ROUTER__" in globalThis);
    const rail = page.getByRole("navigation", { name: "화면" });
    const link = rail.getByRole("link", { name: "Settings" });
    const href = await link.getAttribute("href");
    expect(new URL(href ?? "", baseUrl).pathname).toBe("/settings/general");
    await link.click();
    await page.waitForURL(
      (url) => url.pathname === "/settings/general" && url.searchParams.get("ws") === workspaceId,
    );
    await page.getByRole("heading", { level: 1, name: settings.pages.general }).waitFor();
  });
});

describe("Settings 세 번째 리뷰 다듬기(브라우저, GAN-147)", () => {
  const boxOf = async (target: Locator) => {
    const box = await target.boundingBox();
    if (box === null) throw new Error("보이지 않는다");
    return box;
  };

  const cardPadding = (inner: Locator) =>
    inner.evaluate((node) => {
      let card = node.parentElement;
      while (card !== null && getComputedStyle(card).backgroundColor === "rgba(0, 0, 0, 0)") {
        card = card.parentElement;
      }
      if (card === null) throw new Error("카드가 없다");
      const outer = card.getBoundingClientRect();
      const content = node.getBoundingClientRect();
      return { top: content.top - outer.top, bottom: outer.bottom - content.bottom };
    });

  it("바로 할당 라벨을 바꿔 확인하면 '저장했어요'가 그 줄 상태 칸에 떠도 아래 줄이 움직이지 않는다(T1)", async () => {
    resetMapping();
    saveAutoAssignLabel(db, { workspaceId, connection, labelId: toLabelId("label-api") });
    try {
      await page.setViewportSize({ width: 1280, height: 900 });
      await openSettings(page, "/settings/projects");
      const main = page.getByRole("main");
      const below = main.getByRole("link", { name: /^Web/u });
      const before = (await boxOf(below)).y;
      const select = fill(settings.projects.autoLabelSelect, { connection: "Acme" });
      const selectBox = await boxOf(page.getByRole("combobox", { name: select }));
      await pick(page, select, "infra");
      const confirm = page.getByRole("dialog", { name: settings.label.confirmTitle });
      await confirm.getByRole("button", { name: "infra로 바꾸기", exact: true }).click();
      const saved = main.getByRole("status").getByText(settings.status.saved, { exact: true });
      await saved.waitFor();
      expect((await boxOf(below)).y).toBe(before);
      const savedBox = await boxOf(saved);
      expect(savedBox.x + savedBox.width).toBeLessThanOrEqual(selectBox.x + 1);
      expect(
        Math.abs(savedBox.y + savedBox.height / 2 - (selectBox.y + selectBox.height / 2)),
      ).toBeLessThanOrEqual(2);
      await expect.poll(() => getAutoAssignLabel(db, workspaceId, connection)).toBe("label-infra");
    } finally {
      saveAutoAssignLabel(db, { workspaceId, connection, labelId: toLabelId("factory") });
    }
  });

  it("저장소 표 카드의 위·아래 안쪽 여백이 같다(T2)", async () => {
    resetMapping();
    await page.setViewportSize({ width: 1280, height: 900 });
    await openSettings(page, projectPath);
    const table = page.getByRole("table", { name: settings.mapping.routesTitle });
    await table.waitFor();
    const padding = await cardPadding(table);
    expect(padding.top).toBeGreaterThan(0);
    expect(Math.abs(padding.top - padding.bottom)).toBeLessThanOrEqual(1);
  });

  it("메뉴가 있는 저장소 줄을 빼도 '이 저장소로' 열이 옆으로 가지 않는다(T6)", async () => {
    replaceMapping(db, {
      connection,
      trackerProject,
      agent: toAgentId("claude"),
      repos: [
        { project: toRunnerProjectId("fake:acme/web"), isDefault: true, labelId: null },
        { project: toRunnerProjectId("fake:acme/api"), isDefault: false, labelId: null },
      ],
    });
    await page.setViewportSize({ width: 1280, height: 900 });
    await openSettings(page, projectPath);
    const table = page.getByRole("table", { name: settings.mapping.routesTitle });
    const toColumn = table.getByRole("columnheader", { name: settings.mapping.routeTo });
    const before = (await boxOf(toColumn)).x;
    await page
      .getByRole("button", { name: fill(settings.mapping.rowMenu, { repo: "acme/api" }) })
      .click();
    await page.getByRole("menuitem", { name: settings.mapping.remove }).click();
    await expect.poll(() => savedRepos().map((r) => r.project)).toEqual(["fake:acme/web"]);
    await table.getByRole("row").nth(2).waitFor({ state: "detached" });
    expect(Math.abs((await boxOf(toColumn)).x - before)).toBeLessThanOrEqual(1);
  });

  it("저장소 더하기 메뉴는 내용 높이라 마지막 줄과 바닥 줄 사이가 16px 이하이고, 찾는 것이 없을 때만 빈 안내가 자리를 차지한다(T8)", async () => {
    resetMapping();
    await page.setViewportSize({ width: 1280, height: 900 });
    await openSettings(page, projectPath);
    await page
      .getByRole("button", { name: fill(settings.mapping.addLabel, { project: "Web" }) })
      .click();
    const options = page.getByRole("option");
    await options.first().waitFor();
    const last = await boxOf(options.last());
    const footer = await boxOf(
      page.getByText(settings.mapping.pickMissing, { exact: true }).locator(".."),
    );
    expect(footer.y - (last.y + last.height)).toBeLessThanOrEqual(16);
    const list = page.getByRole("listbox");
    const minHeight = await list.evaluate((node) => getComputedStyle(node).minHeight);
    expect(["0px", "auto"]).toContain(minHeight);
    const search = page.getByRole("combobox", { name: settings.mapping.pickSearchLabel });
    const searchBox = await boxOf(search);
    expect(
      await page.evaluate(
        ({ x, y }) => document.elementFromPoint(x, y)?.getAttribute("aria-label") ?? null,
        { x: searchBox.x + 2, y: searchBox.y + 2 },
      ),
    ).toBe(settings.mapping.pickSearchLabel);
    await page
      .getByRole("combobox", { name: settings.mapping.pickSearchLabel })
      .fill("없는-저장소");
    const empty = page.getByText(settings.mapping.pickEmpty, { exact: true });
    await empty.waitFor();
    expect(await empty.evaluate((node) => getComputedStyle(node).position)).toBe("static");
  });
});
