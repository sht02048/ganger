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
  toQuestionId,
  toRunnerId,
  toRunnerKind,
  toRunnerProjectId,
  toTicketKey,
  toTrackerStateId,
  toWorktreeRef,
} from "@ganger/core";
import type { RunId } from "@ganger/core";
import {
  SecretBox,
  assignRun,
  changeRunState,
  completeAgentMessage,
  listRunAgentMessages,
  listRuns,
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
  updateRunRecords,
} from "@ganger/db";
import type { Database } from "@ganger/db";
import { chromium } from "playwright-core";
import type { Browser, Locator, Page } from "playwright-core";
import type { Plugin, ViteDevServer } from "vite";
import { afterAll, beforeAll, beforeEach, describe, expect, it, onTestFailed } from "vitest";
import domain from "../../apps/web/messages/ko/domain.json" with { type: "json" };
import question from "../../apps/web/messages/ko/question.json" with { type: "json" };
import run from "../../apps/web/messages/ko/run.json" with { type: "json" };
import tickets from "../../apps/web/messages/ko/tickets.json" with { type: "json" };
import {
  EXTRA_TRACKER_TICKETS,
  connection,
  extraTrackerTicketsEnv,
  fakeKind,
  trackerProject,
  workspaceId,
} from "./browser/fixtures.js";
import { waitForScreenQuerySettled } from "./query-settled.js";
import { startWebServer } from "./web-server.js";

const webRoot = fileURLToPath(new URL("../../apps/web", import.meta.url));
const adaptersModule = join(webRoot, "src/server/adapters.ts");
const fakeAdaptersModule = fileURLToPath(new URL("./browser/fake-adapters.ts", import.meta.url));
const resultsDir = fileURLToPath(new URL("../test-results", import.meta.url));

const runnerProject = toRunnerProjectId("fake:acme/web");
const runnerId = toRunnerId("runner-a");
const agent = toAgentId("claude");
const encryptionKey = new Uint8Array(32).fill(7);

const LOG_LINES = 200;

let dir: string;
let db: Database;
let web: ViteDevServer;
let baseUrl: string;
let browser: Browser;
let page: Page;
let questionRun: RunId;
let inlineQuestionRun: RunId;
let permissionRun: RunId;
let cancelRun: RunId;
let endedRun: RunId;
let keptRun: RunId;
let messageRun: RunId;
let narrowMessageRun: RunId;
let narrowQuestionRun: RunId;
let draftRun: RunId;
let failedSendRun: RunId;
let typingRun: RunId;
let resentRun: RunId;
let pausedRun: RunId;
let failedRun: RunId;
let denyNameRun: RunId;
let alignPermissionRun: RunId;
let alignQuestionRun: RunId;
let disconnectedCancelRun: RunId;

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
  dir = mkdtempSync(join(tmpdir(), "ganger-run-detail-"));
  const dbPath = join(dir, "ganger.db");
  db = openDatabase(dbPath);
  migrate(db);
  seed(db);

  process.env["DATABASE_PATH"] = dbPath;
  process.env["ENCRYPTION_KEY"] = Buffer.from(encryptionKey).toString("base64");
  process.env[EXTRA_TRACKER_TICKETS] = extraTrackerTicketsEnv([{ key: "ACME-48" }]);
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
  delete process.env[EXTRA_TRACKER_TICKETS];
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

