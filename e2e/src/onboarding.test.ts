import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  AUTO_ASSIGN_LABEL_NAME,
  toCodeHostKind,
  toRunnerProjectId,
  toTrackerProjectId,
  toTrackerStateId,
} from "@ganger/core";
import type { RunnerHealth } from "@ganger/core";
import {
  SecretBox,
  completeRunnerCheckRequest,
  getMapping,
  getWorkspaceTrackerProject,
  listPendingRunnerCheckRequests,
  listTrackerConnections,
  migrate,
  openDatabase,
  recordRunnerCheck,
  saveCodeHostConnection,
  saveWorkspaceTrackerProject,
  toCodeHostConnectionId,
} from "@ganger/db";
import type { Database } from "@ganger/db";
import { chromium } from "playwright-core";
import type { Browser, Locator, Page } from "playwright-core";
import type { Plugin, ViteDevServer } from "vite";
import { afterAll, beforeAll, beforeEach, describe, expect, it, onTestFailed } from "vitest";
import onboarding from "../../apps/web/messages/ko/onboarding.json" with { type: "json" };
import shell from "../../apps/web/messages/ko/shell.json" with { type: "json" };
import settings from "../../apps/web/messages/ko/settings.json" with { type: "json" };
import home from "../../apps/web/messages/ko/home.json" with { type: "json" };
import runnerSetup from "../../apps/web/messages/ko/runnerSetup.json" with { type: "json" };
import { trackerProject } from "./browser/fixtures.js";
import { startWebServer } from "./web-server.js";

const webRoot = fileURLToPath(new URL("../../apps/web", import.meta.url));
const adaptersModule = join(webRoot, "src/server/adapters.ts");
const fakeAdaptersModule = fileURLToPath(new URL("./browser/fake-adapters.ts", import.meta.url));
const resultsDir = fileURLToPath(new URL("../test-results", import.meta.url));

const encryptionKey = new Uint8Array(32).fill(7);
const steps = onboarding.steps;
const FIELD_DESCRIPTION_GAP = 6;
let stepPrimaryRight: number | null = null;

let dir: string;
let db: Database;
let web: ViteDevServer;
let baseUrl: string;
let browser: Browser;
let page: Page;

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
  dir = mkdtempSync(join(tmpdir(), "ganger-onboarding-"));
  const dbPath = join(dir, "ganger.db");
  db = openDatabase(dbPath);
  migrate(db);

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

