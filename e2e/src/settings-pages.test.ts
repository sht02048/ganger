import {
  getInstallSettings,
  getWorkspaceBrief,
  getWorkspaceTrackerProject,
  saveInstallAddresses,
  saveWorkspaceBrief,
} from "@ganger/db";
import { beforeEach, describe, expect, it, vi } from "vitest";
import settings from "../../apps/web/messages/ko/settings.json" with { type: "json" };
import { connection, trackerProject, workspaceId } from "./browser/fixtures.js";
import {
  db,
  baseUrl,
  page,
  lockedHost,
  projectPath,
  connectionPath,
  tokenOpen,
  keyChange,
  current,
  section,
  shot,
  openSettings,
  focused,
  pick,
  fill,
  setUpSettings,
} from "./settings-world.js";

setUpSettings();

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