describe("Run 상세 보내기 뒤 포커스와 안내(브라우저, 0051)", () => {
  it("처리할 일 띠의 답하기를 누르면 포커스가 답하기 칸으로 간다(0174)", async () => {
    await open(questionRun);
    await page
      .getByRole("button", { name: domain.runNextStep.action.question, exact: true })
      .press("Enter");

    await expect
      .poll(() => page.evaluate(() => document.activeElement?.tagName))
      .toMatch(/^(TEXTAREA|INPUT)$/);
  });

  it("질문에 키보드로 답하면 포커스가 body 가 아니고 결과 문장이 role=status 안에 있다", async () => {
    await open(questionRun);
    const card = page.getByRole("region", { name: run.question.title });
    const input = card.getByLabel(question.answerLabel);
    await input.fill("Use SQLite.");
    await input.press("ControlOrMeta+Enter");

    await card.locator("[data-question-sent]").getByText(question.sent.sending).waitFor();
    await expect.poll(focusedStatusText).toBe(`${question.sent.sending}“Use SQLite.”`);
  });

  it("선택지 없이 온 질문은 글 안의 (A) (B)를 골라 보내기를 눌러야 글자와 내용으로 답한다(0116)", async () => {
    await open(inlineQuestionRun);
    const card = page.getByRole("region", { name: run.question.title });
    await card.getByText("I suggest B.").waitFor();
    await card
      .getByRole("radio", { name: "B Start now on the current main and rebase later." })
      .check();
    expect(answerOf(inlineQuestionRun)).toBeUndefined();
    await card.getByRole("button", { name: question.send }).click();

    await card.locator("[data-question-sent]").getByText(question.sent.sending).waitFor();
    expect(answerOf(inlineQuestionRun)).toBe("(B) Start now on the current main and rebase later.");
  });

  it("권한 요청을 키보드로 거절하면 포커스가 body 가 아니고 결과 문장이 role=status 안에 있다", async () => {
    await open(permissionRun);
    const card = page.getByRole("region", { name: run.permission.title });
    await card.getByLabel(run.permission.reasonLabel).press("Enter");

    await card.getByRole("status").getByText(run.permission.denied).waitFor();
    await expect.poll(focusedStatusText).toBe(run.permission.denied);
  });

  it("런 취소를 키보드로 확인하면 취소 중을 상태 줄에 알리고 포커스는 링 없이 페이지 제목에 가서 Canceled 뒤에도 남는다(GAN-145 R1)", async () => {
    await open(cancelRun);
    await page.getByRole("button", { name: run.cancel.trigger }).press("Enter");
    const dialog = page.getByRole("dialog", { name: run.cancel.title });
    await dialog.getByRole("button", { name: run.cancel.confirm }).press("Enter");

    await page.getByRole("status").getByText(run.cancelPending, { exact: true }).waitFor();
    const title = page.getByRole("heading", { level: 1 });
    await expect.poll(() => title.evaluate((node) => node === document.activeElement)).toBe(true);
    expect(await focusedTitleLook()).toEqual({ visible: false, outline: "none", empty: false });

    ok(changeRunState(db, cancelRun, { to: "ended", agentResult: "canceled", prState: "none" }));
    await page.getByRole("status").getByText(run.cancelPending).waitFor({ state: "detached" });
    await page.waitForTimeout(500);
    expect(await title.evaluate((node) => node === document.activeElement)).toBe(true);
    expect(await focusedTitleLook()).toEqual({ visible: false, outline: "none", empty: false });
  });

  it("워크트리 지우기를 키보드로 확인하면 버튼 대신 지우는 중이 상태 줄의 role=status 에 보이고 포커스가 그리로 간다 (0145 R7-3)", async () => {
    await open(keptRun);
    await page.getByText(run.keptWorktree["no-pr"], { exact: true }).waitFor();
    await page.getByRole("button", { name: run.removeWorktree.trigger }).press("Enter");
    const dialog = page.getByRole("dialog", { name: run.removeWorktree.title });
    await dialog.getByText(run.removeWorktree.body).waitFor();
    await dialog.getByRole("button", { name: run.removeWorktree.confirm }).press("Enter");

    await page.getByRole("status").getByText(run.removeWorktree.pending, { exact: true }).waitFor();
    await expect.poll(focusedStatusText).toBe(run.removeWorktree.pending);
    expect(await page.getByRole("button", { name: run.removeWorktree.trigger }).count()).toBe(0);
  });

  it("에이전트에게 보내면 입력칸이 비고 포커스가 입력칸으로 돌아오며 결과와 타임라인이 보인다(0147)", async () => {
    await open(messageRun);
    const card = page.getByRole("region", { name: run.agentMessage.title });
    const input = card.getByLabel(run.agentMessage.label);
    await input.fill("끝내기 전에 push 해 주세요");
    await card.getByRole("button", { name: run.agentMessage.send }).press("Enter");

    await card.getByRole("status").getByText(run.agentMessage.delivery.sending).waitFor();
    await expect.poll(() => input.inputValue()).toBe("");
    await expect
      .poll(() => input.evaluate((element) => element === document.activeElement))
      .toBe(true);
    await page
      .locator('[data-lane-card="operator"]')
      .filter({ hasText: run.lane.message })
      .filter({ hasText: "끝내기 전에 push 해 주세요" })
      .waitFor();
    expect(listRunAgentMessages(db, messageRun).map((message) => message.body)).toEqual([
      "끝내기 전에 push 해 주세요",
    ]);
  });

  it("런이 잠깐 Disconnected가 돼도 쓰던 말이 남는다(0147)", async () => {
    await open(draftRun);
    const card = page.getByRole("region", { name: run.agentMessage.title });
    await card.getByLabel(run.agentMessage.label).fill("쓰던 말");

    ok(changeRunState(db, draftRun, { to: "disconnected" }));
    await card.getByLabel(run.agentMessage.label).waitFor({ state: "detached" });
    await card.getByText("쓰던 말").waitFor();
    ok(changeRunState(db, draftRun, { to: "running" }));
    await card.getByLabel(run.agentMessage.label).waitFor();
    expect(await card.getByLabel(run.agentMessage.label).inputValue()).toBe("쓰던 말");
  });

  it("요청이 실패한 뒤 런이 끝나도 이유와 쓰던 말을 남긴다(0147)", async () => {
    await open(failedSendRun);
    const card = page.getByRole("region", { name: run.agentMessage.title });
    await card.getByLabel(run.agentMessage.label).fill("실패한 말");
    await page.route("**/_serverFn/**", (route) =>
      route.request().method() === "POST" ? route.abort() : route.continue(),
    );
    await card.getByRole("button", { name: run.agentMessage.send }).press("Enter");
    await card.getByRole("status").getByText(run.actionFailed).waitFor();
    await page.unroute("**/_serverFn/**");

    ok(
      changeRunState(db, failedSendRun, {
        to: "ended",
        agentResult: "reported-success",
        prState: "none",
      }),
    );
    await card.getByLabel(run.agentMessage.label).waitFor({ state: "detached" });
    await card.getByRole("status").getByText(run.actionFailed).waitFor();
    await card.getByText("실패한 말").waitFor();
    expect(listRunAgentMessages(db, failedSendRun)).toEqual([]);
  });

  it("보내는 동안 이어 쓴 글은 응답이 와도 지우지 않는다(0147)", async () => {
    await open(typingRun);
    const card = page.getByRole("region", { name: run.agentMessage.title });
    const input = card.getByLabel(run.agentMessage.label);
    await input.fill("먼저 보낸 말");
    let release = (): void => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route("**/_serverFn/**", async (route) => {
      if (route.request().method() === "POST") await held;
      await route.continue();
    });
    await card.getByRole("button", { name: run.agentMessage.send }).press("Enter");
    await input.fill("이어 쓴 말");
    release();

    await expect
      .poll(() => listRunAgentMessages(db, typingRun).map((message) => message.body))
      .toEqual(["먼저 보낸 말"]);
    await card.getByRole("button", { name: run.agentMessage.send }).waitFor();
    await expect
      .poll(() =>
        card.getByRole("button", { name: run.agentMessage.send }).getAttribute("aria-busy"),
      )
      .toBe("false");
    await page.unroute("**/_serverFn/**");
    expect(await input.inputValue()).toBe("이어 쓴 말");
  });

  it("응답이 끊긴 말이 실패로 끝났으면 실패를 보이고 다음 보내기를 새 말로 저장한다(0147)", async () => {
    await open(resentRun);
    const card = page.getByRole("region", { name: run.agentMessage.title });
    const input = card.getByLabel(run.agentMessage.label);
    await input.fill("다시 보낼 말");
    await page.route("**/_serverFn/**", async (route) => {
      if (route.request().method() !== "POST") return route.continue();
      await route.fetch();
      return route.abort();
    });
    await card.getByRole("button", { name: run.agentMessage.send }).press("Enter");
    await card.getByRole("status").getByText(run.actionFailed).waitFor();
    await page.unroute("**/_serverFn/**");
    const [stored] = listRunAgentMessages(db, resentRun);
    if (stored === undefined) throw new Error("not stored");
    completeAgentMessage(db, {
      id: stored.id,
      runId: resentRun,
      completedAt: new Date(),
      error: "runner-error",
    });

    await card.getByRole("button", { name: run.agentMessage.send }).press("Enter");
    await card.getByRole("status").getByText(run.agentMessage.failure["runner-error"]).waitFor();
    expect(await input.inputValue()).toBe("다시 보낼 말");
    expect(listRunAgentMessages(db, resentRun)).toHaveLength(1);

    await card.getByRole("button", { name: run.agentMessage.send }).press("Enter");
    await expect.poll(() => listRunAgentMessages(db, resentRun).length).toBe(2);
    await expect.poll(() => input.inputValue()).toBe("");
  });

  it("400px 에서 질문을 기다리는 런의 주고받은 말과 답하기 칸이 가로로 넘치지 않는다(GAN-46)", async () => {
    await page.setViewportSize({ width: 400, height: 844 });
    await open(narrowQuestionRun);
    await page.getByRole("region", { name: run.question.title }).waitFor();
    const agentCard = page.locator('[data-lane-card="agent"]').last();
    await agentCard.waitFor();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
    const cardLeft = (await agentCard.boundingBox())?.x;
    const slotLeft = (await page.locator('[data-lane-slot="operator"] > div').boundingBox())?.x;
    expect(cardLeft).toBeDefined();
    expect(slotLeft).toBe(cardLeft);
  });

  it("400px 에서도 에이전트에게 보내기가 가로로 넘치지 않는다(0147)", async () => {
    await page.setViewportSize({ width: 400, height: 844 });
    await open(narrowMessageRun);
    await page.getByRole("region", { name: run.agentMessage.title }).waitFor();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });

  it("로그를 열면 마지막 줄이 보이고 키보드로 스크롤할 수 있다", async () => {
    await open(endedRun);
    await page.getByRole("tab", { name: run.tabs.log }).click();
    const log = page.getByRole("region", { name: run.log.linesLabel });
    await log.waitFor();
    const atBottom = await log.evaluate(
      (e: { scrollHeight: number; clientHeight: number; scrollTop: number }) =>
        e.scrollHeight > e.clientHeight && e.scrollTop + e.clientHeight >= e.scrollHeight - 1,
    );
    expect(atBottom).toBe(true);
    expect(await log.getAttribute("tabindex")).toBe("0");
  });
});

