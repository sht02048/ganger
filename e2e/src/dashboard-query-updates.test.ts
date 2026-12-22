import { toQuestionId } from "@ganger/core";
import {
  answerRunQuestion,
  changeRunState,
  completeRunControlRequest,
  listPendingRunControlRequests,
  recordRunnerCheck,
  resolvePermissionWaits,
} from "@ganger/db";
import type { Locator, Page } from "playwright-core";
import { describe, expect, it } from "vitest";
import home from "../../apps/web/messages/ko/home.json" with { type: "json" };
import questionJson from "../../apps/web/messages/ko/question.json" with { type: "json" };
import shell from "../../apps/web/messages/ko/shell.json" with { type: "json" };
import {
  STREAM_PATH,
  VISIBLE_WITHIN_MS,
  SETTLE_MS,
  spareRunnerId,
  db,
  newPage,
  openDashboard,
  fill,
  countOf,
  card,
  runOf,
  ok,
  start,
  setUpDashboardQuery,
} from "./dashboard-query-world.js";

setUpDashboardQuery();

const CONTROL_POLL_MS = 2_000;
const DISCONNECTED_POLL_MS = 30_000;

const OUTAGE_SHOWN_WITHIN_MS = 10_000;

const ROOT_READS = ["getTimeZone", "getTitleBarHidden"];

describe("Dashboard mutation(브라우저, 0126)", () => {
  it("답하기는 Dashboard query와 처리할 일 수가 든 셸만 다시 읽고 루트는 다시 읽지 않는다", async (context) => {
    const { page, serverCalls } = await newPage(context, { stream: "blocked" });
    await openDashboard(page);
    serverCalls.length = 0;

    await card(page, "ACME-1").getByRole("button", { name: home.card.answer }).click();
    const panel = page.getByRole("dialog");
    await historyRead(serverCalls);
    await panel.getByRole("radio", { name: "SQLite" }).check();
    await panel.getByRole("button", { name: questionJson.send }).click();
    await panel.locator("[data-question-sent]").waitFor();
    await card(page, "ACME-1").getByText(home.card.answered).waitFor();
    await page.waitForTimeout(SETTLE_MS);

    expect(serverCalls[0]).toBe("answerQuestion");
    expect(serverCalls.slice(1).toSorted()).toEqual([
      "getHomePage",
      "getRunInputHistory",
      "getShell",
    ]);
  });

  it("거절은 Dashboard query와 처리할 일 수가 든 셸만 다시 읽고 루트는 다시 읽지 않는다", async (context) => {
    const { page, serverCalls } = await newPage(context, { stream: "blocked" });
    await openDashboard(page);
    serverCalls.length = 0;

    await cardButton(page, "ACME-2").click();
    const panel = page.getByRole("dialog");
    await panel.getByRole("tab", { name: new RegExp(`^${home.sheet.tabs.question}`) }).click();
    await historyRead(serverCalls);
    await panel.getByLabel(home.permission.reasonLabel).fill("Not now.");
    await panel.getByRole("button", { name: home.permission.send }).click();
    await panel.waitFor({ state: "hidden" });
    await page.waitForTimeout(SETTLE_MS);

    expect(serverCalls[0]).toBe("denyPermission");
    expect(serverCalls.slice(1).toSorted()).toEqual(["getHomePage", "getShell"]);
  });

  it("멈추기는 Dashboard query와 셸을 다시 읽고, 처리 중에는 Dashboard만 2초마다 다시 읽다가 끝나면 멈춘다", async (context) => {
    const { page, serverCalls } = await newPage(context, { stream: "blocked" });
    await openDashboard(page);
    serverCalls.length = 0;

    await pauseFromCard(page, "ACME-3");
    await page.getByText(fill(home.control.pauseRequested, { key: "ACME-3" })).waitFor();
    await card(page, "ACME-3").getByText(home.card.pausing).first().waitFor();
    expect(serverCalls[0]).toBe("controlRun");
    expect(serverCalls.slice(1, 3).toSorted()).toEqual(["getHomePage", "getShell"]);

    await expect
      .poll(() => countOf(serverCalls, "getHomePage"), {
        timeout: CONTROL_POLL_MS * 3,
      })
      .toBeGreaterThanOrEqual(2);

    const pending = listPendingRunControlRequests(db).find(
      (request) => request.runId === runOf("ACME-3"),
    );
    if (pending === undefined) throw new Error("no pending control for ACME-3");
    completeRunControlRequest(db, {
      runId: pending.runId,
      requestedAt: pending.requestedAt,
      completedAt: new Date(),
      error: null,
    });
    await expect
      .poll(() => card(page, "ACME-3").getByText(home.card.pausing).count(), {
        timeout: CONTROL_POLL_MS * 3,
      })
      .toBe(0);
    const settled = countOf(serverCalls, "getHomePage");
    await page.waitForTimeout(CONTROL_POLL_MS * 2);

    expect(countOf(serverCalls, "getHomePage")).toBe(settled);
    expect(serverCalls.filter((call) => ROOT_READS.includes(call))).toEqual([]);
    expect(countOf(serverCalls, "getShell")).toBe(1);
  });

  it("멈추기가 '상태가 바뀜'을 돌려줘도 오류가 아니라 그 결과를 알리고 Dashboard query와 셸만 다시 읽는다", async (context) => {
    const { page, serverCalls } = await newPage(context, { stream: "blocked" });
    await openDashboard(page);
    ok(
      changeRunState(db, runOf("ACME-4"), {
        to: "ended",
        agentResult: "reported-success",
        prState: "none",
      }),
    );
    serverCalls.length = 0;

    await pauseFromCard(page, "ACME-4");
    await page.getByText(fill(home.control.stateChanged, { key: "ACME-4" })).waitFor();
    await expect.poll(() => card(page, "ACME-4").getByText("ACME-4").count()).toBe(1);
    await page.waitForTimeout(SETTLE_MS);

    expect(serverCalls[0]).toBe("controlRun");
    expect(serverCalls.slice(1).toSorted()).toEqual(["getHomePage", "getShell"]);
    expect(await page.getByText(fill(home.control.pauseRejected, { key: "ACME-4" })).count()).toBe(
      0,
    );
  });
});

