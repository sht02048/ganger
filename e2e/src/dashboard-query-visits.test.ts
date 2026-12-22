import { toTicketKey } from "@ganger/core";
import { changeRunState } from "@ganger/db";
import type { Locator, Page } from "playwright-core";
import { describe, expect, it } from "vitest";
import home from "../../apps/web/messages/ko/home.json" with { type: "json" };
import shell from "../../apps/web/messages/ko/shell.json" with { type: "json" };
import stats from "../../apps/web/messages/ko/stats.json" with { type: "json" };
import { workspaceId } from "./browser/fixtures.js";
import { serverFnName, waitForRouterIdle } from "./navigation-timing.js";
import {
  VISIBLE_WITHIN_MS,
  SETTLE_MS,
  SEOUL,
  db,
  dashboardPath,
  statsPath,
  newPage,
  openDashboard,
  fill,
  countOf,
  card,
  runOf,
  ok,
  assign,
  start,
  setUpDashboardQuery,
} from "./dashboard-query-world.js";

setUpDashboardQuery();

const QUERY_GC_TIME_MS = 5 * 60_000;
const TIME_TEXT_TICK_MS = 15_000;

const runsPath = `/runs?ws=${workspaceId}`;

describe("Dashboard·Stats query와 hydration(브라우저, 0126)", () => {
  it.for([
    { name: "Dashboard", path: dashboardPath, pathname: "/" },
    { name: "Stats", path: statsPath, pathname: "/stats" },
  ])(
    "서버 렌더한 $name는 hydration이 끝날 때까지 서버 함수를 다시 부르지 않는다",
    async ({ path, pathname }, context) => {
      const { page, serverCalls } = await newPage(context);
      await page.goto(path);
      await waitForRouterIdle(page, pathname);
      await page.waitForTimeout(SETTLE_MS);

      expect(serverCalls).toEqual([]);
    },
  );
});

describe("시간대 쿠키(브라우저, 0126)", () => {
  it.for([
    {
      name: "Dashboard",
      path: dashboardPath,
      pathname: "/",
      serverFn: "getHomePage",
      title: home.title,
    },
    {
      name: "Stats",
      path: statsPath,
      pathname: "/stats",
      serverFn: "getStatsPage",
      title: stats.title,
    },
  ])(
    "시간대 쿠키가 바뀌면 $name가 새 시간대로 다시 읽고, 그동안 화면을 비우지 않는다",
    async ({ path, pathname, serverFn, title }, context) => {
      const { page, serverCalls } = await newPage(context, { browserTimeZone: "Asia/Seoul" });
      const readTimeZones: string[] = [];
      page.on("request", (request) => {
        if (!request.url().includes("/_serverFn/") || serverFnName(request.url()) !== serverFn)
          return;
        void request.allHeaders().then((headers) => {
          readTimeZones.push(/(?:^|; )tz=([^;]+)/.exec(headers["cookie"] ?? "")?.[1] ?? "");
        });
      });
      await watchForBlankScreen(page);

      await page.goto(path);
      await waitForRouterIdle(page, pathname);
      await expect.poll(() => readTimeZones).toEqual(["Asia/Seoul"]);
      await waitForRouterIdle(page, pathname);
      await page.waitForTimeout(SETTLE_MS);

      expect(countOf(serverCalls, serverFn)).toBe(1);
      expect(await blankScreenSeen(page)).toBe(false);
      expect(await page.locator("h1").first().innerText()).toContain(title);
    },
  );
});

describe("다시 들어간 화면(브라우저, 0126)", () => {
  it("변경 기록 통로가 막혀도 다시 들어간 Dashboard는 그사이 바뀐 런 상태를 그린다", async (context) => {
    const { page } = await newPage(context, { stream: "blocked" });
    await openDashboard(page);
    const queued = page.getByRole("region", { name: home.column.queued });
    await card(queued, "ACME-50").waitFor();

    await railLink(page, "runs").click();
    await waitForRouterIdle(page, "/runs");
    start(runOf("ACME-50"));
    await railLink(page, "dashboard").click();
    await waitForRouterIdle(page, "/");

    await expect
      .poll(() => card(queued, "ACME-50").count(), { timeout: VISIBLE_WITHIN_MS })
      .toBe(0);
  });

  it("변경 기록 통로가 막혀도 다시 들어간 Stats는 그사이 끝난 런을 센다", async (context) => {
    const { page } = await newPage(context, { stream: "blocked" });
    await page.goto(statsPath);
    await waitForRouterIdle(page, "/stats");
    const ended = page.getByRole("group", { name: stats.figures.ended });
    const before = await ended.innerText();

    await railLink(page, "runs").click();
    await waitForRouterIdle(page, "/runs");
    const run = runOf("ACME-51");
    start(run);
    ok(changeRunState(db, run, { to: "ended", agentResult: "reported-success", prState: "none" }));
    await railLink(page, "stats").click();
    await waitForRouterIdle(page, "/stats");

    await expect.poll(() => ended.innerText(), { timeout: VISIBLE_WITHIN_MS }).not.toBe(before);
  });
});