describe("온보딩 포커스(브라우저, 0052)", () => {
  it("첫 트래커 연결을 만들면 포커스가 body 가 아니라 연결 요약의 이름에 간다", async () => {
    await open(1);
    await page.getByLabel(settings.connections.apiKey).fill("lin_api_example");
    await page.getByRole("button", { name: settings.credentials.keyCheck }).click();

    await expect.poll(focused).toBe("Linear");
    await page.getByText(onboarding.tracker.checked).waitFor();
    await page.getByRole("button", { name: onboarding.edit }).click();
    await page.getByLabel(settings.connections.apiKey).waitFor();
  });

  it("키보드로 단계를 옮기면 새 단계 제목에 포커스가 가고, 완료한 단계는 이름에 완료를 갖는다", async () => {
    saveGitHubToken();
    await open(1);

    await page.getByRole("button", { name: onboarding.next, exact: true }).focus();
    await page.keyboard.press("Enter");
    await page.waitForURL(/step=2/);
    await expect.poll(focused).toBe(steps.github.title);

    await page.getByRole("button", { name: onboarding.back }).focus();
    await page.keyboard.press("Enter");
    await page.waitForURL(/step=1/);
    await expect.poll(focused).toBe(steps.tracker.title);

    const nav = page.getByRole("navigation", { name: onboarding.stepsLabel });
    const github = nav.getByRole("button", {
      name: `2 GitHub ${onboarding.stepDone}`,
      exact: true,
    });
    await github.focus();
    await page.keyboard.press("Enter");
    await page.waitForURL(/step=2/);
    await expect.poll(focused).toBe(steps.github.title);
    expect(await focusOutline()).not.toBe("none");

    await nav
      .getByRole("button", { name: `1 Tracker ${onboarding.stepDone}`, exact: true })
      .waitFor();
  });

  it("마우스로 다음을 누르면 새 단계 제목에 포커스가 가도 링을 그리지 않고, 단계마다 제목 자리가 같다(GAN-127)", async () => {
    await open(1);
    const title = page.getByText(steps.tracker.title, { exact: true });
    const trackerTop = await title.evaluate((el) => el.getBoundingClientRect().top);
    await page.getByRole("button", { name: onboarding.next, exact: true }).click();
    await page.waitForURL(/step=2/);
    await expect.poll(focused).toBe(steps.github.title);
    expect(await focusOutline()).toBe("none");
    const githubTop = await page
      .getByText(steps.github.title, { exact: true })
      .evaluate((el) => el.getBoundingClientRect().top);
    expect(githubTop).toBe(trackerTop);
  });

  it("900px 창에서는 단계 목록이 한 줄 진행 표시라 본문을 아래로 밀지 않고, 끝난 단계는 올리거나 포커스하면 이름을 툴팁으로 보인다(GAN-127, GAN-148 U8)", async () => {
    await page.setViewportSize({ width: 900, height: 900 });
    await open(2);
    const nav = page.getByRole("navigation", { name: onboarding.stepsLabel });
    const navBox = await nav.evaluate((el) => {
      const box = el.getBoundingClientRect();
      return { top: box.top, height: box.height };
    });
    expect(navBox.height).toBeLessThan(60);
    const titleTop = await page
      .getByText(steps.github.title, { exact: true })
      .evaluate((el) => el.getBoundingClientRect().top);
    expect(titleTop - navBox.top).toBeLessThan(120);
    const tracker = nav.getByRole("button", {
      name: `1 Tracker ${onboarding.stepDone}`,
      exact: true,
    });
    await tracker.waitFor();

    const tip = page.getByRole("tooltip");
    await tracker.hover();
    await expect.poll(() => tip.textContent()).toBe("Tracker");
    expect(await tracker.getAttribute("aria-describedby")).toBe("");
    await page.keyboard.press("Escape");
    await tip.waitFor({ state: "hidden" });
    await page.mouse.move(890, 890);
    await page.evaluate(() => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    });
    await page.keyboard.press("Tab");
    await expect.poll(focused).toBe(`1Tracker${onboarding.stepDone}`);
    await expect.poll(() => tip.textContent()).toBe("Tracker");
    await page.keyboard.press("Escape");
    await tip.waitFor({ state: "hidden" });

    await page.setViewportSize({ width: 1440, height: 900 });
    await tracker.hover();
    await page.waitForTimeout(800);
    expect(await tip.isVisible()).toBe(false);
  });

  it("러너 단계의 단계 안 주 행동은 줄 오른쪽 끝, 카드 안쪽 끝에 있고, 그 동안 노란 주 버튼은 하나뿐이다(GAN-142 P4, GAN-148 U1)", async () => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await open(3);
    const next = page.getByRole("button", { name: onboarding.next, exact: true });
    expect(await next.getAttribute("data-variant")).toBe("secondary");
    const go = page.getByRole("button", { name: runnerSetup.choose.continue });
    await expect.poll(() => go.isDisabled()).toBe(false);
    expect(await go.getAttribute("data-variant")).toBe("primary");
    expect(await rightGap(go, "row")).toBeLessThanOrEqual(1);
    const goEdge = await cardEdge(go);
    expect(Math.abs(goEdge.cardInnerRight - goEdge.right)).toBeLessThanOrEqual(1);
    expect(await visiblePrimaryCount()).toBe(1);

    await page.getByRole("link", { name: runnerSetup.choose.directLink }).click();
    const submit = page.getByRole("button", { name: settings.runners.direct.submit });
    expect(await submit.getAttribute("data-variant")).toBe("primary");
    expect(await rightGap(submit, "form")).toBeLessThanOrEqual(1);
    const submitEdge = await cardEdge(submit);
    expect(Math.abs(submitEdge.cardInnerRight - submitEdge.right)).toBeLessThanOrEqual(1);
    expect(Math.abs(submitEdge.right - goEdge.right)).toBeLessThanOrEqual(1);
    stepPrimaryRight = goEdge.right;
    expect(await visiblePrimaryCount()).toBe(1);
  });

  it("첫 러너를 등록하면 등록 폼을 접고 결과 카드만 남기며, 포커스가 러너 확인 제목에 간다", async () => {
    await open(3);
    await page.getByRole("link", { name: runnerSetup.choose.directLink }).click();
    await page.getByLabel(settings.runners.name).fill("runner-a");
    await page.getByLabel(settings.runners.sshTarget).fill("ganger@runner-a.example.com");
    await page.getByLabel(settings.runners.orcaPath).fill("/opt/orca/bin/orca");
    await page.getByRole("button", { name: settings.runners.direct.submit }).click();

    await expect.poll(focused).toBe("runner-a 러너");
    await page.getByLabel(settings.runners.sshTarget).waitFor({ state: "detached" });
    expect(await page.getByText(settings.runners.required).count()).toBe(0);
    expect(
      await page
        .getByRole("region", { name: shell.toastRegion })
        .getByText(settings.runners.added)
        .count(),
    ).toBe(0);
    await page.getByRole("button", { name: onboarding.addRunner }).waitFor();
  });

  it("첫 Workspace 를 만들면 토스트 없이 요약으로 알리고 포커스가 새 Workspace 제목에 간다, 만들기는 러너 단계 주 행동과 같은 자리다(GAN-148 U1)", async () => {
    finishRunnerCheck();
    await page.setViewportSize({ width: 1440, height: 900 });
    await open(4);
    await page.getByLabel(onboarding.workspace.name).fill("Acme Commerce");
    const create = page.getByRole("button", { name: onboarding.workspace.create });
    expect(await create.isDisabled()).toBe(true);
    const createEdge = await cardEdge(create);
    expect(Math.abs(createEdge.cardInnerRight - createEdge.right)).toBeLessThanOrEqual(1);
    if (stepPrimaryRight === null) throw new Error("runner step primary not measured");
    expect(Math.abs(createEdge.right - stepPrimaryRight)).toBeLessThanOrEqual(1);
    await page.getByRole("checkbox", { name: "Web" }).click();
    await create.click();

    await expect.poll(focused).toBe("Acme Commerce Workspace");
    await page.waitForLoadState("networkidle");
    expect(
      await page
        .getByRole("region", { name: shell.toastRegion })
        .getByText(onboarding.workspace.created)
        .count(),
    ).toBe(0);
  });

  it("러너 결과 카드 둘째 줄은 자리 수를 말하고, 수정 폼은 바닥줄 오른쪽에 [닫기][저장하고 확인]을 두며 머리 버튼은 수정 그대로다, 수정을 누르면 첫 칸에, 닫으면 수정에 포커스가 간다(GAN-142 P2·P3, GAN-148 U2)", async () => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await open(3);
    const card = page.getByRole("region", { name: "runner-a 러너" });
    await card.getByText("ganger@runner-a.example.com · 자리 1").waitFor();
    expect(await card.getByText(/capacity/iu).count()).toBe(0);

    const edit = card.getByRole("button", { name: onboarding.edit, exact: true });
    await edit.click();
    const save = card.getByRole("button", { name: settings.runners.save });
    await save.waitFor();
    await expect
      .poll(() => page.evaluate(() => document.activeElement?.getAttribute("name") ?? null))
      .toBe("sshTarget");
    expect(await edit.getAttribute("aria-expanded")).toBe("true");
    expect(await card.getByRole("button", { name: onboarding.edit, exact: true }).count()).toBe(1);
    const close = card.getByRole("button", { name: settings.close, exact: true });
    const [closeBox, saveBox, formBox] = await Promise.all([
      box(close),
      box(save),
      box(card.locator("form")),
    ]);
    expect(closeBox.right).toBeLessThan(saveBox.left);
    expect(Math.abs(closeBox.top - saveBox.top)).toBeLessThanOrEqual(1);
    expect(formBox.right - saveBox.right).toBeLessThanOrEqual(1);
    expect(formBox.bottom - saveBox.bottom).toBeLessThanOrEqual(1);

    await close.click();
    await save.waitFor({ state: "detached" });
    expect(await edit.getAttribute("aria-expanded")).toBe("false");
    await expect.poll(focused).toBe(onboarding.edit);

    await edit.click();
    await save.waitFor();
    await expect
      .poll(() => page.evaluate(() => document.activeElement?.getAttribute("name") ?? null))
      .toBe("sshTarget");
    await page.keyboard.press("Escape");
    await save.waitFor({ state: "detached" });
    await expect.poll(focused).toBe(onboarding.edit);
  });

  it("900px 높이에서 Mapping 의 설정 마치기가 첫 화면에 보인다(GAN-127)", async () => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await open(5);
    await page.getByRole("region", { name: "Web Mapping" }).waitFor();
    const finish = page.getByRole("button", { name: onboarding.finish });
    const bottom = await finish.evaluate((el) => el.getBoundingClientRect().bottom);
    expect(bottom).toBeLessThanOrEqual(900);
  });

  it("트래커 프로젝트가 둘이어도 1440×900 에서 설정 마치기가 첫 화면 안에 보이고, 바로 할당 라벨 칸은 에이전트 칸과 폭이 같으며, 바닥 행동 줄은 스크롤 끝에서도 그 자리다(GAN-142 P1·P5, GAN-148 U5)", async () => {
    const bound = getWorkspaceTrackerProject(db, connectionId(), trackerProject);
    if (bound === null) throw new Error("no bound tracker project");
    saveWorkspaceTrackerProject(db, {
      ...bound,
      projectId: toTrackerProjectId("tp-api"),
      name: "Api",
      inProgressStateId: null,
    });
    await page.setViewportSize({ width: 1440, height: 900 });
    await open(5);
    await page.getByRole("region", { name: "Api Mapping" }).waitFor();
    expect(
      await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight),
    ).toBeGreaterThan(0);
    const finish = page.getByRole("button", { name: onboarding.finish });
    const finishBox = await box(finish);
    expect(finishBox.top).toBeGreaterThanOrEqual(0);
    expect(finishBox.bottom).toBeLessThanOrEqual(900);
    expect(
      await finish.evaluate((el) => {
        const rect = el.getBoundingClientRect();
        return document.elementFromPoint(rect.left + 4, rect.top + 4)?.closest("button") === el;
      }),
    ).toBe(true);
    await page.getByText(steps.mapping.description).waitFor();

    const bar = page.locator("[data-step-actions]");
    const stuckTop = (await box(bar)).top;
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect
      .poll(() => page.evaluate(() => window.scrollY + window.innerHeight))
      .toBeGreaterThanOrEqual(await page.evaluate(() => document.documentElement.scrollHeight - 1));
    expect(Math.abs((await box(bar)).top - stuckTop)).toBeLessThanOrEqual(1);
    await page.evaluate(() => window.scrollTo(0, 0));

    const agent = page
      .getByRole("region", { name: "Web Mapping" })
      .getByRole("combobox", { name: settings.mapping.agent });
    const label = page.getByRole("combobox", {
      name: settings.label.selectFor.replace("{connection}", "Linear"),
    });
    const [agentBox, labelBox] = await Promise.all([box(agent), box(label)]);
    expect(Math.abs(labelBox.width - agentBox.width)).toBeLessThanOrEqual(1);
    expect(Math.abs(labelBox.left - agentBox.left)).toBeLessThanOrEqual(1);
  });

  it("좁은 화면에서도 Mapping 이 가로로 넘치지 않고, 에이전트 안내는 에이전트 칸 바로 아래에 있으며, 기본 저장소와 에이전트를 고르면 바로 저장한다(GAN-148 U6)", async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    await open(5);
    const card = page.getByRole("region", { name: "Web Mapping" });
    await card.waitFor();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
    ).toBeLessThanOrEqual(0);

    await card.getByRole("button", { name: "Web의 기본 저장소 고르기" }).click();
    await page.getByRole("option", { name: /^acme\/web/u }).click();
    await card.getByText(settings.mapping.needAgent).waitFor();
    const agentField = card.getByRole("combobox", { name: settings.mapping.agent });
    const [agentBox, hintBox] = await Promise.all([
      box(agentField),
      box(card.getByText(settings.mapping.needAgent)),
    ]);
    expect(Math.abs(hintBox.left - agentBox.left)).toBeLessThanOrEqual(1);
    expect(Math.abs(hintBox.top - agentBox.bottom - FIELD_DESCRIPTION_GAP)).toBeLessThanOrEqual(2);
    await card.getByRole("combobox", { name: settings.mapping.agent }).click();
    await page.getByRole("option", { name: "Claude Code", exact: true }).click();
    await expect
      .poll(() => getMapping(db, connectionId(), trackerProject)?.defaultRepo ?? null)
      .toBe("github:acme/web");
    await card.getByText(settings.mapping.needAgent).waitFor({ state: "detached" });
    await card.getByRole("status").getByText(settings.status.saved).waitFor();
  });

  it("수정 폼을 저장해 닫으면 포커스가 body 가 아니라 요약에 남는다", async () => {
    await open(1);
    await page.getByRole("button", { name: onboarding.edit, exact: true }).click();
    await page.getByLabel(settings.connections.apiKey).fill("lin_api_rotated");
    await page.getByRole("button", { name: settings.credentials.keyCheck }).click();
    await page.getByLabel(settings.connections.apiKey).waitFor({ state: "detached" });
    await expect.poll(focused).toBe(onboarding.edit);

    await open(4);
    await page.getByRole("button", { name: onboarding.edit, exact: true }).click();
    await page.getByLabel(onboarding.workspace.name).fill("Acme Commerce HQ");
    await page.getByRole("button", { name: settings.save, exact: true }).click();
    await page.getByText("Acme Commerce HQ Workspace").waitFor();
    await expect.poll(focused).toBe(onboarding.edit);

    await open(3);
    await page.getByRole("button", { name: onboarding.edit, exact: true }).click();
    expect(await page.getByLabel(settings.runners.sshTarget).count()).toBe(1);
    await page.getByLabel(settings.runners.direct.capacity).fill("2");
    await page.getByRole("button", { name: settings.runners.save }).click();
    await expect.poll(focused).toBe("runner-a 러너");
    await expect.poll(() => listPendingRunnerCheckRequests(db).length).toBe(1);
    finishRunnerCheck();
  });

  it("Mapping 카드 머리 아이콘이 빈 원에서 체크로 바뀌어도 프로젝트 이름 자리가 그대로이고, 아이콘과 이름의 세로 가운데가 같다(GAN-142 P8)", async () => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await open(5);
    const before = await headingGeometry("Web");
    expect(before.done).toBe(false);
    const bound = getWorkspaceTrackerProject(db, connectionId(), trackerProject);
    if (bound === null) throw new Error("no bound tracker project");
    saveWorkspaceTrackerProject(db, { ...bound, inProgressStateId: toTrackerStateId("st-doing") });
    await open(5);
    const after = await headingGeometry("Web");
    expect(after.done).toBe(true);
    expect(after.nameLeft).toBe(before.nameLeft);
    expect(Math.abs(before.iconCenter - before.nameCenter)).toBeLessThanOrEqual(0.5);
    expect(Math.abs(after.iconCenter - after.nameCenter)).toBeLessThanOrEqual(0.5);
  });

  it("설정 마치기를 누르면 설정을 마쳤다고 알리고, 첫 Dashboard 준비 안내는 바로 할당 라벨 이름을 말하며 제목에 포커스를 받고, 닫거나 첫 런이 생길 때까지 남는다(GAN-127, GAN-142 P6·P7, GAN-148 U3·U4)", async () => {
    await open(5);
    expect(new URL(page.url()).pathname).toBe("/onboarding");
    await page
      .getByRole("combobox", { name: settings.label.selectFor.replace("{connection}", "Linear") })
      .click();
    await page
      .getByRole("option", {
        name: settings.label.create.replace("{name}", AUTO_ASSIGN_LABEL_NAME),
      })
      .click();
    const finish = page.getByRole("button", { name: onboarding.finish });
    await expect.poll(() => finish.isDisabled()).toBe(false);
    await page.waitForLoadState("networkidle");
    await finish.click();
    await page.waitForURL((url) => url.pathname === "/");

    await page
      .getByRole("region", { name: shell.toastRegion })
      .getByText(onboarding.finished)
      .waitFor();
    const ready = page.getByRole("region", { name: home.ready.title });
    const named = readyLabelText(AUTO_ASSIGN_LABEL_NAME);
    await ready.getByText(named).waitFor();
    expect(await ready.getByText(home.ready.label).count()).toBe(0);
    await expect.poll(focused).toBe(home.ready.title);
    expect(await page.evaluate(() => document.activeElement?.getAttribute("tabindex"))).toBe("-1");
    expect(await focusOutline()).toBe("none");
    expect(
      await ready.getByRole("link", { name: home.ready.ticketsLink }).getAttribute("href"),
    ).toMatch(/^\/tickets/u);

    await page.reload();
    await page.waitForFunction(() => "__TSR_ROUTER__" in globalThis);
    await page.waitForLoadState("networkidle");
    await page.getByRole("region", { name: home.ready.title }).getByText(named).waitFor();
    expect(await focused()).not.toBe(home.ready.title);

    await page.goto("/tickets");
    await page.waitForLoadState("networkidle");
    await page.goto("/");
    await page.waitForLoadState("networkidle");
    const again = page.getByRole("region", { name: home.ready.title });
    await again.getByText(named).waitFor();
    await again.getByRole("button", { name: home.ready.close }).click();
    await again.waitFor({ state: "detached" });

    await page.reload();
    await page.waitForFunction(() => "__TSR_ROUTER__" in globalThis);
    await page.waitForLoadState("networkidle");
    expect(await page.getByRole("region", { name: home.ready.title }).count()).toBe(0);
  });

  it("설정 마치기를 누른 뒤에만 /onboarding 을 열면 Dashboard 로 간다(GAN-142 P7)", async () => {
    await open(5);
    expect(new URL(page.url()).pathname).toBe("/onboarding");
    await page.getByRole("button", { name: onboarding.finish }).waitFor();

    await page.context().addCookies([{ name: "ganger-setup-finished", value: "1", url: baseUrl }]);
    for (const path of ["/onboarding", "/onboarding?step=3"]) {
      await page.goto(path);
      await page.waitForURL((url) => url.pathname === "/");
      expect(new URL(page.url()).pathname).toBe("/");
    }
  });
});

