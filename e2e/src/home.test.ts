/// <reference lib="dom" />

import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  toAgentId,
  toAgentRef,
  toCodeHostKind,
  toLabelId,
  toPermissionRequestId,
  toPullRequestId,
  toQuestionId,
  toRunnerId,
  toRunnerKind,
  toRunnerProjectId,
  toTicketKey,
  toTrackerProjectId,
  toTrackerStateId,
  toWorktreeRef,
} from "@ganger/core";
import type { RunId, TicketKey } from "@ganger/core";
import {
  SecretBox,
  assignRun,
  changeRunState,
  completeRunControlRequest,
  listPendingRunControlRequests,
  listRunQuestions,
  migrate,
  openDatabase,
  recordPermissionWaits,
  recordRunQuestions,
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
import type { Browser, BrowserContext, Locator, Page } from "playwright-core";
import type { Plugin, ViteDevServer } from "vite";
import { afterAll, beforeAll, beforeEach, describe, expect, it, onTestFailed } from "vitest";
import home from "../../apps/web/messages/ko/home.json" with { type: "json" };
import questionJson from "../../apps/web/messages/ko/question.json" with { type: "json" };
import runJson from "../../apps/web/messages/ko/run.json" with { type: "json" };
import runsJson from "../../apps/web/messages/ko/runs.json" with { type: "json" };
import shellJson from "../../apps/web/messages/ko/shell.json" with { type: "json" };
import tickets from "../../apps/web/messages/ko/tickets.json" with { type: "json" };
import {
  EXTRA_TRACKER_TICKETS,
  connection,
  extraTrackerTicketsEnv,
  fakeKind,
  trackerProject,
  workspaceId,
} from "./browser/fixtures.js";
import { startWebServer } from "./web-server.js";

const webRoot = fileURLToPath(new URL("../../apps/web", import.meta.url));
const adaptersModule = join(webRoot, "src/server/adapters.ts");
const fakeAdaptersModule = fileURLToPath(new URL("./browser/fake-adapters.ts", import.meta.url));
const resultsDir = fileURLToPath(new URL("../test-results", import.meta.url));

const runnerKind = toRunnerKind("fake");
const runnerId = toRunnerId("runner-a");
const runnerProject = toRunnerProjectId("fake:acme/web");
const agent = toAgentId("claude");
const encryptionKey = new Uint8Array(32).fill(7);
const opsWorkspace = toWorkspaceId("ws-ops");
const opsProject = toTrackerProjectId("tp-ops");
const opsKey = "OPS-1";

let dir: string;
let db: Database;
let web: ViteDevServer;
let baseUrl: string;
let browser: Browser;
let context: BrowserContext;
let page: Page;
const runIds = new Map<string, RunId>();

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
  dir = mkdtempSync(join(tmpdir(), "ganger-home-"));
  const dbPath = join(dir, "ganger.db");
  db = openDatabase(dbPath);
  migrate(db);
  seed(db);

  process.env["DATABASE_PATH"] = dbPath;
  process.env["ENCRYPTION_KEY"] = Buffer.from(encryptionKey).toString("base64");
  process.env[EXTRA_TRACKER_TICKETS] = extraTrackerTicketsEnv([
    { key: "ACME-31" },
    { key: "ACME-34" },
  ]);
  ({ server: web, baseUrl } = await startWebServer({
    plugins: [fakeAdapters],
    cacheDir: join(dir, "vite-cache"),
  }));

  browser = await chromium.launch({ channel: "chrome" });

  const warm = await browser.newPage({ baseURL: baseUrl, locale: "ko-KR" });
  warm.setDefaultTimeout(110_000);
  await openHome(warm);
  await warm.close();
}, 240_000);

afterAll(async () => {
  await browser?.close();
  await web?.close();
  db?.$client.close();
  delete process.env["DATABASE_PATH"];
  delete process.env["ENCRYPTION_KEY"];
  delete process.env[EXTRA_TRACKER_TICKETS];
  if (dir !== undefined) rmSync(dir, { recursive: true, force: true });
});

beforeEach(async (test) => {
  context = await browser.newContext({ baseURL: baseUrl, locale: "ko-KR" });
  page = await context.newPage();
  page.setDefaultTimeout(30_000);
  const current = page;
  onTestFailed(async () => {
    mkdirSync(resultsDir, { recursive: true });
    const name = test.task.name.replace(/[^\p{L}\p{N}_-]+/gu, "-");
    await current.screenshot({ path: join(resultsDir, `${name}.png`), fullPage: true });
  });
});

const longChoice =
  "Keep the cache in SQLite so that it survives restarts, and add a nightly job that removes entries older than thirty days from every table";

const settledKeys = ["ACME-50", "ACME-51", "ACME-52", "ACME-53", "ACME-54", "ACME-55"];

function doneHeadLink(target: Page): Locator {
  const name = new RegExp(
    `^${home.board.doneLink.replace("{column}", home.column.done).replace("{count}", "\\d+")}$`,
  );
  return target.getByRole("region", { name: home.column.done }).getByRole("link", { name });
}

function settledCards(target: Page): Locator {
  return target
    .getByRole("region", { name: home.column.done })
    .locator("[data-settled] li[data-run]");
}

async function refetchScreen(target: Page): Promise<void> {
  await target.evaluate(() => {
    const field = (owner: unknown, name: string): unknown =>
      typeof owner === "object" && owner !== null ? Reflect.get(owner, name) : undefined;
    const router: unknown = Reflect.get(window, "__TSR_ROUTER__");
    const client = field(field(field(router, "options"), "context"), "queryClient");
    const invalidate = field(client, "invalidateQueries");
    if (typeof invalidate === "function") Reflect.apply(invalidate, client, []);
  });
}

describe("Done 칸 머리 링크(브라우저, 0186)", () => {
  it("머리를 누르면 문서를 다시 불러오지 않고 끝난 런 모두를 보여 주는 Runs 로 간다", async () => {
    await openHome(page);
    await page.evaluate(() => {
      Object.assign(globalThis, { doneHeadMarker: true });
    });
    await doneHeadLink(page).click();
    await page.waitForURL((url) => url.pathname === "/runs");
    const url = new URL(page.url());
    expect(url.searchParams.get("ws")).toBe(workspaceId);
    expect(url.searchParams.get("view")).toBe("all");
    expect(await page.evaluate(() => "doneHeadMarker" in globalThis)).toBe(true);
  });

  it("수정 키로 누르면 Dashboard 를 그대로 두고 새 탭으로 연다", async () => {
    await openHome(page);
    const opened = context.waitForEvent("page");
    await doneHeadLink(page).click({ modifiers: ["ControlOrMeta"] });
    const tab = await opened;
    try {
      await tab.waitForURL((url) => url.pathname === "/runs");
      expect(new URL(page.url()).pathname).toBe("/");
    } finally {
      await tab.close();
    }
  });

  it("끝난 카드는 5장만 보이고, 숨은 카드를 패널로 열면 그 카드도 보인다", async () => {
    await openHome(page);
    expect(await settledCards(page).count()).toBe(5);
    const shown = await settledCards(page).allInnerTexts();
    const hidden = settledKeys.find((key) => !shown.some((text) => text.includes(key)));
    if (hidden === undefined) throw new Error("no hidden settled card");
    await page.goto(`/?ws=${workspaceId}&run=${runIds.get(hidden)}`);
    await hydrated(page);
    const panel = page.getByRole("dialog");
    await panel.getByRole("heading", { name: new RegExp(hidden) }).waitFor();
    await page.keyboard.press("Escape");
    await panel.waitFor({ state: "hidden" });
    expect(await settledCards(page).count()).toBe(6);
    expect(await focusedSoon(cardButton(page, hidden))).toBe(true);
  });

  it("패널을 연 카드가 새로 끝난 런에 밀려도 남고, 닫으면 포커스가 그 카드로 돌아온다", async () => {
    await openHome(page);
    const fifth = settledCards(page).nth(4);
    const text = await fifth.innerText();
    const opened = settledKeys.find((key) => text.includes(key));
    if (opened === undefined) throw new Error("no fifth settled card");
    await cardButton(page, opened).click();
    const panel = page.getByRole("dialog");
    await panel.getByRole("heading", { name: new RegExp(opened) }).waitFor();
    ok(
      changeRunState(db, startRun(toTicketKey("ACME-56")), {
        to: "ended",
        agentResult: "reported-success",
        prState: "merged",
      }),
    );
    await refetchScreen(page);
    await card(page, "ACME-56").waitFor({ state: "attached" });
    expect(await card(page, opened).count()).toBe(1);
    await page.keyboard.press("Escape");
    await panel.waitFor({ state: "hidden" });
    expect(await focusedSoon(cardButton(page, opened))).toBe(true);
  });
});