describe("Run 상세 버튼 자리와 머리 정렬(브라우저, GAN-123)", () => {
  it("런 취소는 주 버튼 재개하기와 같은 세로줄에 붙어 있지 않다(C5)", async () => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await open(pausedRun);
    const cancel = await page
      .getByRole("button", { name: run.cancel.trigger, exact: true })
      .boundingBox();
    const resume = await page
      .getByRole("button", { name: run.control.resume, exact: true })
      .boundingBox();
    if (cancel === null || resume === null) throw new Error("no cancel or resume button");
    const verticalGap = resume.y - (cancel.y + cancel.height);
    expect(verticalGap).toBeGreaterThanOrEqual(64);
  });

  it.each([1280, 1920])("본문 오른쪽 끝과 머리 오른쪽 끝이 같다(C6, 폭 %i)", async (width) => {
    await page.setViewportSize({ width, height: 900 });
    await open(pausedRun);
    const headEnd = await page
      .locator("header a[aria-label]")
      .last()
      .evaluate((link) => link.getBoundingClientRect().right);
    const bodyEnd = await page
      .getByRole("tablist")
      .evaluate((tabs) => tabs.getBoundingClientRect().right);
    expect(Math.abs(headEnd - bodyEnd)).toBeLessThanOrEqual(1);
  });
});