describe("답하기·거절의 거절 이유(브라우저, 0126)", () => {
  it("그사이 다른 곳에서 답한 질문은 다시 보내라고 하지 않고 이미 답했다고 알리고 보내기를 거둔다", async (context) => {
    const { page, serverCalls } = await newPage(context, { stream: "blocked" });
    await openDashboard(page);
    answerRunQuestion(db, {
      runId: runOf("ACME-7"),
      questionId: toQuestionId("q-7"),
      answer: "No",
    });

    await card(page, "ACME-7").getByRole("button", { name: home.card.answer }).click();
    const panel = page.getByRole("dialog");
    await historyRead(serverCalls);
    await panel.getByRole("radio", { name: "Yes" }).check();

    await panel.getByRole("button", { name: questionJson.send }).click();

    await panel.getByRole("status").getByText(home.question.rejected["already-answered"]).waitFor();
    await page.waitForTimeout(SETTLE_MS);
    expect(serverCalls).toEqual(["answerQuestion"]);
    expect(await panel.getByText(questionJson.failed).count()).toBe(0);
    expect(await panel.getByRole("button", { name: questionJson.send }).count()).toBe(0);
  });

  it("그사이 러너에서 처리한 Permission은 다시 보내라고 하지 않고 이미 처리했다고 알리고 보내기를 거둔다", async (context) => {
    const { page, serverCalls } = await newPage(context, { stream: "blocked" });
    await openDashboard(page);
    resolvePermissionWaits(db, runOf("ACME-8"), []);

    await cardButton(page, "ACME-8").click();
    const panel = page.getByRole("dialog");
    await panel.getByRole("tab", { name: new RegExp(`^${home.sheet.tabs.question}`) }).click();
    await panel.getByLabel(home.permission.reasonLabel).fill("Not now.");
    serverCalls.length = 0;
    await panel.getByRole("button", { name: home.permission.send }).click();

    await panel.getByRole("status").getByText(home.permission.rejected.resolved).waitFor();
    await page.waitForTimeout(SETTLE_MS);
    expect(serverCalls).toEqual(["denyPermission"]);
    expect(await panel.getByText(home.permission.failed).count()).toBe(0);
    expect(await panel.getByRole("button", { name: home.permission.send }).count()).toBe(0);
  });
});