describe("알림에서 Dashboard 열기(브라우저, 0103)", () => {
  it("주소의 run 으로 그 카드 상세 패널을 연 채로 열고, 열린 동안 주소에 run 을 남긴다(GAN-122)", async () => {
    const id = runIds.get("ACME-34");
    await page.goto(`/?ws=${workspaceId}&run=${id}`);
    await hydrated(page);
    const panel = page.getByRole("dialog");
    await panel.getByRole("heading", { name: /ACME-34/ }).waitFor();
    await page.waitForTimeout(300);
    expect(new URL(page.url()).searchParams.get("run")).toBe(id);
    await page.keyboard.press("Escape");
    await panel.waitFor({ state: "hidden" });
    await page.waitForURL((url) => !url.searchParams.has("run"));
    expect(await focusedSoon(cardButton(page, "ACME-34"))).toBe(true);
  });

  it("접힌 칸의 카드도 펼쳐 그린 뒤 패널을 열고, 닫으면 그 카드로 포커스가 돌아온다", async () => {
    for (const key of ["ACME-30", "ACME-31", "ACME-32", "ACME-33", "ACME-34"]) {
      await page.goto(`/?ws=${workspaceId}&run=${runIds.get(key)}`);
      await hydrated(page);
      const panel = page.getByRole("dialog");
      await panel.getByRole("heading", { name: new RegExp(key) }).waitFor();
      await page.keyboard.press("Escape");
      await panel.waitFor({ state: "hidden" });
      expect(await focusedSoon(cardButton(page, key))).toBe(true);
    }
  });

  it("Question 런은 답하기 상태로 열어 첫 선택지에 포커스를 준다", async () => {
    await page.goto(`/?ws=${workspaceId}&run=${runIds.get("ACME-1")}`);
    await hydrated(page);
    expect(await focusedSoon(page.getByRole("dialog").getByRole("radio", { name: "SQLite" }))).toBe(
      true,
    );
  });

  it("Permission 거절을 기다리는 런은 「질문」 탭으로 연다(GAN-25)", async () => {
    await page.goto(`/?ws=${workspaceId}&run=${runIds.get("ACME-2")}`);
    await hydrated(page);
    const panel = page.getByRole("dialog");
    await panel.getByText(home.permission.allowOnRunner.replace("{runner}", "runner-a")).waitFor();
    const question = panel.getByRole("tab", {
      name: new RegExp(`^${home.sheet.tabs.question}`),
    });
    expect(await question.getAttribute("aria-selected")).toBe("true");
  });
});

describe("Dashboard 상세 패널(브라우저, 0100)", () => {
  it("카드를 누르면 패널이 열리고 닫기·Escape·바깥 누르기로 닫으면 포커스가 카드로 돌아온다", async () => {
    await openHome(page);
    const open = cardButton(page, "ACME-34");
    const panel = page.getByRole("dialog");

    await open.click();
    await panel.getByRole("heading", { name: /ACME-34/ }).waitFor();
    expect(
      await panel
        .getByRole("link", { name: home.sheet.runDetail, exact: true })
        .getAttribute("href"),
    ).toBe(`/runs/${runIds.get("ACME-34")}?ws=${workspaceId}`);
    await panel.getByRole("button", { name: home.sheet.close }).click();
    await panel.waitFor({ state: "hidden" });
    expect(await focusedSoon(open)).toBe(true);

    await page.keyboard.press("Enter");
    await panel.waitFor();
    await page.keyboard.press("Escape");
    await panel.waitFor({ state: "hidden" });
    expect(await focusedSoon(open)).toBe(true);

    await open.click();
    await panel.waitFor();
    await page.mouse.click(20, 400);
    await panel.waitFor({ state: "hidden" });
    expect(await focusedSoon(open)).toBe(true);
  });

  it("답하기는 패널을 Question 상태로 열고 첫 선택지에 포커스를 준다", async () => {
    await openHome(page);
    await card(page, "ACME-1").getByRole("button", { name: home.card.answer }).click();
    const panel = page.getByRole("dialog");
    expect(await focusedSoon(panel.getByRole("radio", { name: "SQLite" }))).toBe(true);
    await page.keyboard.press("Escape");
    await panel.waitFor({ state: "hidden" });
    expect(await focusedSoon(cardButton(page, "ACME-1"))).toBe(true);
  });

  it("고르기 전 보내기는 고르라고 알리고, 골라도 보내지 않으며, 보내기를 눌러야 보낸 뒤 결과를 status 로 알린다", async () => {
    await openHome(page);
    await card(page, "ACME-4").getByRole("button", { name: home.card.answer }).click();
    const panel = page.getByRole("dialog");
    const send = panel.getByRole("button", { name: questionJson.send });
    const posts: string[] = [];
    page.on("request", (request) => {
      if (request.method() === "POST") posts.push(request.url());
    });

    await send.click();
    await panel.getByRole("alert").getByText(questionJson.pick).waitFor();
    expect(await panel.getByText(questionJson.pick).count()).toBe(1);
    expect(await focusedSoon(panel.getByRole("radio", { name: "Yes" }))).toBe(true);
    await panel.getByRole("radio", { name: "No" }).check();
    await panel.getByRole("radio", { name: "Yes" }).check();
    expect(await panel.getByText(questionJson.pick).count()).toBe(0);
    await page.waitForTimeout(500);
    expect(posts).toEqual([]);
    expect(unansweredQuestions("ACME-4")).toEqual(["q-4"]);

    await send.click();
    await panel.locator("[data-question-sent]").getByText(questionJson.sent.sending).waitFor();
    await panel.locator("[data-question-sent]").getByText("Yes").waitFor();
    expect(answerOf("ACME-4")).toBe("Yes");
    await card(page, "ACME-4").getByText(home.card.answered).waitFor();
    await page.keyboard.press("Escape");
    await panel.waitFor({ state: "hidden" });
    expect(await focusedSoon(cardButton(page, "ACME-4"))).toBe(true);
  });

  it("화살표로 직접 쓰기에 닿으면 포커스는 라디오에 남고, Enter 로 고르면 글쓰기 칸으로 간다(0116)", async () => {
    await openHome(page);
    await card(page, "ACME-3").getByRole("button", { name: home.card.answer }).click();
    const panel = page.getByRole("dialog");
    const other = panel.getByRole("radio", { name: questionJson.other });
    expect(await focusedSoon(panel.getByRole("radio").first())).toBe(true);
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowDown");
    expect(await other.isChecked()).toBe(true);
    expect(await focusedSoon(other)).toBe(true);
    await page.keyboard.press("Enter");
    expect(await focusedSoon(panel.getByLabel(questionJson.otherLabel))).toBe(true);
    await page.keyboard.press("Shift+Tab");
    await panel.getByRole("button", { name: questionJson.send }).click();
    await panel.getByRole("alert").getByText(questionJson.empty).waitFor();
    expect(await focusedSoon(panel.getByLabel(questionJson.otherLabel))).toBe(true);
    await page.keyboard.press("Escape");
  });

  it("나눌 선택지가 없는 질문은 라디오 없이 답 칸에 바로 쓰고 ⌘ Enter 로 보낸다(0116)", async () => {
    await openHome(page);
    await card(page, "ACME-6").getByRole("button", { name: home.card.answer }).click();
    const panel = page.getByRole("dialog");
    const input = panel.getByLabel(questionJson.answerLabel, { exact: true });
    expect(await focusedSoon(input)).toBe(true);
    expect(await panel.getByRole("radio").count()).toBe(0);
    await page.keyboard.press("ControlOrMeta+Enter");
    await panel.getByRole("alert").getByText(questionJson.empty).waitFor();
    expect(unansweredQuestions("ACME-6")).toEqual(["q-6"]);
    await input.fill("Ship it on Friday.");
    await page.keyboard.press("ControlOrMeta+Enter");
    await panel.locator("[data-question-sent]").getByText(questionJson.sent.sending).waitFor();
    expect(answerOf("ACME-6")).toBe("Ship it on Friday.");
  });

  it("선택지에서 Enter 를 누르면 고르기만 하고 보내지 않는다(0066)", async () => {
    await openHome(page);
    await card(page, "ACME-1").getByRole("button", { name: home.card.answer }).click();
    const panel = page.getByRole("dialog");
    expect(await focusedSoon(panel.getByRole("radio", { name: "SQLite" }))).toBe(true);
    const posts: string[] = [];
    page.on("request", (request) => {
      if (request.method() === "POST") posts.push(request.url());
    });
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await page.waitForTimeout(500);
    expect(posts).toEqual([]);
    expect(await panel.getByRole("radio", { name: "In memory" }).isChecked()).toBe(true);
    expect(unansweredQuestions("ACME-1")).toEqual(["q-1"]);
  });

  it("패널이 열린 화면에서 노란 주 버튼은 패널 안의 보내기 하나뿐이다(ADR 0010 6번)", async () => {
    await openHome(page);
    await card(page, "ACME-1").getByRole("button", { name: home.card.answer }).click();
    await page.getByRole("dialog").getByRole("radio", { name: "SQLite" }).waitFor();
    const primary = await page
      .locator('[data-variant="primary"]')
      .evaluateAll((els) =>
        els.filter((el) => el.getClientRects().length > 0).map((el) => el.textContent),
      );
    expect(primary).toEqual([questionJson.send]);
  });

  it("긴 선택지 문구는 패널 안에서 줄을 바꿔 다 보인다", async () => {
    await page.setViewportSize({ width: 375, height: 812 });
    await openHome(page);
    await card(page, "ACME-3").getByRole("button", { name: home.card.answer }).click();
    const text = page.getByRole("dialog").getByText(longChoice, { exact: true });
    await page.getByRole("dialog").evaluate(async (dialog) => {
      while (dialog.hasAttribute("data-starting-style")) {
        await new Promise(requestAnimationFrame);
      }
      await new Promise(requestAnimationFrame);
      await Promise.all(dialog.getAnimations().map((animation) => animation.finished));
    });
    const box = await text.evaluate((el) => {
      const rect = el.getBoundingClientRect();
      const lineHeight = Number.parseFloat(getComputedStyle(el).lineHeight);
      const dialog = el.closest('[role="dialog"]')?.getBoundingClientRect();
      return {
        clipped: el.scrollWidth > el.clientWidth,
        lines: Math.round(rect.height / lineHeight),
        inside: dialog !== undefined && rect.left >= dialog.left && rect.right <= dialog.right,
        viewport: rect.right <= window.innerWidth,
      };
    });
    expect(box).toMatchObject({ clipped: false, inside: true, viewport: true });
    expect(box.lines).toBeGreaterThan(1);
  });

  it("보내기에 실패한 뒤 패널을 닫았다 다시 열면 예전 오류가 없다(0066)", async () => {
    await openHome(page);
    await page.route("**/_serverFn/**", async (route) => {
      if (route.request().method() === "POST") await route.abort();
      else await route.continue();
    });
    const panel = page.getByRole("dialog");
    const answer = card(page, "ACME-1").getByRole("button", { name: home.card.answer });
    await answer.click();
    await panel.getByRole("radio", { name: "SQLite" }).check();
    await panel.getByRole("button", { name: questionJson.send }).click();
    await panel.getByRole("alert").getByText(questionJson.failed).waitFor();
    await page.keyboard.press("Escape");
    await panel.waitFor({ state: "hidden" });
    await answer.click();
    await panel.getByRole("radio", { name: "SQLite" }).waitFor();
    expect(await panel.getByText(questionJson.failed).count()).toBe(0);
    await page.keyboard.press("Escape");
    await panel.waitFor({ state: "hidden" });
    await page.unroute("**/_serverFn/**");
  });

  it("Permission 카드의 패널은 러너에서 허용하라고 안내하고, 거절을 보내면 패널을 닫고 토스트로 알린다(0193)", async () => {
    await openHome(page);
    await cardButton(page, "ACME-5").click();
    const panel = page.getByRole("dialog");
    await panel.getByRole("tab", { name: new RegExp(`^${home.sheet.tabs.question}`) }).click();
    await panel.getByText(home.permission.allowOnRunner.replace("{runner}", "runner-a")).waitFor();
    await panel.getByRole("tabpanel").getByText("rm -rf build").waitFor();
    await panel.getByLabel(home.permission.reasonLabel).fill("Keep the build folder.");
    await panel.getByRole("button", { name: home.permission.send }).click();
    await panel.waitFor({ state: "hidden" });
    await page
      .locator('[data-slot="toast-title"]')
      .getByText(home.sheetSent.denied.replace("{key}", "ACME-5"))
      .waitFor();
    expect(await focusedSoon(cardButton(page, "ACME-5"))).toBe(true);
  });

  it("「PR」 탭의 커밋 줄은 접혀 있다가 펼치면 최근 커밋부터 보이고, 긴 메시지는 줄임표로 자르며 새 탭 링크다(0200)", async () => {
    await openHome(page);
    await page
      .getByRole("region", { name: home.column.running })
      .getByRole("button", { name: /개 더 보기$/ })
      .click();
    await cardButton(page, "ACME-40").click();
    const panel = page.getByRole("dialog");
    await panel
      .getByRole("tab", { name: new RegExp(`^${home.sheet.tabs.prWithId.replace(" {pr}", "")}`) })
      .click();
    await panel.getByText("#40 Retry failed payments").waitFor();
    await panel.getByText("acme/wt-ACME-40 → develop").waitFor();
    const toggle = panel.getByRole("button", { name: /^커밋 3개 · 마지막 / });
    expect(await toggle.getAttribute("aria-expanded")).toBe("false");
    expect(await panel.locator("a[data-commit]").count()).toBe(0);

    await toggle.click();
    expect(await toggle.getAttribute("aria-expanded")).toBe("true");
    const links = panel.locator("a[data-commit]");
    await links.first().waitFor();
    expect(
      await links.evaluateAll((els) => els.map((el) => el.getAttribute("data-commit"))),
    ).toEqual(["c3c3c3c", "c2c2c2c", "c1c1c1c"]);
    const long = links.nth(1);
    expect(await long.getAttribute("target")).toBe("_blank");
    expect(await long.getAttribute("href")).toBe(
      "https://code.example.com/acme/web/commit/c2c2c2c2c2",
    );
    const headline = long.locator(`[title="${longCommitHeadline}"]`);
    expect(
      await headline.evaluate((el) => ({
        clipped: el.scrollWidth > el.clientWidth,
        ellipsis: getComputedStyle(el).textOverflow,
        wrap: getComputedStyle(el).whiteSpace,
      })),
    ).toEqual({ clipped: true, ellipsis: "ellipsis", wrap: "nowrap" });
    const scroll = await panel.evaluate((el) => {
      const lists = [...el.querySelectorAll("ol")].filter((list) =>
        list.querySelector("a[data-commit]"),
      );
      return lists.map((list) => getComputedStyle(list).overflowY);
    });
    expect(scroll).toEqual(["visible"]);

    await toggle.click();
    expect(await links.count()).toBe(0);
  });

  it("Failed 카드의 패널은 「런」 탭 지나온 일에 끝남 사건과 처음부터 다시 맡기기를, 「PR」 탭에 PR 결과를 보이고, 다시 맡기기는 화면을 옮기지 않고 할당 대화상자를 연다(0199, GAN-44, GAN-144 Q3·Q4)", async () => {
    await openHome(page);
    await cardButton(page, "ACME-34").click();
    const panel = page.getByRole("dialog");
    await panel.getByText(home.sheet.timeline.title).waitFor();
    await panel.getByText(home.sheet.timeline.ended["timed-out"]).waitFor();
    await panel.getByRole("tab", { name: home.sheet.tabs.run, selected: true }).waitFor();
    await panel
      .getByRole("tab", { name: new RegExp(`^${home.sheet.tabs.prWithId.replace(" {pr}", "")}`) })
      .click();
    await panel.getByText(home.sheet.pr.noneEnded).waitFor();
    await panel.getByRole("tab", { name: home.sheet.tabs.run }).click();
    const retry = panel.getByRole("button", { name: runJson.failedRun.retry, exact: true });
    await expect.poll(() => retry.getAttribute("aria-busy")).toBe(null);
    expect(await retry.getAttribute("data-variant")).toBe("primary");
    expect(await panel.locator('a[href^="/tickets"]').count()).toBe(0);

    const shown = page.url();
    await retry.click();
    const assign = page.getByRole("dialog", {
      name: tickets.assign.title.replace("{key}", "ACME-34"),
    });
    await assign.waitFor();
    expect(page.url()).toBe(shown);
    await assign.getByRole("button", { name: tickets.assign.cancel, exact: true }).click();
    await assign.waitFor({ state: "detached" });
    await expect.poll(() => retry.evaluate((node) => node === document.activeElement)).toBe(true);
    expect(await panel.isVisible()).toBe(true);
  });
});