describe("Run 상세 띠와 보내기 카드 자리(브라우저, GAN-138)", () => {
  async function headEnd(): Promise<number> {
    return (await box(page.locator("header a[aria-label]").last())).right;
  }

  it.each([1280, 1920])(
    "보내기는 카드 바닥줄 오른쪽에 있고 카드 오른쪽 끝이 Paused 띠·머리와 같다(J6, 폭 %i)",
    async (width) => {
      await page.setViewportSize({ width, height: 900 });
      await open(pausedRun);
      const card = page.getByRole("region", { name: run.agentMessage.title, exact: true });
      const band = page.getByRole("region", { name: domain.runNextStep.body.paused, exact: true });
      const cardBox = await box(card);
      expect(Math.abs(cardBox.right - (await box(band)).right)).toBeLessThanOrEqual(1);
      expect(Math.abs(cardBox.right - (await headEnd()))).toBeLessThanOrEqual(1);

      const send = await box(
        card.getByRole("button", { name: run.agentMessage.send, exact: true }),
      );
      const field = await box(card.getByRole("textbox", { name: run.agentMessage.label }));
      expect(Math.abs(send.right - field.right)).toBeLessThanOrEqual(1);
      const lowest = await card.evaluate((node) =>
        Math.max(
          ...[...node.querySelectorAll("form *")].map(
            (child) => child.getBoundingClientRect().bottom,
          ),
        ),
      );
      expect(Math.abs(send.bottom - lowest)).toBeLessThanOrEqual(1);
    },
  );

  it("Failed 띠 오른쪽 재개하기 자리에 처음부터 다시 맡기기 주 버튼이 있고, 그 자리에서 연 할당 대화상자의 할당하기 한 번으로 새 런이 생긴다(J2, GAN-144 Q2·Q3·Q4)", async () => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await open(pausedRun);
    const pausedBand = page.getByRole("region", {
      name: domain.runNextStep.body.paused,
      exact: true,
    });
    const resume = await box(page.getByRole("button", { name: run.control.resume, exact: true }));
    const resumeInset = (await contentRight(pausedBand)) - resume.right;

    await open(failedRun);
    const title = run.failedBand.title.replace("{cause}", domain.agentResult["reported-failure"]);
    const band = page.getByRole("region", { name: title, exact: true });
    const retry = band.getByRole("button", { name: run.failedRun.retry, exact: true });
    await expect.poll(() => retry.getAttribute("aria-busy")).not.toBe("true");
    expect(await retry.getAttribute("data-variant")).toBe("primary");
    expect(await page.locator('main [data-variant="primary"]').count()).toBe(1);
    expect(await band.getByRole("link").count()).toBe(0);
    const retryBox = await box(retry);
    const heading = await box(band.getByRole("heading", { name: title }));
    expect(Math.abs((await contentRight(band)) - retryBox.right - resumeInset)).toBeLessThanOrEqual(
      1,
    );
    expect(retryBox.bottom).toBeGreaterThan(heading.top);
    expect(retryBox.top).toBeLessThan(heading.bottom + 48);

    const path = new URL(page.url()).pathname;
    await retry.click();
    const dialog = page.getByRole("dialog", {
      name: tickets.assign.title.replace("{key}", "ACME-48"),
    });
    await dialog.waitFor();
    expect(new URL(page.url()).pathname).toBe(path);
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "detached" });
    await expect.poll(() => retry.evaluate((node) => node === document.activeElement)).toBe(true);

    const before = runsOfTicket("ACME-48");
    await retry.click();
    await dialog.getByRole("button", { name: tickets.assign.submit, exact: true }).click();
    await dialog.waitFor({ state: "detached" });
    await expect.poll(() => runsOfTicket("ACME-48")).toBe(before + 1);
    expect(new URL(page.url()).pathname).toBe(path);
    await expect
      .poll(() =>
        page.evaluate(() => {
          const active = document.activeElement;
          return active !== null && active !== document.body && active.isConnected;
        }),
      )
      .toBe(true);
    expect(await page.evaluate(() => document.activeElement?.matches(":focus-visible"))).toBe(
      false,
    );
  });

  it("Permission 거절 버튼은 이유가 비면 이유 없이 거절하기, 채우면 거절하기다(J4)", async () => {
    await open(denyNameRun);
    const withoutReason = page.getByRole("button", {
      name: run.permission.denyWithoutReason,
      exact: true,
    });
    await withoutReason.waitFor();
    await page.getByRole("textbox", { name: run.permission.reasonLabel }).fill("ls 대신 cat");
    await page.getByRole("button", { name: run.permission.deny, exact: true }).waitFor();
    expect(await withoutReason.count()).toBe(0);
    const body = (await page.locator("main").textContent()) ?? "";
    expect(body).not.toContain("러너 화면");
    expect(body).toContain("터미널");
  });
});