function readyLabelText(label: string): string {
  const [sentence] = home.ready.labelNamed.split("{more");
  if (sentence === undefined) throw new Error("no ready label sentence");
  return sentence.replace("{label}", label);
}

async function open(step: number): Promise<void> {
  await page.goto(`/onboarding?step=${step}`);
  await page.waitForFunction(() => "__TSR_ROUTER__" in globalThis);
  await page.waitForLoadState("networkidle");
}

interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
  width: number;
}

async function box(locator: Locator): Promise<Box> {
  return locator.evaluate((el) => {
    const rect = el.getBoundingClientRect();
    return {
      left: rect.left,
      right: rect.right,
      top: rect.top,
      bottom: rect.bottom,
      width: rect.width,
    };
  });
}

async function cardEdge(button: Locator): Promise<{ right: number; cardInnerRight: number }> {
  return button.evaluate((el) => {
    let card = el.parentElement;
    while (card !== null) {
      const style = getComputedStyle(card);
      if (
        style.backgroundColor !== "rgba(0, 0, 0, 0)" &&
        Number.parseFloat(style.paddingRight) > 0
      ) {
        break;
      }
      card = card.parentElement;
    }
    if (card === null)
      return { right: el.getBoundingClientRect().right, cardInnerRight: Number.NaN };
    return {
      right: el.getBoundingClientRect().right,
      cardInnerRight:
        card.getBoundingClientRect().right - Number.parseFloat(getComputedStyle(card).paddingRight),
    };
  });
}

