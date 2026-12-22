import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { migrate, openDatabase } from "@ganger/db";
import type { Database } from "@ganger/db";
import { chromium } from "playwright-core";
import type { Browser, BrowserContextOptions, Locator, Page } from "playwright-core";
import type { Plugin, ViteDevServer } from "vite";
import { afterAll, beforeAll, describe, expect, it, onTestFailed } from "vitest";
import type { TestContext } from "vitest";
import ds from "../../apps/web/messages/ko/ds.json" with { type: "json" };
import shell from "../../apps/web/messages/ko/shell.json" with { type: "json" };
import { startWebServer } from "./web-server.js";

const webRoot = fileURLToPath(new URL("../../apps/web", import.meta.url));
const adaptersModule = join(webRoot, "src/server/adapters.ts");
const fakeAdaptersModule = fileURLToPath(new URL("./browser/fake-adapters.ts", import.meta.url));
const resultsDir = fileURLToPath(new URL("../test-results", import.meta.url));
const encryptionKey = new Uint8Array(32).fill(7);

declare global {
  var toastMotion: Array<{ phase: "enter" | "leave"; kinds: string[]; properties: string[] }>;
}

let dir: string;
let db: Database;
let web: ViteDevServer;
let baseUrl: string;
let browser: Browser;

const fakeAdapters: Plugin = {
  name: "e2e-polish-fake-adapters",
  enforce: "pre",
  async resolveId(source, importer, options) {
    if (importer === undefined || !source.endsWith("/adapters")) return null;
    const resolved = await this.resolve(source, importer, { ...options, skipSelf: true });
    return resolved?.id === adaptersModule ? fakeAdaptersModule : null;
  },
};

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "ganger-polish-"));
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

  const warm = await browser.newPage({ baseURL: baseUrl, locale: "ko-KR" });
  warm.setDefaultTimeout(110_000);
  await warm.goto("/ds");
  await warm.waitForFunction(() => "__TSR_ROUTER__" in globalThis);
  await warm.waitForLoadState("networkidle");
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

async function openDs(context: TestContext, options: BrowserContextOptions = {}): Promise<Page> {
  const browserContext = await browser.newContext({
    baseURL: baseUrl,
    locale: "ko-KR",
    viewport: { width: 1280, height: 900 },
    ...options,
  });
  const page = await browserContext.newPage();
  page.setDefaultTimeout(30_000);
  onTestFailed(async () => {
    mkdirSync(resultsDir, { recursive: true });
    const name = context.task.name.replace(/[^\p{L}\p{N}_-]+/gu, "-");
    await page.screenshot({ path: join(resultsDir, `${name}.png`), fullPage: true });
  });
  await page.goto("/ds");
  await page.waitForFunction(() => "__TSR_ROUTER__" in globalThis);
  await page.waitForLoadState("networkidle");
  return page;
}

const toastRegion = (page: Page) => page.getByRole("region", { name: shell.toastRegion });

async function recordToastMotion(page: Page): Promise<void> {
  await page.evaluate((regionLabel) => {
    globalThis.toastMotion = [];
    const record = (toast: Element, phase: "enter" | "leave", frames = 0) =>
      requestAnimationFrame(() => {
        const running = toast.getAnimations();
        if (running.length === 0 && frames < 60) {
          record(toast, phase, frames + 1);
          return;
        }
        globalThis.toastMotion.push({
          phase,
          kinds: running.map((animation) => animation.constructor.name),
          properties: running.flatMap((animation) =>
            animation instanceof CSSTransition ? [animation.transitionProperty] : [],
          ),
        });
      });
    new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        for (const node of mutation.addedNodes) {
          if (node instanceof HTMLLIElement && node.closest(`[aria-label="${regionLabel}"]`)) {
            record(node, "enter");
          }
        }
      }
    }).observe(document.body, { childList: true, subtree: true });
  }, shell.toastRegion);
}

async function dismissToast(page: Page): Promise<void> {
  const toast = toastRegion(page).locator("li").first();
  await toast.focus();
  await page.keyboard.press("Escape");
}

async function dismissToastRecorded(page: Page): Promise<void> {
  await page.waitForFunction(
    (regionLabel) =>
      [...document.querySelectorAll(`[aria-label="${regionLabel}"] li`)].some(
        (item) => getComputedStyle(item).opacity === "1",
      ),
    shell.toastRegion,
  );
  await page.evaluate(
    (regionLabel) =>
      new Promise<void>((resolve) => {
        const toast = [...document.querySelectorAll(`[aria-label="${regionLabel}"] li`)].find(
          (item) => getComputedStyle(item).opacity === "1",
        );
        if (!(toast instanceof HTMLLIElement)) throw new Error("앞에 보이는 토스트가 없어요");
        toast.focus();
        toast.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
        let frames = 0;
        const recordWhenLeaving = () => {
          frames += 1;
          if (toast.getAnimations().length === 0 && frames < 60) {
            requestAnimationFrame(recordWhenLeaving);
            return;
          }
          const running = toast.getAnimations();
          globalThis.toastMotion.push({
            phase: "leave",
            kinds: running.map((animation) => animation.constructor.name),
            properties: running.flatMap((animation) =>
              animation instanceof CSSTransition ? [animation.transitionProperty] : [],
            ),
          });
          resolve();
        };
        requestAnimationFrame(recordWhenLeaving);
      }),
    shell.toastRegion,
  );
}