describe("Run 상세 답 카드 끝·거절 자리·끊긴 런 취소(브라우저, GAN-145)", () => {
  it.each([1280, 1920])(
    "Permission·Question 카드 오른쪽 끝이 아래 에이전트에게 보내기 카드와 같다(R2, 폭 %i)",
    async (width) => {
      await page.setViewportSize({ width, height: 900 });
      for (const [runId, title] of [
        [alignPermissionRun, run.permission.title],
        [alignQuestionRun, run.question.title],
      ] as const) {
        await open(runId);
        const waiting = await box(page.getByRole("region", { name: title, exact: true }));
        const message = await box(
          page.getByRole("region", { name: run.agentMessage.title, exact: true }),
        );
        expect(Math.abs(waiting.right - message.right)).toBeLessThanOrEqual(1);
        expect(Math.abs(waiting.left - message.left)).toBeLessThanOrEqual(1);
      }
    },
  );

  it("Permission 거절 버튼은 카드 바닥줄 오른쪽 끝에 있다(R3)", async () => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await open(alignPermissionRun);
    const card = page.getByRole("region", { name: run.permission.title, exact: true });
    const deny = await box(
      card.getByRole("button", { name: run.permission.denyWithoutReason, exact: true }),
    );
    const field = await box(card.getByRole("textbox", { name: run.permission.reasonLabel }));
    expect(Math.abs(deny.right - field.right)).toBeLessThanOrEqual(1);
    expect(deny.left).toBeGreaterThan(field.left + 1);
    expect(deny.top).toBeGreaterThan(field.bottom);
    const lowest = await card.evaluate((node) =>
      Math.max(
        ...[...node.querySelectorAll("form *")].map(
          (child) => child.getBoundingClientRect().bottom,
        ),
      ),
    );
    expect(Math.abs(deny.bottom - lowest)).toBeLessThanOrEqual(1);
    expect(await card.getByRole("button").count()).toBe(1);
  });

  it("Disconnected 런의 취소 확인과 취소 중 문구가 러너가 다시 연결되면 취소된다고 말한다(R5)", async () => {
    await open(disconnectedCancelRun);
    await page.getByRole("button", { name: run.cancel.trigger }).click();
    const dialog = page.getByRole("dialog", { name: run.cancel.title });
    await dialog.getByText(run.cancel.bodyDisconnected).waitFor();
    expect(run.cancel.bodyDisconnected).toContain("러너가 다시 연결되면 취소돼요");
    await dialog.getByRole("button", { name: run.cancel.confirm }).click();
    await page
      .getByRole("status")
      .getByText(run.cancelPendingDisconnected, { exact: true })
      .waitFor();
    expect(run.cancelPendingDisconnected).toContain("러너가 다시 연결되면 취소돼요");
  });
});