async function rightGap(button: Locator, within: "row" | "form"): Promise<number> {
  return button.evaluate((el, kind) => {
    const container = kind === "form" ? el.closest("form") : el.parentElement?.parentElement;
    if (container === null || container === undefined) return Number.POSITIVE_INFINITY;
    return container.getBoundingClientRect().right - el.getBoundingClientRect().right;
  }, within);
}

async function visiblePrimaryCount(): Promise<number> {
  return page.evaluate(
    () =>
      [...document.querySelectorAll('button[data-variant="primary"]')].filter((el) => {
        const rect = el.getBoundingClientRect();
        return rect.width > 0 && rect.bottom > 0 && rect.top < window.innerHeight;
      }).length,
  );
}

async function headingGeometry(
  project: string,
): Promise<{ done: boolean; nameLeft: number; nameCenter: number; iconCenter: number }> {
  const card = page.getByRole("region", { name: `${project} Mapping` });
  await card.waitFor();
  const icon = card
    .getByRole("img", {
      name: new RegExp(`^(${onboarding.mapping.rowDone}|${onboarding.mapping.rowEmpty})$`, "u"),
    })
    .first();
  const name = card.getByText(project, { exact: true }).first();
  const [iconBox, nameBox, label] = await Promise.all([
    box(icon),
    box(name),
    icon.getAttribute("aria-label"),
  ]);
  return {
    done: label === onboarding.mapping.rowDone,
    nameLeft: nameBox.left,
    nameCenter: (nameBox.top + nameBox.bottom) / 2,
    iconCenter: (iconBox.top + iconBox.bottom) / 2,
  };
}