async function showDsToast(page: Page): Promise<Locator> {
  await page.getByRole("button", { name: ds.toast.trigger, exact: true }).click();
  const toast = toastRegion(page).locator("li").first();
  await toast.waitFor();
  return toast;
}

describe("토스트 움직임(브라우저, C02·C03)", () => {
  it("들어올 때는 keyframes 없이 transition 이고, 연달아 띄워도 키프레임이 다시 돌지 않는다", async (context) => {
    const page = await openDs(context, { reducedMotion: "no-preference" });
    await recordToastMotion(page);
    await page.getByRole("button", { name: ds.toast.trigger, exact: true }).click();
    await page.getByRole("button", { name: ds.toast.trigger, exact: true }).click();
    await expect.poll(() => page.evaluate(() => globalThis.toastMotion.length)).toBeGreaterThan(1);
    const entered = await page.evaluate(() => globalThis.toastMotion);
    for (const motion of entered) {
      expect(motion.kinds).not.toContain("CSSAnimation");
      expect(motion.properties.length).toBeGreaterThan(0);
      for (const property of motion.properties)
        expect(["opacity", "transform"]).toContain(property);
    }
    expect(entered[0]?.properties).toContain("transform");

    await dismissToastRecorded(page);
    const left = await page.evaluate(() =>
      globalThis.toastMotion.filter((m) => m.phase === "leave"),
    );
    expect(left[0]?.properties).toContain("transform");
  });

  it("움직임 줄이기에서는 들어올 때와 나갈 때 모두 이동 없이 흐려지기만 한다", async (context) => {
    const page = await openDs(context, { reducedMotion: "reduce" });
    await recordToastMotion(page);
    await showDsToast(page);
    await dismissToastRecorded(page);
    await expect
      .poll(() => page.evaluate(() => globalThis.toastMotion.map((m) => m.phase).sort()))
      .toEqual(["enter", "leave"]);
    const motions = await page.evaluate(() => globalThis.toastMotion);
    for (const motion of motions) {
      expect(motion.kinds).not.toContain("CSSAnimation");
      expect([motion.phase, motion.properties]).toEqual([motion.phase, ["opacity"]]);
    }
  });
});

describe("토스트 자리(브라우저, L28)", () => {
  it("오른쪽 패널이 열려 있으면 토스트가 패널을 가리지 않고, 패널이 닫히면 제자리로 돌아온다", async (context) => {
    const page = await openDs(context);
    const toastAtEnd = await showDsToast(page);
    const alone = await toastAtEnd.boundingBox();
    await dismissToast(page);
    await toastRegion(page).locator("li").waitFor({ state: "detached" });

    await page.locator("#sheet").scrollIntoViewIfNeeded();
    await page.getByRole("button", { name: ds.blocks.sheet.open, exact: true }).click();
    const sheet = page.getByRole("dialog");
    await sheet.getByRole("button", { name: ds.blocks.sheet.toast, exact: true }).click();
    const toast = toastRegion(page).getByText(ds.blocks.sheet.toastDone);
    await toast.waitFor();
    await page.waitForTimeout(300);
    const sheetBox = await sheet.boundingBox();
    const toastBox = await toast.boundingBox();
    expect(sheetBox).not.toBeNull();
    expect(toastBox).not.toBeNull();
    if (sheetBox === null || toastBox === null || alone === null) return;
    expect(toastBox.x + toastBox.width).toBeLessThanOrEqual(sheetBox.x + 0.5);
    expect(alone.x + alone.width).toBeGreaterThan(sheetBox.x);

    await page.keyboard.press("Escape");
    await sheet.waitFor({ state: "detached" });
    await expect
      .poll(() =>
        page.evaluate(() => document.documentElement.style.getPropertyValue("--toast-clear-end")),
      )
      .toBe("");
  });
});