async function focusedTitleLook(): Promise<{ visible: boolean; outline: string; empty: boolean }> {
  return page.evaluate(() => {
    const active = document.activeElement;
    if (active === null || active === document.body) {
      return { visible: false, outline: "body", empty: true };
    }
    const rect = active.getBoundingClientRect();
    return {
      visible: active.matches(":focus-visible"),
      outline: getComputedStyle(active).outlineStyle,
      empty: rect.width === 0 || rect.height === 0,
    };
  });
}

async function contentRight(locator: Locator): Promise<number> {
  return locator.evaluate(
    (node) =>
      node.getBoundingClientRect().right - Number.parseFloat(getComputedStyle(node).paddingRight),
  );
}

async function box(
  locator: Locator,
): Promise<{ top: number; right: number; bottom: number; left: number }> {
  return locator.evaluate((node) => {
    const rect = node.getBoundingClientRect();
    return { top: rect.top, right: rect.right, bottom: rect.bottom, left: rect.left };
  });
}

function runsOfTicket(key: string): number {
  return listRuns(db, { ticket: { connection, key: toTicketKey(key) } }).length;
}

async function open(runId: RunId): Promise<void> {
  await page.goto(`/runs/${runId}?ws=${workspaceId}`);
  await waitForScreenQuerySettled(page, ["runs", "detail", runId]);
}

function answerOf(runId: RunId): string | undefined {
  return listRunQuestions(db, runId).find((q) => q.answer !== null)?.answer?.text;
}