describe("Dashboard 칸반 배치(브라우저, 0100)", () => {
  it("처리할 일만 보기는 꼬리표 카드만 남기고 새로 고침 뒤에도 남는다", async () => {
    await openHome(page);
    const running = page.getByRole("region", { name: home.column.running });
    const count = running.locator("h2 + span");
    expect(await count.textContent()).toBe("7");
    await page.getByRole("tab", { name: new RegExp(`^${home.view.todo}`) }).click();
    await page.waitForURL(/view=todo/);
    await expect.poll(() => count.textContent()).toBe("3");
    expect(await running.locator("li:not([data-tag])").count()).toBe(0);
    await card(page, "ACME-40").waitFor({ state: "detached" });
    await page.reload();
    await hydrated(page);
    expect(page.url()).toContain("view=todo");
    expect(
      await page
        .getByRole("tab", { name: new RegExp(`^${home.view.todo}`) })
        .getAttribute("aria-selected"),
    ).toBe("true");
    expect(
      await page
        .getByRole("region", { name: home.column.running })
        .locator("li:not([data-tag])")
        .count(),
    ).toBe(0);
  });

  it("폭마다 가로 스크롤이 없고, 넓으면 Runners 열이 칸반 오른쪽, 좁으면 아래에 있다", async () => {
    for (const width of [1728, 1280, 900, 400, 320]) {
      await page.setViewportSize({ width, height: 900 });
      await openHome(page);
      const layout = await page.evaluate(() => {
        const rect = (name: string) =>
          document.querySelector(`section[aria-label="${name}"]`)?.getBoundingClientRect();
        const done = rect("Done");
        const runners = rect("Runners");
        return {
          page: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          clipped: [...document.querySelectorAll("li")]
            .filter((li) => li.getBoundingClientRect().right > window.innerWidth + 1)
            .map((li) => li.textContent),
          runnersRight: done !== undefined && runners !== undefined && runners.left >= done.right,
          runnersBelow: done !== undefined && runners !== undefined && runners.top >= done.bottom,
        };
      });
      expect({
        width,
        page: layout.page,
        clipped: layout.clipped,
        runners: layout.runnersRight ? "right" : layout.runnersBelow ? "below" : "other",
      }).toEqual({ width, page: 0, clipped: [], runners: width >= 1440 ? "right" : "below" });
    }
  });

  it("행동이 있는 카드의 바닥 줄은 좁은 칸에서도 낱말을 끊지 않고 행동 버튼과 겹치지 않는다", async () => {
    for (const width of [960, 1100, 1440, 1728, 400]) {
      await page.setViewportSize({ width, height: 900 });
      await openHome(page);
      const foot = await cardButton(page, "ACME-3").evaluate((button) => {
        const footId = button.getAttribute("aria-describedby")?.split(" ").at(-1) ?? "";
        const footEl = document.getElementById(footId);
        const meta = footEl?.firstElementChild;
        const action = button.nextElementSibling;
        if (footEl === null || !(meta instanceof HTMLElement) || action === null) return null;
        const metaRect = meta.getBoundingClientRect();
        const actionRect = action.getBoundingClientRect();
        const lineHeight = Number.parseFloat(getComputedStyle(meta).lineHeight);
        return {
          metaLines: Math.round(metaRect.height / lineHeight),
          overlaps:
            actionRect.top < metaRect.bottom &&
            actionRect.left < metaRect.right &&
            actionRect.right > metaRect.left,
        };
      });
      expect({ width, foot }).toEqual({ width, foot: { metaLines: 1, overlaps: false } });
    }
  });

  it("러너 문제는 Runners 열의 러너 행과 빨간 상자로 보인다(0069)", async () => {
    await openHome(page);
    const runners = page.getByRole("region", { name: home.section.runners });
    const offline = runners.locator(`a[href="/runners?ws=${workspaceId}&sel=runner-b"]`);
    await offline.getByText("runner-b", { exact: true }).waitFor();
    const capacity = home.runners.capacity.replace("{total}", "1").replace("{used}", "0");
    await offline.getByRole("img", { name: capacity, exact: true }).waitFor();
    const problem = runners.getByRole("region", {
      name: home.runners.problemTitle.replace("{count}", "1"),
    });
    expect(await problem.getByRole("link", { name: home.runners.fix }).getAttribute("href")).toBe(
      `/runners?ws=${workspaceId}`,
    );
  });

  it("Done 꼬리표 카드는 4장만 보이고 더 보기를 누르면 펼치고 처음 숨었던 카드로 포커스를 옮긴다", async () => {
    await openHome(page);
    const done = page.getByRole("region", { name: home.column.done });
    expect(await done.locator("li[data-tag]").count()).toBe(4);
    const more = done.getByRole("button", { name: home.board.more.replace("{count}", "1") });
    await more.click();
    await done.locator("li[data-tag]").nth(4).waitFor();
    expect(await more.count()).toBe(0);
    expect(
      await focusedSoon(done.locator("li[data-tag]").nth(4).locator("button[aria-haspopup]")),
    ).toBe(true);
  });

  it("모든 Workspace 보기에서도 칸과 Runners 열을 보이고 카드에 Workspace 이름을 붙인다(0066)", async () => {
    await page.goto("/?ws=all");
    await hydrated(page);
    for (const name of Object.values(home.column))
      await page.getByRole("region", { name }).waitFor();
    await page.getByRole("region", { name: home.section.runners }).waitFor();
    expect(await card(page, "ACME-1").getByText(/Acme/).count()).toBeGreaterThan(0);
  });

  it("모든 Workspace 보기 Dashboard 에는 Workspace 고르기 탭 묶음이 없고 여러 Workspace 카드를 함께 보인다(GAN-31)", async () => {
    await page.goto("/?ws=all");
    await hydrated(page);
    await card(page, "ACME-1").waitFor();
    await card(page, opsKey).waitFor();
    expect(await page.getByRole("tablist", { name: shellJson.workspace.pick }).count()).toBe(0);
    expect(new URL(page.url()).searchParams.get("in")).toBeNull();
  });

  it("글쓰기 칸 글자 크기는 폭이 아니라 포인터로 바뀐다(정밀 14px, 터치 16px)", async () => {
    const fontSizeAt = async (target: Page, width: number) => {
      await target.setViewportSize({ width, height: 900 });
      await openHome(target);
      await card(target, "ACME-3").getByRole("button", { name: home.card.answer }).click();
      const panel = target.getByRole("dialog");
      await panel.getByRole("radio", { name: questionJson.other }).check();
      const size = await panel
        .getByLabel(questionJson.otherLabel)
        .evaluate((input) => getComputedStyle(input).fontSize);
      await target.keyboard.press("Escape");
      return size;
    };
    expect(await fontSizeAt(page, 1280)).toBe("14px");
    expect(await fontSizeAt(page, 375)).toBe("14px");

    const touch = await browser.newContext({ baseURL: baseUrl, locale: "ko-KR", hasTouch: true });
    try {
      const tablet = await touch.newPage();
      tablet.setDefaultTimeout(30_000);
      expect(await fontSizeAt(tablet, 1180)).toBe("16px");
    } finally {
      await touch.close();
    }
  });

  it("폭 전체 카드 버튼은 보이는 높이 36px 이고, 터치에서만 누르는 영역을 44px 높이로 넓힌다(0198)", async () => {
    const hitArea = async (target: Page) => {
      await openHome(target);
      const button = card(target, "ACME-3").getByRole("button", { name: home.card.answer });
      return button.evaluate((el) => {
        const before = getComputedStyle(el, "::before");
        return {
          height: el.getBoundingClientRect().height,
          content: before.content,
          before: [before.width, before.height],
        };
      });
    };
    const mouse = await hitArea(page);
    expect(mouse.height).toBe(36);
    expect(mouse.content).toBe("none");

    const touch = await browser.newContext({ baseURL: baseUrl, locale: "ko-KR", hasTouch: true });
    try {
      const tablet = await touch.newPage();
      tablet.setDefaultTimeout(30_000);
      const coarse = await hitArea(tablet);
      expect(coarse.content).not.toBe("none");
      const [width, height] = coarse.before.map((v) => Number.parseFloat(v ?? "0"));
      expect(width).toBeGreaterThanOrEqual(44);
      expect(height).toBe(44);
    } finally {
      await touch.close();
    }
  });

  it("새로 고치지 않아도 새 Question 카드가 보인다", async () => {
    await openHome(page);
    expect(await card(page, "ACME-9").count()).toBe(0);
    const run = startRun(toTicketKey("ACME-9"));
    ok(changeRunState(db, run, { to: "waiting-for-input" }));
    recordRunQuestions(db, run, [
      { id: toQuestionId("q-9"), body: "Ship it?", options: [], askedAt: new Date() },
    ]);
    await card(page, "ACME-9")
      .getByRole("button", { name: home.card.answer })
      .waitFor({ timeout: 25_000 });
  });

  it("다시 읽기가 실패해도 열린 패널과 쓰던 답을 그대로 둔다", async () => {
    await openHome(page);
    await card(page, "ACME-3").getByRole("button", { name: home.card.answer }).click();
    const panel = page.getByRole("dialog");
    await panel.getByRole("radio", { name: questionJson.other }).check();
    const input = panel.getByLabel(questionJson.otherLabel);
    await input.fill("half-written answer");

    let failed = 0;
    await page.route("**/_serverFn/**", async (route) => {
      failed += 1;
      await route.abort();
    });
    ok(changeRunState(db, startRun(toTicketKey("ACME-10")), { to: "waiting-for-input" }));
    await expect.poll(() => failed, { timeout: 10_000 }).toBeGreaterThan(0);
    await page.waitForTimeout(1_000);
    await page.unroute("**/_serverFn/**");

    expect(await input.inputValue()).toBe("half-written answer");
  });
});

