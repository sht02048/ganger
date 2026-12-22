import {
  assignRun,
  changeRunState,
  completeRunnerCheckRequest,
  listPendingRunnerCheckRequests,
  recordRunnerCheck,
  saveWorkspace,
  toWorkspaceId,
} from "@ganger/db";
import { loadShell } from "@ganger/app/shell/load";
import { describe, expect, it } from "vitest";
import runners from "../../apps/web/messages/ko/runners.json" with { type: "json" };
import settings from "../../apps/web/messages/ko/settings.json" with { type: "json" };
import shell from "../../apps/web/messages/ko/shell.json" with { type: "json" };
import { connection, trackerProject, workspaceId } from "./browser/fixtures.js";
import { serverFnName, waitForRouterIdle, waitForScreen } from "./navigation-timing.js";
import {
  VISIBLE_WITHIN_MS,
  runnerId,
  runnerProject,
  agent,
  db,
  newPage,
  open,
  settle,
  addTicket,
  railLink,
  setUpQueryScreens,
} from "./query-screens-world.js";

setUpQueryScreens();

const DISCONNECTED_POLL_MS = 30_000;

const ROOT_READS = ["getTimeZone", "getTitleBarHidden"];
const ROOT_AND_SHELL = [...ROOT_READS, "getShell"];

describe("셸·Runners·Tickets 의 Query(브라우저, 0127)", () => {
  it("다시 점검은 Runners 목록만 다시 읽고, 점검이 끝나면 목록과 셸만 다시 읽는다", async (context) => {
    const { page, serverCalls } = await newPage(context, { stream: false });
    await open(page, `/runners?sel=${runnerId}`, "runners");
    serverCalls.length = 0;

    const panel = page.getByRole("region", { name: runners.panel.label });
    await panel.getByRole("button", { name: runners.panel.recheck }).click();
    await panel.getByRole("button", { name: runners.panel.checking }).waitFor();
    await expect
      .poll(() => serverCalls.includes("getRunnerChecksPending"), { timeout: 5_000 })
      .toBe(true);
    await page.waitForTimeout(4_000);
    expect(serverCalls.filter((call) => call !== "getRunnerChecksPending")).toEqual([
      "requestRunnerCheckNow",
      "getRunnersPage",
    ]);

    serverCalls.length = 0;
    for (const pending of listPendingRunnerCheckRequests(db)) {
      completeRunnerCheckRequest(db, { ...pending, completedAt: new Date(), error: "failed" });
    }
    await panel.getByRole("button", { name: runners.panel.recheck }).waitFor();
    await settle(page);

    const refetched = serverCalls.filter((call) => call !== "getRunnerChecksPending");
    expect(refetched.toSorted()).toEqual(["getRunnersPage", "getShell"]);
    expect(serverCalls.filter((call) => ROOT_AND_SHELL.slice(0, 2).includes(call))).toEqual([]);
  });

  it("러너가 Offline 이 되면 셸 배지와 Runners 가 3초 안에 바뀐다", async (context) => {
    const { page } = await newPage(context, { stream: true });
    await open(page, `/runners?sel=${runnerId}`, "runners");
    const badge = railLink(page, `${shell.nav.runners}, Runner Issue 1개`);
    expect(await badge.count()).toBe(0);

    const changedAt = Date.now();
    runnerOffline();

    await badge.waitFor({ timeout: VISIBLE_WITHIN_MS });
    await page
      .getByRole("region", { name: runners.panel.label })
      .getByRole("region", { name: runners.panel.fix.offline.title })
      .waitFor({ timeout: VISIBLE_WITHIN_MS });
    expect(Date.now() - changedAt).toBeLessThan(VISIBLE_WITHIN_MS + 500);
  });

  it("런이 처리할 일이 되면 셸의 Dashboard 배지가 3초 안에 바뀐다(티켓 0212)", async (context) => {
    const { page } = await newPage(context, { stream: true });
    await open(page, "/runners", "runners");
    const before = loadShell(db).todo.byWorkspace[workspaceId] ?? 0;
    const dashboardLink = (count: number) =>
      page.getByRole("navigation", { name: shell.nav.label }).getByRole("link", {
        name: count === 0 ? shell.nav.dashboard : `${shell.nav.dashboard}, 처리할 일 ${count}개`,
        exact: true,
      });
    await dashboardLink(before).waitFor();

    const ticket = addTicket("Could not start");
    const assigned = assignRun(db, {
      ticket: { connection, key: ticket.key },
      trackerProject,
      runnerProject,
      agent,
      now: new Date(),
    });
    if (!assigned.ok) throw new Error(assigned.reason);
    const ended = changeRunState(db, assigned.run.id, {
      to: "ended",
      agentResult: "could-not-start",
      prState: "none",
    });
    if (!ended.ok) throw new Error(JSON.stringify(ended.error));

    const link = dashboardLink(before + 1);
    await link.waitFor({ timeout: VISIBLE_WITHIN_MS });
    const badge = link.locator('[data-badge="todo"]');
    expect(await badge.textContent()).toBe(String(before + 1));
    expect(await badge.getAttribute("aria-hidden")).toBe("true");
  });

  it("Workspace 를 더하면 셸의 Workspace 목록이 바뀐다", async (context) => {
    const { page } = await newPage(context, { stream: true });
    await open(page, "/runners", "runners");

    saveWorkspace(db, { id: toWorkspaceId("ws-labs"), name: "Acme Labs" });

    const menu = page.getByRole("button", { name: /^Workspace 바꾸기/ });
    await expect
      .poll(
        async () => {
          await menu.click();
          const found = await page.getByRole("menuitemradio", { name: "Acme Labs" }).count();
          await page.keyboard.press("Escape");
          return found;
        },
        { timeout: VISIBLE_WITHIN_MS },
      )
      .toBe(1);
  });

  it("포인터를 올려 미리 읽은 뒤 Runners 에 들어가면 서버 함수를 더 부르지 않는다", async (context) => {
    const { page, serverCalls } = await newPage(context, { stream: false });
    await open(page, "/tickets", "tickets");

    const preloaded = page.waitForResponse(
      (response) => serverFnName(response.url()) === "getRunnersPage",
    );
    await railLink(page, shell.nav.runners).hover();
    await (await preloaded).finished();
    serverCalls.length = 0;

    await railLink(page, shell.nav.runners).click();
    await waitForScreen(page, "runners");
    await settle(page);
    expect(serverCalls).toEqual([]);
  });

  it("훅을 나눈 뒤에도 Settings 는 저장 뒤 Settings 를 다시 읽고, Workspace 이름은 셸에 바로 닿는다", async (context) => {
    const { page, serverCalls } = await newPage(context, { stream: false });
    await page.goto(`/settings/general?ws=${workspaceId}`);
    await page.getByRole("heading", { level: 1 }).waitFor();
    await waitForRouterIdle(page, "/settings/general");
    await settle(page);
    const workspace = page.getByRole("main");
    await workspace
      .getByRole("button", { name: `${settings.workspace.name} ${settings.change}` })
      .click();
    serverCalls.length = 0;

    await workspace
      .getByRole("textbox", { name: settings.workspace.name, exact: true })
      .fill("Acme Renamed");
    await workspace.getByRole("button", { name: settings.save }).click();
    await page.getByRole("button", { name: /^Workspace 바꾸기, 지금 Acme Renamed/ }).waitFor();
    await settle(page);

    expect(serverCalls).toContain("saveWorkspaceGeneral");
    expect(serverCalls).toContain("getSettings");
    expect(serverCalls).toContain("getShell");
    saveWorkspace(db, { id: workspaceId, name: "Acme" });
  });

  it("변경 기록 통로가 막혀도 다시 들어간 Runners 는 그사이 바뀐 러너 상태를 그린다", async (context) => {
    const { page } = await newPage(context, { stream: false });
    await open(page, `/runners?sel=${runnerId}`, "runners");
    const panel = page.getByRole("region", { name: runners.panel.label });
    const offlineFix = panel.getByRole("region", { name: runners.panel.fix.offline.title });
    expect(await offlineFix.count()).toBe(0);
    await railLink(page, shell.nav.tickets).click();
    await waitForScreen(page, "tickets");
    await page.mouse.move(0, 0);

    runnerOffline();
    await railLink(page, shell.nav.runners).click();
    await waitForScreen(page, "runners");

    await offlineFix.waitFor({ timeout: VISIBLE_WITHIN_MS });
  });

  it("변경 기록이 끊기면 열린 Runners 가 30초마다 다시 읽는다(가짜 시계)", async (context) => {
    const { page, serverCalls } = await newPage(context, { stream: false, clock: true });
    await open(page, "/runners", "runners");
    const reads = () => serverCalls.filter((call) => call === "getRunnersPage").length;
    const before = reads();

    await page.clock.runFor(DISCONNECTED_POLL_MS);
    await expect.poll(reads).toBe(before + 1);
    await page.clock.runFor(DISCONNECTED_POLL_MS);
    await expect.poll(reads).toBe(before + 2);
  });
});