async function focusedStatusText(): Promise<string | undefined> {
  const focused = page.locator('[role="status"]:focus-within');
  if ((await focused.count()) !== 1) return undefined;
  return (await focused.textContent())?.trim();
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
    capacity: 8,
  });
  recordRunnerCheck(db, {
    runnerId,
    online: true,
    checkedAt: new Date(),
    error: null,
    projects: [{ id: runnerProject, displayName: "acme/web", setupState: "ready" }],
    assignmentBlocked: false,
  });

  questionRun = startRun("ACME-11");
  ok(changeRunState(db, questionRun, { to: "waiting-for-input" }));
  recordRunQuestions(db, questionRun, [
    {
      id: toQuestionId("q-1"),
      body: "Which database should the cache use?",
      options: [],
      askedAt: new Date(),
    },
  ]);

  inlineQuestionRun = startRun("ACME-16");
  ok(changeRunState(db, inlineQuestionRun, { to: "waiting-for-input" }));
  recordRunQuestions(db, inlineQuestionRun, [
    {
      id: toQuestionId("q-16"),
      body: "The timer ticket is not on main yet. What should I do? (A) Wait for the timer ticket to merge (B) Start now on the current main and rebase later. I suggest B.",
      options: [],
      askedAt: new Date(),
    },
  ]);

  permissionRun = startRun("ACME-12");
  ok(changeRunState(db, permissionRun, { to: "waiting-for-input" }));
  recordPermissionWaits(db, permissionRun, [
    { id: toPermissionRequestId("perm-1"), detail: "Bash: ls", requestedAt: new Date() },
  ]);

  cancelRun = startRun("ACME-13");
  messageRun = startRun("ACME-18");
  narrowMessageRun = startRun("ACME-19");
  narrowQuestionRun = startRun("ACME-46");
  ok(changeRunState(db, narrowQuestionRun, { to: "waiting-for-input" }));
  recordRunQuestions(db, narrowQuestionRun, [
    {
      id: toQuestionId("q-46"),
      body: "Which database should the cache use? SQLite keeps it after a restart, memory is faster but empty after a restart, and Redis needs one more service on the runner.",
      options: ["SQLite", "Memory", "Redis"],
      askedAt: new Date(Date.now() - 2 * 60 * 60 * 1000),
    },
  ]);
  draftRun = startRun("ACME-20");
  failedSendRun = startRun("ACME-23");
  typingRun = startRun("ACME-28");
  resentRun = startRun("ACME-29");
  pausedRun = startRun("ACME-31");
  ok(changeRunState(db, pausedRun, { to: "paused", source: "operator" }));

  endedRun = startRun("ACME-15");
  ok(
    changeRunState(db, endedRun, {
      to: "ended",
      agentResult: "reported-success",
      prState: "merged",
    }),
  );
  updateRunRecords(db, endedRun, {
    lastLog: Array.from({ length: LOG_LINES }, (_, i) => `line ${i + 1}`),
  });

  failedRun = startRun("ACME-48");
  ok(
    changeRunState(db, failedRun, {
      to: "ended",
      agentResult: "reported-failure",
      prState: "none",
    }),
  );

  denyNameRun = startRun("ACME-49");
  ok(changeRunState(db, denyNameRun, { to: "waiting-for-input" }));
  recordPermissionWaits(db, denyNameRun, [
    { id: toPermissionRequestId("perm-49"), detail: "Bash: ls", requestedAt: new Date() },
  ]);

  alignPermissionRun = startRun("ACME-61");
  ok(changeRunState(db, alignPermissionRun, { to: "waiting-for-input" }));
  recordPermissionWaits(db, alignPermissionRun, [
    { id: toPermissionRequestId("perm-61"), detail: "Bash: ls", requestedAt: new Date() },
  ]);

  alignQuestionRun = startRun("ACME-62");
  ok(changeRunState(db, alignQuestionRun, { to: "waiting-for-input" }));
  recordRunQuestions(db, alignQuestionRun, [
    {
      id: toQuestionId("q-62"),
      body: "Which database should the cache use?",
      options: ["SQLite", "Memory"],
      askedAt: new Date(),
    },
  ]);

  disconnectedCancelRun = startRun("ACME-63");
  ok(changeRunState(db, disconnectedCancelRun, { to: "disconnected" }));

  keptRun = startRun("ACME-17");
  ok(
    changeRunState(db, keptRun, { to: "ended", agentResult: "reported-success", prState: "none" }),
  );
}

function startRun(key: string): RunId {
  const assigned = assignRun(db, {
    ticket: { connection, key: toTicketKey(key) },
    trackerProject,
    runnerProject,
    agent,
    runnerId,
  });
  if (!assigned.ok) throw new Error(`assign ${key} failed: ${assigned.reason}`);
  const worktree = `wt-${key}`;
  ok(
    changeRunState(db, assigned.run.id, {
      to: "running",
      started: {
        worktree: toWorktreeRef(worktree),
        branch: `acme/${worktree}`,
        agentRef: toAgentRef(`agent-${worktree}`),
      },
    }),
  );
  return assigned.run.id;
}

function ok(result: { ok: true } | { ok: false; error: unknown }): void {
  if (!result.ok) throw new Error(`state change failed: ${JSON.stringify(result.error)}`);
}