describe("Done 처리할 일 카드 제한(브라우저, 0186)", () => {
  it("패널을 열었던 처리할 일 카드가 새 카드에 밀려도 목록을 펼치지 않는다", async () => {
    await openHome(page);
    const done = page.getByRole("region", { name: home.column.done });
    await done.locator("li[data-tag]").nth(3).locator('button[aria-haspopup="dialog"]').click();
    const panel = page.getByRole("dialog");
    await panel.waitFor();
    await page.keyboard.press("Escape");
    await panel.waitFor({ state: "hidden" });
    ok(
      changeRunState(db, startRun(toTicketKey("ACME-57")), {
        to: "ended",
        agentResult: "timed-out",
        prState: "none",
      }),
    );
    await refetchScreen(page);
    await card(page, "ACME-57").waitFor();
    expect(await done.locator("li[data-tag]").count()).toBe(4);
    await done.getByRole("button", { name: /개 더 보기$/ }).waitFor();
  });
});

describe("Dashboard·런 패널 다듬기(브라우저, GAN-122)", () => {
  const sheet = home.sheet;

  function humanCheckRun(key: string): void {
    const id = startRun(toTicketKey(key));
    ok(changeRunState(db, id, { to: "waiting-for-input" }));
    recordRunQuestions(db, id, [
      {
        id: toQuestionId(`hc-${key}`),
        kind: "human-check",
        body: "미리보기를 확인해 주세요",
        options: [],
        askedAt: new Date(),
      },
    ]);
  }

  function pausedRun(key: string): void {
    ok(changeRunState(db, startRun(toTicketKey(key)), { to: "paused", source: "runner" }));
  }

  function scroller(target: Page): Promise<number> {
    return target.evaluate(() => {
      const card = document.querySelector("li[data-run]");
      let node = card?.parentElement ?? null;
      const scrolls = (element: HTMLElement) =>
        element.scrollHeight > element.clientHeight &&
        ["auto", "scroll"].includes(getComputedStyle(element).overflowY);
      while (node !== null && !scrolls(node)) node = node.parentElement;
      if (node === null) return -1;
      node.setAttribute("data-test-scroller", "");
      node.style.setProperty("overflow-anchor", "none");
      return node.scrollTop;
    });
  }

  const scrollTop = (target: Page) =>
    target.evaluate(() => document.querySelector("[data-test-scroller]")?.scrollTop ?? -1);

  it("카드를 눌러 연 패널은 주소에 run 을 남기고 닫으면 지운다(B12)", async () => {
    await openHome(page);
    await cardButton(page, "ACME-34").click();
    await page
      .getByRole("dialog")
      .getByRole("heading", { name: /ACME-34/ })
      .waitFor();
    await page.waitForURL((url) => url.searchParams.get("run") === runIds.get("ACME-34"));
    expect(new URL(page.url()).searchParams.get("ws")).toBe(workspaceId);
    await page.keyboard.press("Escape");
    await page.getByRole("dialog").waitFor({ state: "hidden" });
    await page.waitForURL((url) => !url.searchParams.has("run"));
  });

  it("Permission 카드의 거절하기는 Question 카드 답하기와 같은 자리·크기이고 누르면 질문 탭으로 연다(B1)", async () => {
    await openHome(page);
    const deny = card(page, "ACME-2").getByRole("button", { name: home.card.deny });
    const answer = card(page, "ACME-1").getByRole("button", { name: home.card.answer });
    const [denyBox, answerBox, denyCard, answerCard] = await Promise.all([
      boxOf(deny),
      boxOf(answer),
      boxOf(cardButton(page, "ACME-2")),
      boxOf(cardButton(page, "ACME-1")),
    ]);
    expect(denyBox.height).toBeCloseTo(answerBox.height, 0);
    expect(denyBox.width).toBeCloseTo(answerBox.width, 0);
    expect(denyCard.y + denyCard.height - (denyBox.y + denyBox.height)).toBeCloseTo(
      answerCard.y + answerCard.height - (answerBox.y + answerBox.height),
      0,
    );
    expect(await deny.getAttribute("data-variant")).toBe("secondary");
    await deny.click();
    const question = page
      .getByRole("dialog")
      .getByRole("tab", { name: new RegExp(`^${sheet.tabs.question}`) });
    await expect.poll(() => question.getAttribute("aria-selected")).toBe("true");
  });

  it("마우스로 연 패널은 제목에 링 없이 포커스를 두고, 키보드로 열 때만 링을 그린다(B8)", async () => {
    await openHome(page);
    const panel = page.getByRole("dialog");
    await cardButton(page, "ACME-34").click();
    const title = panel.locator("[data-sheet-title]");
    expect(await focusedSoon(title)).toBe(true);
    expect(await title.evaluate((el) => el.matches(":focus-visible"))).toBe(false);
    expect(await title.evaluate((el) => getComputedStyle(el).outlineStyle)).toBe("none");
    expect(await title.getAttribute("tabindex")).toBe("-1");
    await page.keyboard.press("Escape");
    await panel.waitFor({ state: "hidden" });
    expect(await focusedSoon(cardButton(page, "ACME-34"))).toBe(true);
    await page.keyboard.press("Enter");
    expect(await focusedSoon(title)).toBe(true);
    expect(await title.evaluate((el) => el.matches(":focus-visible"))).toBe(true);
    expect(await title.evaluate((el) => getComputedStyle(el).outlineStyle)).toBe("solid");
  });

  it("Dashboard 머리 토글과 카드 … 메뉴 항목은 32px 이상, 메뉴는 120px 이상이고 카드 시간 글자를 덮지 않는다(B10)", async () => {
    await openHome(page);
    for (const name of [home.view.all, new RegExp(`^${home.view.todo}`)]) {
      const toggle = page.getByRole("tab", { name });
      expect((await boxOf(toggle)).height).toBeGreaterThanOrEqual(32);
    }
    const more = page
      .getByRole("region", { name: home.column.running })
      .getByRole("button", { name: /개 더 보기$/ });
    if ((await more.count()) > 0) await more.click();
    await card(page, "ACME-40")
      .getByRole("button", { name: home.card.menu.replace("{key}", "ACME-40") })
      .click();
    const menu = page.getByRole("menu");
    await menu.waitFor();
    await menu.evaluate((el) =>
      Promise.all(el.getAnimations({ subtree: true }).map((animation) => animation.finished)),
    );
    const item = menu.getByRole("menuitem", { name: home.card.pause });
    expect((await boxOf(item)).height).toBeGreaterThanOrEqual(32);
    const menuBox = await boxOf(menu);
    expect(menuBox.width).toBeGreaterThanOrEqual(120);
    const time = await boxOf(card(page, "ACME-40").locator("[data-card-time]"));
    const overlaps =
      menuBox.x < time.x + time.width &&
      time.x < menuBox.x + menuBox.width &&
      menuBox.y < time.y + time.height &&
      time.y < menuBox.y + menuBox.height;
    expect(overlaps).toBe(false);
    await page.keyboard.press("Escape");
  });

  it("Done 칸 머리 링크는 hover 때 밑줄을 긋고 › 를 단다(B10)", async () => {
    await openHome(page);
    const link = doneHeadLink(page);
    const chevron = link.locator("[data-head-chevron] svg");
    expect(await chevron.isVisible()).toBe(true);
    const heading = link.getByRole("heading", { name: home.column.done });
    const underline = () => heading.evaluate((el) => getComputedStyle(el).textDecorationLine);
    expect(await underline()).toBe("none");
    await link.hover();
    await expect.poll(underline).toBe("underline");
  });

  it("Human Check 확인·Failed 확인 뒤 포커스를 돌려줄 카드가 화면 밖이어도 스크롤 위치가 그대로다(B5)", async () => {
    humanCheckRun("ACME-70");
    await page.setViewportSize({ width: 1280, height: 520 });
    for (const done of [
      { key: "ACME-70", send: questionJson.humanCheck.confirm },
      { key: "ACME-30", send: sheet.clearTodo },
    ]) {
      await openRun(page, done.key);
      const panel = await settledPanel(page);
      expect(await scroller(page)).toBeGreaterThanOrEqual(0);
      const room = await page.evaluate((key) => {
        const node = document.querySelector("[data-test-scroller]");
        const target = [...document.querySelectorAll("li[data-run]")].find((li) =>
          li.textContent.includes(key),
        );
        if (node === null || target === undefined) return 0;
        node.scrollTop =
          target.getBoundingClientRect().bottom - node.getBoundingClientRect().top + 40;
        return node.scrollHeight - node.clientHeight - node.scrollTop;
      }, done.key);
      expect(room).toBeGreaterThan(200);
      const before = await scrollTop(page);
      expect(before).toBeGreaterThan(0);
      expect(await cardButton(page, done.key).isVisible()).toBe(true);
      expect(
        await cardButton(page, done.key).evaluate((el) => {
          const box = el.getBoundingClientRect();
          const area = document.querySelector("[data-test-scroller]")?.getBoundingClientRect();
          return area !== undefined && (box.bottom <= area.top || box.top >= area.bottom);
        }),
      ).toBe(true);
      await panel.getByRole("button", { name: done.send }).click();
      await panel.waitFor({ state: "hidden" });
      expect(await focusedSoon(cardButton(page, done.key))).toBe(true);
      await page.waitForTimeout(600);
      expect(await scrollTop(page)).toBe(before);
    }
  });

  it("패널 행동 줄은 오른쪽 끝에 모이고 주 버튼이 가장 오른쪽이며, 런 취소는 재개와 떨어진 왼쪽 끝 위험 글자다(B3, B9)", async () => {
    humanCheckRun("ACME-71");
    pausedRun("ACME-72");
    await page.setViewportSize({ width: 1280, height: 900 });
    const rows = [
      {
        key: "ACME-71",
        order: [questionJson.humanCheck.requestChanges, questionJson.humanCheck.confirm],
      },
      { key: "ACME-31", order: [sheet.clearTodo, runJson.failedRun.retry] },
      { key: "ACME-72", order: [home.card.resume] },
    ];
    for (const row of rows) {
      await openRun(page, row.key);
      const panel = await settledPanel(page);
      const area = await boxOf(panel.getByRole("tabpanel").filter({ visible: true }));
      const buttons = row.order.map((name) => panel.getByRole("button", { name, exact: true }));
      for (const button of buttons) {
        await expect.poll(() => button.getAttribute("aria-busy")).not.toBe("true");
      }
      const boxes = await Promise.all(buttons.map(boxOf));
      const last = boxes.at(-1);
      if (last === undefined) throw new Error("no buttons");
      expect(last.x + last.width).toBeCloseTo(area.x + area.width, 0);
      for (let i = 1; i < boxes.length; i += 1) {
        expect(boxes[i]?.x ?? 0).toBeGreaterThan(boxes[i - 1]?.x ?? 0);
      }
      await page.keyboard.press("Escape");
    }
  });

  it("Paused 런 패널의 런 취소는 재개와 떨어진 왼쪽 끝 위험 글자이고 Run 상세와 같은 확인을 거쳐 취소한다(B3)", async () => {
    pausedRun("ACME-73");
    await page.setViewportSize({ width: 1280, height: 900 });
    await openRun(page, "ACME-73");
    const panel = await settledPanel(page);
    const area = await boxOf(panel.getByRole("tabpanel").filter({ visible: true }));
    const resume = await boxOf(panel.getByRole("button", { name: home.card.resume, exact: true }));
    const cancel = panel.getByRole("button", { name: runJson.cancel.trigger });
    expect(await cancel.getAttribute("data-variant")).toBe("danger");
    const cancelBox = await boxOf(cancel);
    expect(cancelBox.x).toBeCloseTo(area.x, 0);
    expect(resume.x - (cancelBox.x + cancelBox.width)).toBeGreaterThan(40);
    await cancel.click();
    const confirm = page.getByRole("dialog", { name: runJson.cancel.title });
    await confirm.waitFor();
    await confirm.getByRole("button", { name: runJson.cancel.confirm }).click();
    await confirm.waitFor({ state: "hidden" });
    await page
      .getByRole("dialog", { name: /ACME-73/ })
      .getByText(sheet.cancelling)
      .waitFor();
    const title = page.getByRole("dialog", { name: /ACME-73/ }).locator("[data-sheet-title]");
    expect(await focusedSoon(title)).toBe(true);
    await page.waitForTimeout(500);
    expect(await title.evaluate((el) => el === document.activeElement)).toBe(true);
    expect(await title.evaluate((el) => getComputedStyle(el).outlineStyle)).toBe("none");
  });

  it("런 취소 확인의 물러나기는 그대로 두기이고 누르면 런을 그대로 둔다(GAN-137 H2)", async () => {
    pausedRun("ACME-75");
    await openRun(page, "ACME-75");
    const panel = await settledPanel(page);
    await panel.getByRole("button", { name: runJson.cancel.trigger }).click();
    const confirm = page.getByRole("dialog", { name: runJson.cancel.title });
    await confirm.waitFor();
    expect(await confirm.getByRole("button").allInnerTexts()).toEqual([
      runJson.cancel.dismiss,
      runJson.cancel.confirm,
    ]);
    await confirm.getByRole("button", { name: runJson.cancel.dismiss }).click();
    await confirm.waitFor({ state: "hidden" });
    expect(await panel.getByText(sheet.cancelling).count()).toBe(0);
  });

  it("재개를 누르면 카드 높이는 재개하는 중 동안 그대로이고 Running 이 된 뒤 한 번만 바뀐다(GAN-137 H4)", async () => {
    pausedRun("ACME-76");
    ok(changeRunState(db, startRun(toTicketKey("ACME-77")), { to: "paused", source: "runner" }));
    await page.setViewportSize({ width: 1280, height: 900 });
    await openHome(page);
    const running = page.getByRole("region", { name: home.column.running });
    const more = running.getByRole("button", { name: /개 더 보기$/ });
    while ((await more.count()) > 0) await more.first().click();
    const target = card(page, "ACME-76");
    const resume = target.getByRole("button", { name: home.card.resume, exact: true });
    await resume.waitFor();
    const neighbourKey = await page.evaluate(() => {
      const cards = [...document.querySelectorAll<HTMLElement>("li[data-run]")];
      const mine = cards.find((li) => li.textContent.includes("ACME-76"));
      if (mine === undefined) return null;
      const box = mine.getBoundingClientRect();
      const below = cards
        .filter((li) => li !== mine)
        .map((li) => ({ li, box: li.getBoundingClientRect() }))
        .filter(({ box: other }) => Math.abs(other.x - box.x) < 1 && other.y > box.y)
        .sort((a, b) => a.box.y - b.box.y)[0];
      if (below === undefined) return null;
      below.li.setAttribute("data-test-below", "");
      mine.setAttribute("data-test-target", "");
      return below.li.textContent;
    });
    expect(neighbourKey).not.toBeNull();
    await page.evaluate(() => {
      const target = document.querySelector("[data-test-target]");
      const below = document.querySelector("[data-test-below]");
      const log: string[] = [];
      const record = () => {
        if (target === null || below === null) return;
        const box = target.getBoundingClientRect();
        const gap = below.getBoundingClientRect().y - box.y;
        const entry = `${Math.round(box.height)}:${Math.round(gap)}`;
        if (log.at(-1) !== entry) log.push(entry);
        document.body.setAttribute("data-test-card-log", log.join(" "));
        requestAnimationFrame(record);
      };
      record();
    });
    const cardLog = async () =>
      ((await page.locator("body").getAttribute("data-test-card-log")) ?? "")
        .split(" ")
        .filter((entry) => entry !== "")
        .map((entry) => {
          const [height = "", belowGap = ""] = entry.split(":");
          return { height: Number(height), belowGap: Number(belowGap) };
        });
    await resume.click();
    await expect
      .poll(() =>
        target.getByRole("button", { name: home.card.resuming }).getAttribute("aria-busy"),
      )
      .toBe("true");
    const runId = runIds.get("ACME-76");
    await expect
      .poll(() => listPendingRunControlRequests(db).some((request) => request.runId === runId))
      .toBe(true);
    await page.waitForTimeout(2_500);
    expect(await target.getByRole("button", { name: home.card.resuming }).count()).toBe(1);
    expect(await cardLog()).toHaveLength(1);
    const pending = listPendingRunControlRequests(db).find((request) => request.runId === runId);
    if (pending === undefined || runId === undefined) throw new Error("no pending resume");
    ok(changeRunState(db, runId, { to: "running" }));
    completeRunControlRequest(db, {
      runId,
      requestedAt: pending.requestedAt,
      completedAt: new Date(),
      error: null,
    });
    await expect
      .poll(() => target.getByRole("button").filter({ hasText: home.card.resume }).count(), {
        timeout: 15_000,
      })
      .toBe(0);
    await page.waitForTimeout(1_000);
    const log = await cardLog();
    expect(log).toHaveLength(2);
    const [first, second] = log;
    expect(second?.height).toBeLessThan(first?.height ?? 0);
    expect(second?.belowGap).toBeLessThan(first?.belowGap ?? 0);
  });
});