describe("누름·기다림 움직임 값(브라우저, C07·C08·C09)", () => {
  it("칸반 카드 누름은 0.985 배까지만 줄고, 스피너 한 바퀴는 700ms, 진행 줄 곡선은 easeMove 다", async (context) => {
    const page = await openDs(context, { reducedMotion: "no-preference" });
    const marked = await page
      .locator('#kanban button[aria-haspopup="dialog"]')
      .evaluateAll((elements) => {
        const pressable = elements.find((element) =>
          getComputedStyle(element).transitionProperty.includes("transform"),
        );
        pressable?.setAttribute("data-press-probe", "");
        return pressable !== undefined;
      });
    expect(marked).toBe(true);
    const card = page.locator("[data-press-probe]");
    await card.scrollIntoViewIfNeeded();
    await card.hover();
    await page.mouse.down();
    await page.waitForTimeout(400);
    const scale = await card.evaluate(
      (element) => new DOMMatrix(getComputedStyle(element).transform).a,
    );
    await page.mouse.up();
    await page.keyboard.press("Escape");
    await page.getByRole("dialog").waitFor({ state: "detached" });
    expect(scale).toBeGreaterThanOrEqual(0.985 - 1e-6);
    expect(scale).toBeLessThan(1);

    const spin = await page
      .locator("[data-spinner]")
      .first()
      .evaluate((element) => element.getAnimations()[0]?.effect?.getComputedTiming().duration);
    expect(spin).toBe(700);

    await page.locator("#shell").scrollIntoViewIfNeeded();
    await page.getByRole("button", { name: ds.blocks.shell.pendingDemo, exact: true }).click();
    const sweep = page.locator("[data-pending-bar] > span");
    await sweep.waitFor();
    expect(
      await sweep.evaluate((element) => getComputedStyle(element).animationTimingFunction),
    ).toBe("cubic-bezier(0.65, 0, 0.35, 1)");
  });
});

const smallControls = (page: Page): Array<[string, Locator]> => [
  ["chips tab", page.getByRole("tablist", { name: ds.tabs.chipsLabel }).getByRole("tab").first()],
  [
    "icon tab",
    page.getByRole("tablist", { name: ds.tabs.sheetLabel, exact: true }).getByRole("tab").first(),
  ],
  [
    "segmented tab",
    page.getByRole("tablist", { name: ds.segmented.periodLabel }).getByRole("tab").first(),
  ],
  ["menu icon", page.getByRole("button", { name: ds.blocks.kanban.menuLabel, exact: true })],
  ["switch", page.getByRole("switch", { name: ds.blocks.settingsRows.sleep, exact: true })],
];

const touchArea = (control: Locator) =>
  control.evaluate((element) => {
    const area = getComputedStyle(element, "::before");
    return area.content === "none"
      ? null
      : { width: parseFloat(area.width), height: parseFloat(area.height) };
  });

describe("굵은 포인터의 누르는 영역(브라우저, C16)", () => {
  it("터치 화면에서는 작은 컨트롤마다 누르는 영역이 44px 이상이다", async (context) => {
    const page = await openDs(context, { hasTouch: true, isMobile: true });
    expect(await page.evaluate(() => matchMedia("(pointer: coarse)").matches)).toBe(true);
    for (const [name, control] of smallControls(page)) {
      const area = await touchArea(control);
      expect([name, area !== null && area.width >= 44 && area.height >= 44]).toEqual([name, true]);
    }
  });

  it("마우스에서는 탭·메뉴 단추의 누르는 영역을 넓히지 않는다", async (context) => {
    const page = await openDs(context);
    expect(await page.evaluate(() => matchMedia("(pointer: coarse)").matches)).toBe(false);
    for (const [name, control] of smallControls(page).filter(([name]) => name !== "switch")) {
      expect([name, await touchArea(control)]).toEqual([name, null]);
    }
  });
});

describe("런 패널 아이콘 탭 포커스 링(브라우저, D11)", () => {
  it("키보드로 아이콘 탭에 가면 포커스 링 네 변이 탭 목록 안에 다 보인다", async (context) => {
    const page = await openDs(context);
    const chips = page.getByRole("tablist", { name: ds.tabs.chipsLabel });
    await chips.getByRole("tab", { selected: true }).focus();
    await page.keyboard.press("Tab");
    const iconTabs = page.getByRole("tablist", { name: ds.tabs.sheetLabel, exact: true });
    const focused = iconTabs.getByRole("tab", { selected: true });
    expect(await focused.evaluate((element) => element === document.activeElement)).toBe(true);
    const fit = await focused.evaluate((element) => {
      const style = getComputedStyle(element);
      const reach = parseFloat(style.outlineOffset) + parseFloat(style.outlineWidth);
      const tab = element.getBoundingClientRect();
      const list = element.closest('[role="tablist"]')?.getBoundingClientRect();
      if (list === undefined || style.outlineStyle === "none") return null;
      return {
        top: tab.top - reach >= list.top,
        right: tab.right + reach <= list.right,
        bottom: tab.bottom + reach <= list.bottom,
        left: tab.left - reach >= list.left,
      };
    });
    expect(fit).toEqual({ top: true, right: true, bottom: true, left: true });
  });
});