async function focusOutline(): Promise<string> {
  return page
    .locator(":focus")
    .first()
    .evaluate((el) => getComputedStyle(el).outlineStyle);
}

async function focused(): Promise<string | null> {
  const active = page.locator(":focus");
  return (await active.count()) === 0 ? null : active.first().textContent();
}

function connectionId() {
  const found = listTrackerConnections(db, new SecretBox(encryptionKey))[0];
  if (found === undefined) throw new Error("no tracker connection");
  return found.id;
}

function saveGitHubToken(): void {
  saveCodeHostConnection(db, new SecretBox(encryptionKey), {
    id: toCodeHostConnectionId("github"),
    kind: toCodeHostKind("github"),
    name: "github",
    config: {},
    secrets: { token: "github_pat_example" },
  });
}

function finishRunnerCheck(): void {
  const request = listPendingRunnerCheckRequests(db)[0];
  if (request === undefined) throw new Error("no pending runner check");
  const now = new Date();
  const result: RunnerHealth = {
    online: true,
    version: "1.4.258",
    checkedAt: now,
    error: null,
    prerequisites: [
      {
        id: "orca-service",
        name: "Orca 상시 서비스",
        satisfied: true,
        hint: null,
        blocksAssignment: false,
      },
      {
        id: "push:acme/web",
        name: "acme/web GitHub 인증",
        satisfied: true,
        hint: null,
        blocksAssignment: true,
      },
    ],
  };
  completeRunnerCheckRequest(db, {
    runnerId: request.runnerId,
    requestedAt: request.requestedAt,
    completedAt: now,
    result,
  });
  recordRunnerCheck(db, {
    runnerId: request.runnerId,
    online: true,
    checkedAt: now,
    error: null,
    projects: [
      { id: toRunnerProjectId("github:acme/web"), displayName: "acme/web", setupState: "ready" },
    ],
    assignmentBlocked: false,
  });
}