describe("런 패널 취소·멈추기 자리, 시간 한 번, 허용 문구, 재개 이동(브라우저, GAN-145)", () => {
  const sheet = home.sheet;

  function pausedRunOf(key: string): RunId {
    const id = startRun(toTicketKey(key));
    ok(changeRunState(db, id, { to: "paused", source: "operator" }));
    return id;
  }

  function actionRow(panel: Locator): Locator {
    return panel.locator("[data-run-actions]");
  }

  async function quietStatus(status: Locator): Promise<boolean> {
    return status.evaluate(
      (node) =>
        node !== document.activeElement &&
        !node.matches(":focus-visible") &&
        getComputedStyle(node).outlineStyle === "none",
    );
  }

  it("멈추기·런 취소를 누르면 누른 버튼이 그 자리에서 busy가 되고 상태 글은 아래 버튼을 밀지 않으며 링이 없다(R4)", async () => {
    startRun(toTicketKey("ACME-91"));
    await page.setViewportSize({ width: 1280, height: 900 });
    await openRun(page, "ACME-91");
    const panel = await settledPanel(page);
    const row = actionRow(panel);
    const status = row.getByRole("status");
    const pause = row.getByRole("button", { name: home.card.pause, exact: true });
    const cancel = row.getByRole("button", { name: runJson.cancel.trigger, exact: true });
    const pauseBefore = await boxOf(pause);
    const cancelBefore = await boxOf(cancel);
    const statusBefore = await boxOf(status);

    await pause.click();
    await status.getByText(home.card.pausing, { exact: true }).waitFor();
    const busyPause = row.locator('button[aria-busy="true"]');
    expect(await busyPause.count()).toBe(1);
    const pauseAfter = await boxOf(busyPause);
    expect(pauseAfter.x).toBeCloseTo(pauseBefore.x, 0);
    expect(pauseAfter.y).toBeCloseTo(pauseBefore.y, 0);
    expect((await boxOf(cancel)).y).toBeCloseTo(cancelBefore.y, 0);
    expect((await boxOf(status)).height).toBeCloseTo(statusBefore.height, 0);
    await page.waitForTimeout(300);
    expect(await quietStatus(status)).toBe(true);

    await cancel.click();
    const confirm = page.getByRole("dialog", { name: runJson.cancel.title });
    await confirm.getByRole("button", { name: runJson.cancel.confirm }).click();
    await confirm.waitFor({ state: "hidden" });
    await status.getByText(sheet.cancelling, { exact: true }).waitFor();
    const busyCancel = row.locator('[data-cancel-run] button[aria-busy="true"]');
    expect(await busyCancel.count()).toBe(1);
    const cancelAfter = await boxOf(busyCancel);
    expect(cancelAfter.x).toBeCloseTo(cancelBefore.x, 0);
    expect(cancelAfter.y).toBeCloseTo(cancelBefore.y, 0);
    expect(await quietStatus(status)).toBe(true);
  });

  it("Disconnected 런의 취소 확인과 취소 중 문구가 러너가 다시 연결되면 취소된다고 말하고 Runners에서 보기를 밀지 않는다(R4, R5)", async () => {
    ok(changeRunState(db, startRun(toTicketKey("ACME-92")), { to: "disconnected" }));
    await page.setViewportSize({ width: 1280, height: 900 });
    await openRun(page, "ACME-92");
    const panel = await settledPanel(page);
    const row = actionRow(panel);
    const runners = row.getByRole("link", { name: sheet.viewRunners, exact: true });
    const cancel = row.getByRole("button", { name: runJson.cancel.trigger, exact: true });
    const runnersBefore = await boxOf(runners);
    const cancelBefore = await boxOf(cancel);

    await cancel.click();
    const confirm = page.getByRole("dialog", { name: runJson.cancel.title });
    await confirm.getByText(runJson.cancel.bodyDisconnected).waitFor();
    expect(runJson.cancel.bodyDisconnected).toContain("러너가 다시 연결되면 취소돼요");
    await confirm.getByRole("button", { name: runJson.cancel.confirm }).click();
    await confirm.waitFor({ state: "hidden" });
    const status = row.getByRole("status");
    await status.getByText(sheet.cancellingDisconnected, { exact: true }).waitFor();
    expect(sheet.cancellingDisconnected).toContain("러너가 다시 연결되면 취소돼요");
    const runnersAfter = await boxOf(runners);
    expect(runnersAfter.y).toBeCloseTo(runnersBefore.y, 0);
    expect(runnersAfter.x).toBeCloseTo(runnersBefore.x, 0);
    const busyCancel = await boxOf(row.locator('[data-cancel-run] button[aria-busy="true"]'));
    expect(busyCancel.y).toBeCloseTo(cancelBefore.y, 0);
    expect(await quietStatus(status)).toBe(true);
  });

  it("Running·Paused 패널은 같은 경과 시간을 두 번 넘게 보이지 않고 지나온 일 끝 줄에는 시간이 없다(R6)", async () => {
    startRun(toTicketKey("ACME-93"), trackerProject, 25);
    ok(
      changeRunState(
        db,
        startRun(toTicketKey("ACME-94"), trackerProject, 25),
        { to: "paused", source: "operator" },
        new Date(Date.now() - 12 * 60_000),
      ),
    );
    for (const [key, tailTitle, since] of [
      ["ACME-93", sheet.timeline.working, sheet.since.running],
      ["ACME-94", sheet.timeline.pausedNow, sheet.since.paused],
    ] as const) {
      await openRun(page, key);
      const panel = await settledPanel(page);
      const tail = panel.locator("[data-run-timeline] [data-event]").last();
      expect((await tail.innerText()).trim()).toBe(tailTitle);
      const pattern = new RegExp(`^${since.replace("{elapsed}", "(.+)")}$`);
      const head = await panel.locator("span").filter({ hasText: pattern }).first().innerText();
      const elapsed = pattern.exec(head.trim())?.[1] ?? "";
      expect(elapsed).not.toBe("");
      const text = await panel.innerText();
      expect(text.split(elapsed).length - 1).toBeLessThanOrEqual(2);
      await page.keyboard.press("Escape");
    }
  });

  it("Permission 런 패널의 지나온 일 끝 줄과 질문 탭 이름이 허용을 기다려요다(R7)", async () => {
    const id = startRun(toTicketKey("ACME-95"));
    ok(changeRunState(db, id, { to: "waiting-for-input" }));
    recordPermissionWaits(db, id, [
      { id: toPermissionRequestId("perm-95"), detail: "Bash: ls", requestedAt: new Date() },
    ]);
    await openRun(page, "ACME-95");
    const panel = await settledPanel(page);
    await panel.getByRole("tab", { name: sheet.tabs.run, exact: true }).click();
    const tail = panel.locator("[data-run-timeline] [data-event]").last();
    expect((await tail.innerText()).trim()).toBe(sheet.timeline.waitingPermission);
    expect(sheet.timeline.waitingPermission).toBe(runsJson.word.permission);
    await panel
      .getByRole("tab", { name: `${sheet.tabs.question} · ${sheet.questionDot.permission}` })
      .waitFor();
    expect(await panel.getByText(sheet.questionDot.answer).count()).toBe(0);
  });

  it("Esc로 닫은 뒤 다른 카드를 마우스로 열면 누름이 포커스를 옮기지 않는 브라우저에서도 제목에 링이 없고, 키보드로 열면 링이 있다(R8)", async () => {
    startRun(toTicketKey("ACME-96"));
    startRun(toTicketKey("ACME-97"));
    await openHome(page);
    const more = page
      .getByRole("region", { name: home.column.running })
      .getByRole("button", { name: /개 더 보기$/ });
    while ((await more.count()) > 0) await more.first().click();
    const panel = page.getByRole("dialog");
    const title = panel.locator("[data-sheet-title]");
    const ring = () =>
      title.evaluate((el) => ({
        visible: el.matches(":focus-visible"),
        outline: getComputedStyle(el).outlineStyle,
      }));
    await cardButton(page, "ACME-96").click();
    expect(await focusedSoon(title)).toBe(true);
    expect(await ring()).toEqual({ visible: false, outline: "none" });
    await page.keyboard.press("Escape");
    await panel.waitFor({ state: "hidden" });
    expect(await focusedSoon(cardButton(page, "ACME-96"))).toBe(true);
    await page.evaluate(() => {
      document.addEventListener("mousedown", (event) => event.preventDefault(), {
        capture: true,
        once: true,
      });
    });
    await cardButton(page, "ACME-97").click();
    await panel.getByRole("heading", { name: /ACME-97/ }).waitFor();
    expect(await focusedSoon(title)).toBe(true);
    await page.waitForTimeout(200);
    expect(await ring()).toEqual({ visible: false, outline: "none" });
    await page.keyboard.press("Escape");
    await panel.waitFor({ state: "hidden" });
    expect(await focusedSoon(cardButton(page, "ACME-97"))).toBe(true);
    await page.keyboard.press("Enter");
    expect(await focusedSoon(title)).toBe(true);
    expect(await ring()).toEqual({ visible: true, outline: "solid" });
  });

  async function resumeAndRecordNeighbour(target: Page, key: string, below: string) {
    pausedRunOf(key);
    pausedRunOf(below);
    await target.setViewportSize({ width: 1280, height: 900 });
    await openHome(target);
    const running = target.getByRole("region", { name: home.column.running });
    const more = running.getByRole("button", { name: /개 더 보기$/ });
    while ((await more.count()) > 0) await more.first().click();
    await card(target, below).scrollIntoViewIfNeeded();
    const found = await target.evaluate(
      ({ key, below }) => {
        const cards = [...document.querySelectorAll<HTMLElement>("li[data-run]")];
        const mine = cards.find((li) => li.textContent.includes(key));
        const next = cards.find((li) => li.textContent.includes(below));
        if (mine === undefined || next === undefined) return false;
        const inner = next.firstElementChild;
        if (!(inner instanceof HTMLElement)) return false;
        if (next.getBoundingClientRect().y <= mine.getBoundingClientRect().y) return false;
        const log: number[] = [];
        const slides: number[] = [];
        const animate = inner.animate.bind(inner);
        inner.animate = (keyframes, options) => {
          const transform =
            keyframes !== null && !Array.isArray(keyframes) ? keyframes["transform"] : undefined;
          const from = Array.isArray(transform) ? String(transform[0]) : "";
          const duration = typeof options === "object" ? options.duration : options;
          const dy = /translate\([^,]+,\s*(-?[\d.]+)px\)/.exec(from)?.[1];
          if (dy !== undefined && typeof duration === "number") {
            slides.push(Math.round(Number(dy)), duration);
            document.body.setAttribute("data-test-slides", JSON.stringify(slides));
          }
          return animate(keyframes, options);
        };
        const record = () => {
          const offset = Math.round(
            inner.getBoundingClientRect().y - mine.getBoundingClientRect().y,
          );
          if (log.at(-1) !== offset) log.push(offset);
          document.body.setAttribute("data-test-neighbour", JSON.stringify(log));
          requestAnimationFrame(record);
        };
        record();
        return true;
      },
      { key, below },
    );
    expect(found).toBe(true);
    await cardButton(target, key).click();
    const panel = await settledPanel(target);
    await panel.getByRole("button", { name: home.card.resume, exact: true }).click();
    const runId = runIds.get(key);
    await expect
      .poll(() => listPendingRunControlRequests(db).some((request) => request.runId === runId))
      .toBe(true);
    await target.waitForTimeout(1_000);
    const pending = listPendingRunControlRequests(db).find((request) => request.runId === runId);
    if (pending === undefined || runId === undefined) throw new Error("no pending resume");
    ok(changeRunState(db, runId, { to: "running" }));
    completeRunControlRequest(db, {
      runId,
      requestedAt: pending.requestedAt,
      completedAt: new Date(),
      error: null,
    });
    await expect
      .poll(
        async () => {
          const log = await target.locator("body").getAttribute("data-test-neighbour");
          return numbersOf(log).length;
        },
        { timeout: 15_000 },
      )
      .toBeGreaterThan(1);
    await target.waitForTimeout(1_000);
    const neighbour = numbersOf(await target.locator("body").getAttribute("data-test-neighbour"));
    const slides = numbersOf(await target.locator("body").getAttribute("data-test-slides"));
    return { neighbour, slides };
  }

  it("Paused 런을 재개해 카드 높이가 바뀌면 아래 이웃 카드가 120~300ms 동안 한 번 미끄러진다(R9)", async () => {
    const { neighbour, slides } = await resumeAndRecordNeighbour(page, "ACME-98", "ACME-99");
    const first = neighbour[0] ?? 0;
    const last = neighbour.at(-1) ?? 0;
    expect(last).toBeLessThan(first);
    expect(slides).toHaveLength(2);
    const [dy = 0, duration = 0] = slides;
    expect(Math.abs(dy - (first - last))).toBeLessThanOrEqual(1);
    expect(duration).toBeGreaterThanOrEqual(120);
    expect(duration).toBeLessThanOrEqual(300);
  });

  it("Reduce Motion에서는 재개 뒤 아래 이웃 카드가 미끄러지지 않고 바로 바뀐다(R9)", async () => {
    const reduced = await browser.newContext({
      baseURL: baseUrl,
      locale: "ko-KR",
      reducedMotion: "reduce",
    });
    const target = await reduced.newPage();
    target.setDefaultTimeout(30_000);
    try {
      const { neighbour, slides } = await resumeAndRecordNeighbour(target, "ACME-88", "ACME-89");
      expect(neighbour).toHaveLength(2);
      expect(neighbour[1] ?? 0).toBeLessThan(neighbour[0] ?? 0);
      expect(slides).toEqual([]);
    } finally {
      await reduced.close();
    }
  });
});