describe("변경 기록이 끊겼을 때 남은 화면(브라우저, 0129)", () => {
  it.for([
    { name: "Tickets", path: "/tickets", screen: "tickets", serverFn: "getTicketRuns" },
    { name: "Runs", path: "/runs", screen: "runs", serverFn: "getRunsPage" },
    { name: "Stats", path: "/stats", screen: "stats", serverFn: "getStatsPage" },
  ] as const)(
    "변경 기록이 끊기면 열린 $name 가 30초마다 자기 query 를 다시 읽고 루트는 읽지 않는다(가짜 시계)",
    async ({ path, screen, serverFn }, context) => {
      const { page, serverCalls } = await newPage(context, { stream: false, clock: true });
      await open(page, path, screen);
      const reads = () => serverCalls.filter((call) => call === serverFn).length;
      const before = reads();

      await page.clock.runFor(DISCONNECTED_POLL_MS);
      await expect.poll(reads).toBe(before + 1);
      await page.clock.runFor(DISCONNECTED_POLL_MS);
      await expect.poll(reads).toBe(before + 2);
      expect(serverCalls.filter((call) => ROOT_READS.includes(call))).toEqual([]);
    },
  );
});

function runnerOffline(): void {
  recordRunnerCheck(db, {
    runnerId,
    online: false,
    checkedAt: new Date(),
    error: { kind: "unreachable", detail: "ssh timed out" },
    projects: null,
    assignmentBlocked: null,
  });
}