describe("열린 Dashboard의 변경 기록(브라우저, 0126)", () => {
  it("worker와 같은 함수로 런 상태를 바꾸면 열린 Dashboard가 3초 안에 바뀐다", async (context) => {
    const { page } = await newPage(context);
    await openDashboard(page);
    const queued = page.getByRole("region", { name: home.column.queued });
    await card(queued, "ACME-40").waitFor();

    const changedAt = Date.now();
    start(runOf("ACME-40"));
    await expect
      .poll(() => card(queued, "ACME-40").count(), { timeout: VISIBLE_WITHIN_MS })
      .toBe(0);

    expect(Date.now() - changedAt).toBeLessThan(VISIBLE_WITHIN_MS);
  });

  it("러너가 Offline이 되면 Dashboard 러너 카드가 바뀐다", async (context) => {
    const { page } = await newPage(context);
    await openDashboard(page);
    const runners = page.getByRole("region", { name: home.section.runners });
    const problem = runners.getByRole("region", {
      name: fill(home.runners.problemTitle, { count: "1" }),
    });
    expect(await problem.count()).toBe(0);

    recordRunnerCheck(db, {
      runnerId: spareRunnerId,
      online: false,
      checkedAt: new Date(),
      error: null,
      projects: null,
      assignmentBlocked: false,
    });
    await problem.waitFor({ timeout: VISIBLE_WITHIN_MS });

    expect(await problem.innerText()).toContain("runner-b");
  });

  it("SSE가 끊기면 열린 Dashboard가 30초마다 다시 읽는다(가짜 시계)", async (context) => {
    const { page, serverCalls } = await newPage(context, { stream: "blocked", fakeClock: true });
    await openDashboard(page);
    await page.waitForTimeout(SETTLE_MS);
    const before = countOf(serverCalls, "getHomePage");
    const shellBefore = countOf(serverCalls, "getShell");

    await page.clock.runFor(DISCONNECTED_POLL_MS);
    await expect.poll(() => countOf(serverCalls, "getHomePage")).toBe(before + 1);
    await page.clock.runFor(DISCONNECTED_POLL_MS);
    await expect.poll(() => countOf(serverCalls, "getHomePage")).toBe(before + 2);

    expect(serverCalls.filter((call) => ROOT_READS.includes(call))).toEqual([]);
    await expect.poll(() => countOf(serverCalls, "getShell")).toBe(shellBefore + 2);
  });
});

describe("끊김 띠(브라우저, GAN-6)", () => {
  it("변경 기록이 5초 넘게 끊기면 화면 제목 위에 띠로 알리고, 다시 읽기로 다시 붙으면 띠를 거둔다", async (context) => {
    const { page } = await newPage(context, { stream: "blocked" });
    await openDashboard(page);
    const band = page.locator("[data-frame-notice]");
    expect(await band.count()).toBe(0);

    await band.waitFor({ timeout: OUTAGE_SHOWN_WITHIN_MS });
    const bandBox = await band.boundingBox();
    const titleBox = await page.getByRole("heading", { level: 1, name: home.title }).boundingBox();
    expect(bandBox !== null && titleBox !== null && bandBox.y < titleBox.y).toBe(true);
    expect(await band.getByRole("alert").innerText()).toBe(shell.freshness.unreachable);
    expect(await band.locator("[data-last-read]").innerText()).toBe("방금");

    await page.unroute(`**${STREAM_PATH}**`);
    await band.getByRole("button", { name: shell.freshness.readAgain }).click();
    await band.waitFor({ state: "hidden", timeout: OUTAGE_SHOWN_WITHIN_MS });
  });
});

async function pauseFromCard(page: Page, key: string): Promise<void> {
  await card(page, key)
    .getByRole("button", { name: fill(home.card.menu, { key }) })
    .click();
  await page.getByRole("menuitem", { name: home.card.pause }).click();
}

async function historyRead(serverCalls: string[]): Promise<void> {
  await expect.poll(() => countOf(serverCalls, "getRunInputHistory")).toBe(1);
  serverCalls.length = 0;
}

function cardButton(page: Page, key: string): Locator {
  return card(page, key).locator('button[aria-haspopup="dialog"]');
}