function numbersOf(json: string | null): number[] {
  const value: unknown = JSON.parse(json ?? "[]");
  return Array.isArray(value)
    ? value.filter((item): item is number => typeof item === "number")
    : [];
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

  const projects = [{ id: runnerProject, displayName: "acme/web", setupState: "ready" as const }];
  saveRunner(db, { id: runnerId, kind: runnerKind, name: "runner-a", config: {}, capacity: 8 });
  recordRunnerCheck(db, {
    runnerId,
    online: true,
    checkedAt: new Date(),
    error: null,
    projects,
    assignmentBlocked: false,
  });

  saveRunner(db, {
    id: toRunnerId("runner-b"),
    kind: runnerKind,
    name: "runner-b",
    config: {},
    capacity: 1,
  });
  recordRunnerCheck(db, {
    runnerId: toRunnerId("runner-b"),
    online: false,
    checkedAt: new Date(),
    error: null,
    projects: null,
    assignmentBlocked: false,
  });

  const question = (key: string, id: string, body: string, options: string[]) => {
    const run = startRun(toTicketKey(key));
    ok(changeRunState(db, run, { to: "waiting-for-input" }));
    recordRunQuestions(db, run, [{ id: toQuestionId(id), body, options, askedAt: new Date() }]);
  };
  question("ACME-1", "q-1", "Which database should the cache use?", ["SQLite", "In memory"]);
  question("ACME-3", "q-3", "Rename the module?", [longChoice, "Keep the name"]);
  question("ACME-4", "q-4", "Add a retry?", ["Yes", "No"]);
  question("ACME-6", "q-6", "When should it ship?", []);

  const denyRun = startRun(toTicketKey("ACME-5"));
  ok(changeRunState(db, denyRun, { to: "waiting-for-input" }));
  recordPermissionWaits(db, denyRun, [
    { id: toPermissionRequestId("p-5"), detail: "rm -rf build", requestedAt: new Date() },
  ]);

  for (const key of ["ACME-30", "ACME-31", "ACME-32", "ACME-33", "ACME-34"]) {
    ok(
      changeRunState(db, startRun(toTicketKey(key)), {
        to: "ended",
        agentResult: "timed-out",
        prState: "none",
      }),
    );
  }

  for (const key of settledKeys) {
    ok(
      changeRunState(db, startRun(toTicketKey(key)), {
        to: "ended",
        agentResult: "reported-success",
        prState: "merged",
      }),
    );
  }

  const withCommits = startRun(toTicketKey("ACME-40"));
  updateRunRecords(db, withCommits, {
    pullRequest: {
      id: toPullRequestId("PR_40"),
      displayId: "#40",
      url: "https://code.example.com/acme/web/pull/40",
      ci: "success",
      checkedAt: new Date(),
      headCommit: "c3",
      signals: {
        open: true,
        headCommit: "c3",
        ciFailed: false,
        checkTotal: 2,
        failedCount: 0,
        failedChecks: [],
        checksTruncated: false,
        conflict: false,
        behindBy: 0,
        title: "Retry failed payments",
        baseBranch: "develop",
        commits: [
          prCommit("c3c3c3c3c3", "Fix lint", 5),
          prCommit("c2c2c2c2c2", longCommitHeadline, 30),
          prCommit("c1c1c1c1c1", "Add retry", 90),
        ],
      },
    },
  });

  const permissionRun = startRun(toTicketKey("ACME-2"));
  ok(changeRunState(db, permissionRun, { to: "waiting-for-input" }));
  recordPermissionWaits(db, permissionRun, [
    { id: toPermissionRequestId("p-1"), detail: "git push --force", requestedAt: new Date() },
  ]);

  saveWorkspace(db, { id: opsWorkspace, name: "Ops" }, new Date(Date.now() + 60_000));
  saveWorkspaceTrackerProject(db, {
    workspaceId: opsWorkspace,
    connection,
    projectId: opsProject,
    name: "Ops",
    inProgressStateId: toTrackerStateId("in-progress"),
  });
  saveMapping(db, { connection, trackerProject: opsProject, runnerProject, agent });
  ok(
    changeRunState(db, startRun(toTicketKey(opsKey), opsProject), {
      to: "ended",
      agentResult: "reported-success",
      prState: "merged",
    }),
  );
}

