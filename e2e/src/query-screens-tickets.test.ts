import { toDeliveryId } from "@ganger/core";
import { assignRun, markTrackerChanged, recordTrackerEvent } from "@ganger/db";
import { describe, expect, it } from "vitest";
import shell from "../../apps/web/messages/ko/shell.json" with { type: "json" };
import tickets from "../../apps/web/messages/ko/tickets.json" with { type: "json" };
import { connection, trackerProject, workspaceId } from "./browser/fixtures.js";
import { serverFnName, waitForScreen } from "./navigation-timing.js";
import {
  VISIBLE_WITHIN_MS,
  runnerProject,
  agent,
  db,
  tracker,
  newPage,
  open,
  settle,
  addTicket,
  addUnreadWorkspace,
  railLink,
  setUpQueryScreens,
} from "./query-screens-world.js";

setUpQueryScreens();

const QUERY_GC_MS = 5 * 60_000;
const DB_STALE_MS = 30_000;
const SLOW_TRACKER_MS = 2_000;
const OPENED_WITHIN_MS = 500;

let nextDelivery = 1;

describe("셸·Runners·Tickets 의 Query(브라우저, 0127)", () => {
  it("서버 렌더한 Tickets 와 Runners 는 hydration 이 끝날 때까지 서버 함수를 다시 부르지 않는다", async (context) => {
    addTicket("Hydration ticket");
    for (const [path, screen] of [
      ["/tickets", "tickets"],
      ["/runners", "runners"],
    ] as const) {
      const { page, serverCalls } = await newPage(context, { stream: false });
      await open(page, path, screen);
      await settle(page);
      expect(serverCalls).toEqual([]);
      await page.context().close();
    }
  });

  it("할당 뒤에는 Tickets 의 DB 부분과 처리할 일 수가 든 셸만 다시 읽고 트래커·루트는 다시 읽지 않는다", async (context) => {
    const ticket = addTicket("Assign without tracker reread");
    const { page, serverCalls } = await newPage(context, { stream: false });
    await open(page, "/tickets?f=assignable", "tickets");
    await page
      .getByRole("list", { name: tickets.listLabel })
      .getByRole("button", { name: `${ticket.key} ${ticket.title}` })
      .click();
    const panel = page.getByRole("region", { name: tickets.panel.label });
    await panel.getByRole("button", { name: tickets.panel.assign }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: tickets.assign.submit }).waitFor();
    await settle(page);
    const trackerReads = tracker.ticketReads + tracker.labelReads;
    serverCalls.length = 0;

    await dialog.getByRole("button", { name: tickets.assign.submit }).click();
    await dialog.waitFor({ state: "hidden" });
    await settle(page);

    expect(serverCalls[0]).toBe("assignTicket");
    expect(serverCalls.slice(1).toSorted()).toEqual(["getShell", "getTicketRuns"]);
    expect(tracker.ticketReads + tracker.labelReads).toBe(trackerReads);
  });

  it("변경 기록 통로가 켜져 있어도 할당 뒤 트래커를 다시 읽지 않는다", async (context) => {
    const ticket = addTicket("Assign with change feed");
    const { page, serverCalls } = await newPage(context, { stream: true });
    await open(page, "/tickets?f=assignable", "tickets");
    await page
      .getByRole("list", { name: tickets.listLabel })
      .getByRole("button", { name: `${ticket.key} ${ticket.title}` })
      .click();
    const panel = page.getByRole("region", { name: tickets.panel.label });
    await panel.getByRole("button", { name: tickets.panel.assign }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: tickets.assign.submit }).waitFor();
    await settle(page);
    const trackerReads = tracker.ticketReads + tracker.labelReads;
    serverCalls.length = 0;

    await dialog.getByRole("button", { name: tickets.assign.submit }).click();
    await dialog.waitFor({ state: "hidden" });
    await page.waitForTimeout(VISIBLE_WITHIN_MS);
    await settle(page);

    expect(serverCalls).not.toContain("getTrackerTickets");
    expect(tracker.ticketReads + tracker.labelReads).toBe(trackerReads);
  });

  it("화면 이동 한 번에 Tickets 는 서버 함수 둘(DB 부분, 트래커 부분)만 부르고 라벨을 따로 읽지 않는다", async (context) => {
    const { page, serverCalls } = await newPage(context, { stream: false });
    await open(page, "/runners", "runners");
    await page.mouse.move(0, 0);
    serverCalls.length = 0;

    await railLink(page, shell.nav.tickets).click();
    await waitForScreen(page, "tickets");
    await settle(page);

    expect(serverCalls.toSorted()).toEqual(["getTicketRuns", "getTrackerTickets"]);
  });

  it("트래커 webhook 을 받으면 Tickets 의 트래커 query 를 다시 읽어 서버 캐시가 있어도 새 값을 보인다", async (context) => {
    const ticket = addTicket("Before webhook");
    const { page } = await newPage(context, { stream: true });
    await open(page, "/tickets", "tickets");
    const list = page.getByRole("list", { name: tickets.listLabel });
    await list.getByRole("button", { name: `${ticket.key} Before webhook` }).waitFor();

    const trackerReads = tracker.ticketReads;
    tracker.addTicket({ ...ticket, title: "After webhook" });
    recordTrackerEvent(db, connection, {
      deliveryId: toDeliveryId(`delivery-${nextDelivery++}`),
      kind: "ticket.updated",
      ticketKey: ticket.key,
      projectId: trackerProject,
      labelIds: null,
      previousLabelIds: null,
      receivedAt: new Date(),
    });

    await list
      .getByRole("button", { name: `${ticket.key} After webhook` })
      .waitFor({ timeout: VISIBLE_WITHIN_MS });
    expect(tracker.ticketReads).toBeGreaterThan(trackerReads);
    expect(await list.getByRole("button", { name: `${ticket.key} Before webhook` }).count()).toBe(
      0,
    );
  });

  it("트래커가 느려도 Dashboard 에서 Tickets 를 누르면 0.5초 안에 머리와 빈 행을 보이고, 읽으면 목록으로 바뀐다(GAN-171 A7)", async (context) => {
    const { ws, project } = addUnreadWorkspace("unread");
    const ticket = addTicket("Slow tracker ticket", project);
    const { page } = await newPage(context, { stream: false });
    await page.goto(`/?ws=${ws}`);
    await waitForScreen(page, "dashboard");
    await settle(page);
    tracker.delayMs = SLOW_TRACKER_MS;
    try {
      const preloading = page.waitForRequest(
        (request) =>
          request.url().includes("/_serverFn/") &&
          serverFnName(request.url()) === "getTrackerTickets",
      );
      await railLink(page, shell.nav.tickets).hover();
      await preloading;

      const clickedAt = Date.now();
      await railLink(page, shell.nav.tickets).click();
      await page.waitForURL((url) => url.pathname === "/tickets");
      await page.getByRole("heading", { level: 1, name: tickets.title }).waitFor();
      expect(Date.now() - clickedAt).toBeLessThan(OPENED_WITHIN_MS);
      expect(await page.locator("[data-issue-skeleton-row]").count()).toBeGreaterThan(0);
      expect(await page.getByText(tickets.trackerRead.reading).count()).toBe(1);

      await page
        .getByRole("list", { name: tickets.listLabel })
        .getByRole("button", { name: `${ticket.key} ${ticket.title}` })
        .waitFor();
      expect(await page.locator("[data-issue-skeleton-row]").count()).toBe(0);
      await page.getByText(tickets.trackerRead.reading).waitFor({ state: "detached" });
    } finally {
      tracker.delayMs = 0;
    }
  });

  it("전체 보기에서 Workspace 탭을 바꿔도 느린 트래커를 기다리지 않고 바로 바뀐다(GAN-171)", async (context) => {
    const { ws, project } = addUnreadWorkspace("tab");
    const ticket = addTicket("Other workspace ticket", project);
    const { page } = await newPage(context, { stream: false });
    await page.goto(`/tickets?ws=all&in=${workspaceId}`);
    await waitForScreen(page, "tickets");
    await settle(page);
    tracker.delayMs = SLOW_TRACKER_MS;
    try {
      await page.getByRole("tab", { name: "tab", exact: true }).click();
      await page.waitForURL((url) => url.searchParams.get("in") === ws, {
        timeout: OPENED_WITHIN_MS,
      });
      await page.locator("[data-issue-skeleton-row]").first().waitFor({
        timeout: OPENED_WITHIN_MS,
      });
      await page
        .getByRole("list", { name: tickets.listLabel })
        .getByRole("button", { name: `${ticket.key} ${ticket.title}` })
        .waitFor();
      expect(await page.locator("[data-issue-skeleton-row]").count()).toBe(0);
    } finally {
      tracker.delayMs = 0;
    }
  });

  it("주소로 바로 연 Tickets 는 hydration 전에 트래커가 답해도 서버가 그린 모양에서 이어 그린다(GAN-171)", async (context) => {
    const ticket = addTicket("Opened by address");
    const { page } = await newPage(context, { stream: false });
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    try {
      for (const delayMs of [100, 200, 300]) {
        const cold = addUnreadWorkspace(`direct-${delayMs}`);
        tracker.addTicket({ ...ticket, project: { id: cold.project, name: "Web" } });
        tracker.delayMs = delayMs;
        await page.goto(`/tickets?ws=${cold.ws}`);
        await page
          .getByRole("list", { name: tickets.listLabel })
          .getByRole("button", { name: `${ticket.key} ${ticket.title}` })
          .waitFor();
      }
    } finally {
      tracker.delayMs = 0;
    }
    expect(errors).toEqual([]);
  });

  it("트래커를 읽지 못한 결과는 5분이 아니라 30초 뒤 Tickets 에 다시 들어가면 다시 읽는다(가짜 시계)", async (context) => {
    const { ws, project } = addUnreadWorkspace("recovered");
    const ticket = addTicket("Recovered after failure", project);
    tracker.failing = true;
    const { page } = await newPage(context, { stream: false, clock: true });
    try {
      await page.goto(`/tickets?ws=${ws}`);
      await waitForScreen(page, "tickets");
      await page
        .getByText(/티켓을 읽지 못했어요/)
        .first()
        .waitFor();
      tracker.failing = false;
      await railLink(page, shell.nav.runners).click();
      await waitForScreen(page, "runners");
      await page.mouse.move(0, 0);
      await page.clock.runFor(DB_STALE_MS + 1_000);

      await railLink(page, shell.nav.tickets).click();
      await waitForScreen(page, "tickets");
      await page
        .getByRole("list", { name: tickets.listLabel })
        .getByRole("button", { name: `${ticket.key} ${ticket.title}` })
        .waitFor({ timeout: VISIBLE_WITHIN_MS });
      expect(await page.getByText(/티켓을 읽지 못했어요/).count()).toBe(0);
    } finally {
      tracker.failing = false;
    }
  });

  it("지난 목록이 있으면 webhook 뒤 뒤 읽기가 실패해도 목록을 두고 오류 줄을 보이며, 다시 읽기를 누르면 새 값을 보인다(GAN-171)", async (context) => {
    const { ws, project } = addUnreadWorkspace("kept");
    const ticket = addTicket("Kept while failing", project);
    const { page } = await newPage(context, { stream: true });
    await page.goto(`/tickets?ws=${ws}`);
    const row = (title: string) =>
      page
        .getByRole("list", { name: tickets.listLabel })
        .getByRole("button", { name: `${ticket.key} ${title}` });
    await row("Kept while failing").waitFor();

    tracker.failing = true;
    try {
      tracker.addTicket({ ...ticket, title: "Read again" });
      markTrackerChanged(db, connection);
      await page
        .getByText(/티켓을 읽지 못했어요/)
        .first()
        .waitFor();
      expect(await row("Kept while failing").count()).toBe(1);
      expect(await page.getByText(/새로 읽는 중/).count()).toBe(0);
    } finally {
      tracker.failing = false;
    }

    await page.getByRole("button", { name: tickets.reread.action }).click();
    await row("Read again").waitFor();
    expect(await page.getByText(/티켓을 읽지 못했어요/).count()).toBe(0);
  });

  it.for([
    ["runners", "tickets", shell.nav.runners, shell.nav.tickets, "getRunnersPage"],
    ["tickets", "runners", shell.nav.tickets, shell.nav.runners, "getTrackerTickets"],
  ] as const)(
    "%s 를 5분 넘게 떠났다 돌아와도 빈 대체 화면 없이 그린다(query gcTime 5분)",
    async ([screen, away, screenLink, awayLink, reread], context) => {
      const { page, serverCalls } = await newPage(context, { stream: false, clock: true });
      await open(page, `/${screen}`, screen);
      await railLink(page, awayLink).click();
      await waitForScreen(page, away);
      await page.mouse.move(0, 0);
      await page.clock.runFor(QUERY_GC_MS + 60_000);
      await page.evaluate(() => {
        const watch = new MutationObserver(() => {
          if (document.querySelector("main h1") === null) document.body.dataset["sawBlank"] = "1";
        });
        watch.observe(document.body, { subtree: true, childList: true });
      });
      serverCalls.length = 0;

      await railLink(page, screenLink).click();
      await waitForScreen(page, screen);
      await settle(page);
      expect(await page.evaluate(() => document.body.dataset["sawBlank"] ?? null)).toBeNull();
      expect(serverCalls).toContain(reread);
    },
  );

  it("변경 기록 통로가 막혀도 다시 들어간 Tickets 는 그사이 생긴 런을 그린다", async (context) => {
    const ticket = addTicket("Assigned elsewhere");
    const { page } = await newPage(context, { stream: false });
    await open(page, "/tickets", "tickets");
    const option = page
      .getByRole("list", { name: tickets.listLabel })
      .getByRole("listitem")
      .filter({ hasText: ticket.key });
    expect(await option.innerText()).toContain(tickets.unassigned);
    await railLink(page, shell.nav.runners).click();
    await waitForScreen(page, "runners");
    await page.mouse.move(0, 0);

    const assigned = assignRun(db, {
      ticket: { connection, key: ticket.key },
      trackerProject,
      runnerProject,
      agent,
      now: new Date(),
    });
    if (!assigned.ok) throw new Error(assigned.reason);
    await railLink(page, shell.nav.tickets).click();
    await waitForScreen(page, "tickets");

    await expect
      .poll(() => option.innerText(), { timeout: VISIBLE_WITHIN_MS })
      .not.toContain(tickets.unassigned);
  });
});