describe("시간 글자(브라우저, 0126)", () => {
  it("다시 읽지 않아도 카드의 지난 시간이 흐른다", async (context) => {
    const { page, serverCalls } = await newPage(context);
    const oneTickBeforeNextMinute = new Date(Date.now() - (60_000 - TIME_TEXT_TICK_MS));
    assign(toTicketKey("ACME-60"), oneTickBeforeNextMinute);
    await openDashboard(page);
    const queued = card(page.getByRole("region", { name: home.column.queued }), "ACME-60");
    expect(await queued.innerText()).toContain("1분 미만");
    serverCalls.length = 0;

    await expect
      .poll(() => queued.innerText(), { timeout: TIME_TEXT_TICK_MS * 2 })
      .toMatch(/(^|\s)1분$/);

    expect(serverCalls).toEqual([]);
  });
});

describe("시간대 쿠키가 없는 첫 방문(브라우저, 0126)", () => {
  it.for([
    { name: "Dashboard", path: dashboardPath, pathname: "/" },
    { name: "Stats", path: statsPath, pathname: "/stats" },
  ])(
    "$name는 쿠키를 맞추는 동안에도 hydration이 어긋나지 않는다",
    async ({ path, pathname }, context) => {
      const { page } = await newPage(context, {
        browserTimeZone: "Pacific/Kiritimati",
        timeZoneCookie: false,
      });
      const hydrationErrors: string[] = [];
      page.on("console", (message) => {
        if (message.type() === "error" && /hydrat/i.test(message.text()))
          hydrationErrors.push(message.text());
      });

      await page.goto(path);
      await waitForRouterIdle(page, pathname);
      await expect
        .poll(async () => (await page.context().cookies()).find((c) => c.name === "tz")?.value)
        .toBe("Pacific/Kiritimati");
      await waitForRouterIdle(page, pathname);
      await page.waitForTimeout(SETTLE_MS);

      expect(hydrationErrors).toEqual([]);
    },
  );
});

describe("서버 렌더 뒤 바뀐 시간대 쿠키(브라우저, 0208)", () => {
  it.for([
    { name: "Dashboard", path: dashboardPath, pathname: "/", drawsDoneLink: true },
    { name: "Stats", path: statsPath, pathname: "/stats", drawsDoneLink: false },
    { name: "Runs", path: runsPath, pathname: "/runs", drawsDoneLink: false },
  ])(
    "$name는 서버가 정한 시간대로 hydration해 서버 렌더와 같은 개수를 그린다",
    async ({ path, pathname, drawsDoneLink }, context) => {
      const { page } = await newPage(context, { stream: "blocked" });
      await page.addInitScript((cookie) => {
        document.cookie = cookie;
      }, `tz=${SEOUL}; Path=/`);
      const hydrationErrors: string[] = [];
      page.on("pageerror", (error) => {
        if (/hydrat/i.test(error.message)) hydrationErrors.push(error.message);
      });
      page.on("console", (message) => {
        if (message.type() === "error" && /hydrat/i.test(message.text()))
          hydrationErrors.push(message.text());
      });

      const response = await page.goto(path);
      const serverDoneLink = doneLinkIn((await response?.text()) ?? "");
      await waitForRouterIdle(page, pathname);
      await page.waitForTimeout(SETTLE_MS);

      expect(hydrationErrors).toEqual([]);
      expect(serverDoneLink !== null).toBe(drawsDoneLink);
      expect(doneLinkIn(await page.content())).toBe(serverDoneLink);
    },
  );
});

describe("오래 떠났다 돌아오기(브라우저, 0126)", () => {
  it.for([
    { name: "Dashboard", path: dashboardPath, pathname: "/", away: "runs", back: "dashboard" },
    { name: "Stats", path: statsPath, pathname: "/stats", away: "runs", back: "stats" },
  ] as const)(
    "query 캐시가 지워질 만큼(5분 넘게) 떠났다 돌아와도 $name를 빈 화면 없이 그린다",
    async ({ path, pathname, away, back }, context) => {
      const { page } = await newPage(context, { fakeClock: true });
      await watchForBlankScreen(page);
      await page.goto(path);
      await waitForRouterIdle(page, pathname);

      await railLink(page, away).click();
      await waitForRouterIdle(page, "/runs");
      await page.mouse.move(0, 0);
      await page.clock.fastForward(QUERY_GC_TIME_MS + 60_000);
      await railLink(page, back).click();
      await waitForRouterIdle(page, pathname);

      expect(await blankScreenSeen(page)).toBe(false);
    },
  );
});

function railLink(page: Page, screen: "dashboard" | "runs" | "stats"): Locator {
  return page
    .getByRole("navigation", { name: shell.nav.label })
    .getByRole("link", { name: new RegExp(`^${shell.nav[screen]}(,|$)`) });
}

async function watchForBlankScreen(page: Page): Promise<void> {
  await page.addInitScript(() => {
    document.addEventListener("DOMContentLoaded", () => {
      let drawn = document.querySelector("h1") !== null;
      new MutationObserver(() => {
        const headed = document.querySelector("h1") !== null;
        if (headed) drawn = true;
        else if (drawn) Reflect.set(window, "__blankScreenSeen", true);
      }).observe(document.body, { childList: true, subtree: true });
    });
  });
}

async function blankScreenSeen(page: Page): Promise<boolean> {
  return page.evaluate(() => Reflect.get(window, "__blankScreenSeen") === true);
}

function doneLinkIn(html: string): string | null {
  const label = fill(home.board.doneLink, { column: home.column.done, count: "(\\d+)" });
  return new RegExp(label).exec(html)?.[0] ?? null;
}