const longCommitHeadline =
  "Rename the client option to keep it consistent with the rest of the checkout module, the settings screen and the mobile app";

function prCommit(oid: string, headline: string, minutesAgo: number) {
  return {
    oid,
    url: `https://code.example.com/acme/web/commit/${oid}`,
    headline,
    author: "kim",
    committedAt: new Date(Date.now() - minutesAgo * 60_000).toISOString(),
  };
}

function startRun(key: TicketKey, project = trackerProject, startedMinutesAgo = 0): RunId {
  const startedAt = new Date(Date.now() - startedMinutesAgo * 60_000);
  const assigned = assignRun(db, {
    ticket: { connection, key },
    trackerProject: project,
    runnerProject,
    agent,
    runnerId,
    now: new Date(startedAt.getTime() - 3 * 60_000),
  });
  if (!assigned.ok) throw new Error(`assign ${key} failed: ${assigned.reason}`);
  const worktree = `wt-${key}`;
  ok(
    changeRunState(
      db,
      assigned.run.id,
      {
        to: "running",
        started: {
          worktree: toWorktreeRef(worktree),
          branch: `acme/${worktree}`,
          agentRef: toAgentRef(`agent-${worktree}`),
        },
      },
      startedAt,
    ),
  );
  runIds.set(key, assigned.run.id);
  return assigned.run.id;
}

function ok(result: { ok: true } | { ok: false; error: unknown }): void {
  if (!result.ok) throw new Error(`state change failed: ${JSON.stringify(result.error)}`);
}

function card(target: Page, key: string): Locator {
  return target.locator("li[data-run]").filter({ has: target.getByText(key, { exact: true }) });
}

function cardButton(target: Page, key: string): Locator {
  return card(target, key).locator('button[aria-haspopup="dialog"]');
}

function questionsOf(key: string) {
  const run = runIds.get(key);
  if (run === undefined) throw new Error(`no run for ${key}`);
  return listRunQuestions(db, run);
}

function unansweredQuestions(key: string): string[] {
  return questionsOf(key)
    .filter((q) => q.answer === null)
    .map((q) => q.id);
}

function answerOf(key: string): string | undefined {
  return questionsOf(key).find((q) => q.answer !== null)?.answer?.text;
}

async function openRun(target: Page, key: string): Promise<void> {
  await target.goto(`/?ws=${workspaceId}&run=${runIds.get(key)}`);
  await hydrated(target);
  await target
    .getByRole("dialog")
    .getByRole("heading", { name: new RegExp(key) })
    .waitFor();
}

async function boxOf(locator: Locator) {
  const box = await locator.boundingBox();
  if (box === null) throw new Error("no box");
  return box;
}

async function settledPanel(target: Page): Promise<Locator> {
  const panel = target.getByRole("dialog");
  await panel.evaluate(async (dialog) => {
    while (dialog.hasAttribute("data-starting-style")) {
      await new Promise(requestAnimationFrame);
    }
    await Promise.all(dialog.getAnimations().map((animation) => animation.finished));
  });
  return panel;
}

async function openHome(target: Page): Promise<void> {
  await target.goto(`/?ws=${workspaceId}`);
  await hydrated(target);
}

async function focusedSoon(locator: Locator): Promise<boolean> {
  return locator.evaluate(
    (el) =>
      new Promise<boolean>((resolve) => {
        const started = Date.now();
        const check = () => {
          if (document.activeElement === el) resolve(true);
          else if (Date.now() - started > 5_000) resolve(false);
          else requestAnimationFrame(check);
        };
        check();
      }),
  );
}

async function hydrated(target: Page): Promise<void> {
  await target.waitForFunction(() => "__TSR_ROUTER__" in globalThis);
  await target.waitForLoadState("networkidle");
}
