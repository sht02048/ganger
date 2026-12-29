import { toTicketKey, toPullRequestId } from "@ganger/core";
import { updateRunRecords } from "@ganger/db";
import type { Locator } from "playwright-core";
import { describe, expect, it } from "vitest";
import tickets from "../../apps/web/messages/ko/tickets.json" with { type: "json" };
import { workspaceId } from "./browser/fixtures.js";
import {
  trackerReadLimit,
  db,
  page,
  tracker,
  ticketUrl,
  assignQueued,
  endCanceled,
  fill,
  focused,
  hydrated,
  setUpTickets,
} from "./tickets-world.js";

setUpTickets();

describe("Tickets 목록 규모(브라우저, 0054)", () => {
  it("1000행 목록에서 화면에 보이는 행 근처만 그리고, 잘린 트래커 프로젝트를 알린다", async () => {
    await page.goto(`/tickets?ws=${workspaceId}`);
    await hydrated(page);
    await page.getByText(truncatedNotice("Web", "1,000"), { exact: true }).waitFor();
    const allTab = page.getByRole("tab", { name: tickets.filter.all });
    expect(await allTab.textContent()).toContain(String(trackerReadLimit));

    const list = page.getByRole("list", { name: tickets.listLabel });
    const options = list.getByRole("listitem");
    await options.first().waitFor();
    const viewportHeight = page.viewportSize()?.height ?? 0;
    const rowPitch = 54;
    const visibleRows = Math.ceil(viewportHeight / rowPitch);
    const mostRenderedRows = visibleRows + 2 * 6 + 1;
    await expect.poll(() => options.count()).toBeLessThanOrEqual(mostRenderedRows);
    expect(await options.count()).toBeGreaterThanOrEqual(5);
    await options.first().hover();
    await page.mouse.wheel(0, trackerReadLimit * rowPitch);
    await list
      .getByRole("button", { name: `ACME-${trackerReadLimit} Ticket number ${trackerReadLimit}` })
      .waitFor();
    expect(await options.count()).toBeLessThanOrEqual(mostRenderedRows);
    expect(await list.getByRole("button", { name: `ACME-${trackerReadLimit + 1} ` }).count()).toBe(
      0,
    );
  });

  it("화살표로 그리지 않은 행까지 옮겨 갈 수 있다", async () => {
    await page.goto(`/tickets?ws=${workspaceId}`);
    await hydrated(page);
    const list = page.getByRole("list", { name: tickets.listLabel });
    await list.getByRole("button", { name: "ACME-1 Ticket number 1", exact: true }).click();
    for (let i = 0; i < 40; i += 1) {
      await page.keyboard.press("ArrowDown");
      await page.waitForTimeout(50);
    }
    await expect
      .poll(() => page.locator(":focus").getAttribute("data-issue-select"))
      .not.toBeNull();
    await expect.poll(focused).toBe("Ticket number 41");
  });
});

describe("Tickets 머리·필터·검색(브라우저, 0070)", () => {
  it("필터를 고르면 주소에 남고 그 필터의 티켓만 보인다", async () => {
    await page.goto(`/tickets?ws=${workspaceId}`);
    await hydrated(page);
    const tab = page.getByRole("tab", { name: tickets.filter.done });
    expect(await tab.textContent()).toBe(`${tickets.filter.done}0`);
    await tab.click();
    await expect.poll(() => new URL(page.url()).searchParams.get("f")).toBe("done");
    await page.getByText(tickets.empty, { exact: true }).waitFor();
    await page.getByRole("tab", { name: tickets.filter.assignable }).click();
    await page
      .getByRole("list", { name: tickets.listLabel })
      .getByRole("listitem")
      .first()
      .waitFor();
  });

  it("키나 제목으로 찾으면 맞는 티켓만 남는다", async () => {
    await page.goto(`/tickets?ws=${workspaceId}`);
    await hydrated(page);
    const search = page.getByRole("searchbox", { name: tickets.search.label });
    await search.fill("number 1000");
    const options = page.getByRole("list", { name: tickets.listLabel }).getByRole("listitem");
    await expect.poll(() => options.count()).toBe(1);
    expect(await options.first().textContent()).toContain("ACME-1000Ticket number 1000");
    await search.fill("acme-99");
    await expect.poll(() => options.count()).toBe(11);
    await search.fill("없는 티켓");
    await page.getByText(fill(tickets.noMatch, { query: "없는 티켓" }), { exact: true }).waitFor();
  });
});

describe("Tickets 목록의 PR 번호 링크(브라우저, 0184)", () => {
  it("링크는 새 탭으로 열고 고른 티켓을 바꾸지 않는다", async () => {
    const key = toTicketKey("ACME-7");
    const selectedKey = toTicketKey("ACME-8");
    const id = assignQueued(key);
    endCanceled(id, new Date());
    const prUrl = "https://code.example.com/acme/web/pull/138";
    updateRunRecords(db, id, {
      pullRequest: {
        id: toPullRequestId("138"),
        displayId: "#138",
        url: prUrl,
        ci: "success",
        checkedAt: new Date(),
        signals: null,
      },
    });
    await page
      .context()
      .route("https://code.example.com/**", (route) =>
        route.fulfill({ contentType: "text/html", body: "<title>PR</title>" }),
      );
    await page.goto(ticketUrl(selectedKey));
    await hydrated(page);
    const before = new URL(page.url()).searchParams.get("sel");

    const row = page
      .getByRole("list", { name: tickets.listLabel })
      .getByRole("listitem")
      .filter({ hasText: /ACME-7(?!\d)/ });
    const link = row.getByRole("link", { name: "PR #138" });
    const [opened] = await Promise.all([page.context().waitForEvent("page"), link.click()]);
    await opened.waitForLoadState();
    expect(opened.url()).toBe(prUrl);
    await opened.close();
    expect(new URL(page.url()).searchParams.get("sel")).toBe(before);
  });
});

describe("Tickets 패널의 런 목록(브라우저, GAN-173)", () => {
  it("런 기록이 있는 티켓을 고르면 패널 런 구역에 그 런들이 보인다(C4)", async () => {
    const key = toTicketKey("ACME-9");
    const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000);
    for (const minutes of [30, 20]) {
      endCanceled(assignQueued(key, minutesAgo(minutes)), minutesAgo(minutes - 5));
    }
    assignQueued(key, minutesAgo(1));
    await page.goto(`/tickets?ws=${workspaceId}&f=in-progress`);
    await hydrated(page);
    await page
      .getByRole("list", { name: tickets.listLabel })
      .getByRole("button", { name: "ACME-9 Ticket number 9", exact: true })
      .click();
    const runs = page
      .getByRole("region", { name: tickets.panel.label })
      .getByRole("region", { name: tickets.panel.runs, exact: true });
    await expect.poll(() => runs.getByRole("listitem").count()).toBe(3);
    expect(await runs.getByRole("listitem").first().textContent()).toContain("Queued");
    expect(await runs.getByRole("listitem").filter({ hasText: "Canceled" }).count()).toBe(2);
  });
});

describe("Tickets 툴바·키보드·할당 뒤(브라우저, GAN-124)", () => {
  const filters = ["all", "assignable", "todo", "in-progress", "done"] as const;
  const panelLabel = tickets.panel.label;

  async function box(target: Locator): Promise<{ x: number; y: number; w: number; h: number }> {
    const found = await target.boundingBox();
    if (found === null) throw new Error("no box");
    return { x: found.x, y: found.y, w: found.width, h: found.height };
  }

  it("툴바 조작 높이가 하나이고, 검색 칸은 보기 전환에 붙어 탭 숫자와 함께 움직이지 않으며, 열 머리 높이는 탭마다 같다(D3·D4·D5)", async () => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`/tickets?ws=${workspaceId}`);
    await hydrated(page);
    const tabs = page.getByRole("tablist", { name: tickets.filter.label });
    const search = page.getByRole("searchbox", { name: tickets.search.label });
    const viewGroup = page.getByRole("group", { name: tickets.view.label });
    const reread = page.getByRole("button", { name: tickets.reread.action });
    const controls = [
      tabs,
      search,
      viewGroup.getByRole("button").first(),
      viewGroup.getByRole("button").last(),
      reread,
    ];
    const heights = await Promise.all(controls.map(async (c) => Math.round((await box(c)).h)));
    expect(new Set(heights)).toEqual(new Set([heights[0]]));

    const searchBox = await box(search);
    const groupBox = await box(viewGroup);
    expect(groupBox.x - (searchBox.x + searchBox.w)).toBeGreaterThanOrEqual(0);
    expect(groupBox.x - (searchBox.x + searchBox.w)).toBeLessThanOrEqual(8);
    expect(Math.round(groupBox.y + groupBox.h / 2)).toBe(Math.round(searchBox.y + searchBox.h / 2));

    const head = page.getByText(tickets.columns.key, { exact: true }).first().locator("xpath=..");
    const headHeights: number[] = [];
    for (const filter of filters) {
      await page.getByRole("tab", { name: tickets.filter[filter] }).click();
      await expect.poll(() => new URL(page.url()).searchParams.get("f") ?? "all").toBe(filter);
      await page.waitForLoadState("networkidle");
      headHeights.push(Math.round((await box(head)).h));
    }
    expect(new Set(headHeights)).toEqual(new Set([30]));

    await page.getByRole("tab", { name: tickets.filter.all }).click();
    await page.setViewportSize({ width: 1440, height: 800 });
    const searchX = (await box(search)).x;
    await search.fill("number 1000");
    await expect
      .poll(() => page.getByRole("tab", { name: tickets.filter.all }).textContent())
      .toBe(`${tickets.filter.all}1`);
    expect((await box(search)).x).toBe(searchX);
    await search.fill("");

    const lineOf = async () => {
      const tabsBox = await box(tabs);
      const searchBox = await box(search);
      const groupBox = await box(viewGroup);
      const center = (target: { y: number; h: number }) => Math.round(target.y + target.h / 2);
      return {
        tabsFirst: tabsBox.y <= searchBox.y,
        sameLine: center(searchBox) === center(tabsBox),
        searchByGroup: center(groupBox) === center(searchBox),
        searchWidth: Math.round(searchBox.w),
      };
    };

    await page.setViewportSize({ width: 1100, height: 800 });
    const crowded = await lineOf();
    expect(crowded.tabsFirst).toBe(true);
    expect(crowded.searchByGroup).toBe(true);
    expect(crowded.searchWidth).toBeGreaterThanOrEqual(160);

    await search.fill("number 10");
    await expect
      .poll(() => page.getByRole("tab", { name: tickets.filter.all }).textContent())
      .toBe(`${tickets.filter.all}12`);
    await expect.poll(lineOf).toMatchObject({ tabsFirst: true, searchByGroup: true });
    expect((await lineOf()).searchWidth).toBeGreaterThanOrEqual(160);
    expect((await lineOf()).sameLine).toBe(crowded.sameLine);
    await search.fill("");

    await page.setViewportSize({ width: 900, height: 800 });
    expect(Math.round((await box(viewGroup)).y + 16)).toBe(
      Math.round((await box(search)).y + (await box(search)).h / 2),
    );
    expect((await lineOf()).tabsFirst).toBe(true);
  });

  it("행 안 PR 링크·버튼은 Tab 정지가 아니고 방향키로 들어가며, Tab 한 번에 패널로 간다(D10)", async () => {
    const key = toTicketKey("ACME-60");
    const id = assignQueued(key);
    endCanceled(id, new Date());
    updateRunRecords(db, id, {
      pullRequest: {
        id: toPullRequestId("160"),
        displayId: "#160",
        url: "https://code.example.com/acme/web/pull/160",
        ci: "success",
        checkedAt: new Date(),
        signals: null,
      },
    });
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(ticketUrl(key));
    await hydrated(page);
    const row = page
      .getByRole("list", { name: tickets.listLabel })
      .getByRole("listitem")
      .filter({ hasText: /ACME-60(?!\d)/ });
    const select = row.getByRole("button", { name: "ACME-60 Ticket number 60", exact: true });
    const link = row.getByRole("link", { name: "PR #160" });
    const action = row.getByRole("button", { name: tickets.row.newRun });
    const isFocused = (target: Locator) =>
      target.evaluate((node) => node === document.activeElement);
    expect(await link.getAttribute("tabindex")).toBe("-1");
    expect(await action.getAttribute("tabindex")).toBe("-1");

    await select.focus();
    await page.keyboard.press("ArrowRight");
    expect(await isFocused(link)).toBe(true);
    await page.keyboard.press("ArrowRight");
    expect(await isFocused(action)).toBe(true);
    await page.keyboard.press("ArrowLeft");
    expect(await isFocused(link)).toBe(true);
    await page.keyboard.press("ArrowLeft");
    expect(await isFocused(select)).toBe(true);

    await page.keyboard.press("Tab");
    expect(
      await page.evaluate(
        (label) => document.activeElement?.closest(`section[aria-label="${label}"]`) !== null,
        panelLabel,
      ),
    ).toBe(true);

    await select.focus();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowDown");
    await expect.poll(() => new URL(page.url()).searchParams.get("sel")).not.toContain("ACME-60");
    expect(
      await page.evaluate(() => document.activeElement?.hasAttribute("data-issue-select")),
    ).toBe(true);
  });

  it("상위 이슈 펼침 버튼은 보이는 크기를 두고 누르는 영역이 32px 이상이다(D13)", async () => {
    const childKey = toTicketKey("ACME-701");
    const child = tracker.tickets.get(childKey);
    if (child === undefined) throw new Error("no ACME-701");
    tracker.tickets.set(childKey, {
      ...child,
      ancestors: [
        {
          id: "issue-700",
          key: toTicketKey("ACME-700"),
          title: "Ticket number 700",
          url: "https://tracker.example.com/ACME-700",
          state: { name: "Todo", category: "unstarted" },
        },
      ],
    });
    try {
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.goto(`/tickets?ws=${workspaceId}&f=assignable`);
      await hydrated(page);
      await page.getByRole("button", { name: tickets.reread.action }).click();
      const toggle = page
        .getByRole("list", { name: tickets.listLabel })
        .getByRole("button", { name: fill(tickets.group.collapse, { key: "ACME-700" }) });
      await toggle.waitFor();
      const area = await toggle.evaluate((node) => {
        const before = getComputedStyle(node, "::before");
        const own = node.getBoundingClientRect();
        return {
          visible: Math.round(own.width),
          width: Number.parseFloat(before.width),
          height: Number.parseFloat(before.height),
        };
      });
      expect(area.visible).toBe(20);
      expect(area.width).toBeGreaterThanOrEqual(32);
      expect(area.height).toBeGreaterThanOrEqual(32);
      expect(await toggle.getAttribute("tabindex")).toBe("-1");
    } finally {
      tracker.tickets.set(childKey, child);
    }
  });

  it("검색 0건이면 검색어 지우기와 패널 고르기 안내를 보이고, 검색어는 주소에 남는다(D9)", async () => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`/tickets?ws=${workspaceId}`);
    await hydrated(page);
    const search = page.getByRole("searchbox", { name: tickets.search.label });
    await search.fill("없는 티켓");
    await expect.poll(() => new URL(page.url()).searchParams.get("q")).toBe("없는 티켓");
    expect(await page.getByRole("tab", { name: tickets.filter.all }).textContent()).toBe(
      `${tickets.filter.all}0`,
    );
    const empty = page.locator("[data-panel-empty]");
    await empty.waitFor();
    const emptyStart = await box(empty);
    await page.reload();
    await hydrated(page);
    expect(await search.inputValue()).toBe("없는 티켓");
    await page.getByRole("button", { name: tickets.search.clear }).click();
    expect(await search.inputValue()).toBe("");
    await expect.poll(() => new URL(page.url()).searchParams.get("q")).toBeNull();
    const panelStart = await box(
      page.getByRole("region", { name: panelLabel }).locator(":scope > div > :first-child"),
    );
    expect({ x: emptyStart.x, y: emptyStart.y }).toEqual({ x: panelStart.x, y: panelStart.y });
  });

  it("1100px 에서 검색 칸이 160px 이상이라 placeholder 가 잘리지 않고, 1440·900px 배치는 GAN-139 와 같다(GAN-146 S4)", async () => {
    await page.setViewportSize({ width: 1440, height: 800 });
    await page.goto(`/tickets?ws=${workspaceId}`);
    await hydrated(page);
    const tabs = page.getByRole("tablist", { name: tickets.filter.label });
    const search = page.getByRole("searchbox", { name: tickets.search.label });
    const layoutAt = async (width: number) => {
      await page.setViewportSize({ width, height: 800 });
      await expect.poll(async () => Math.round((await box(search)).w)).toBeGreaterThan(0);
      const tabsBox = await box(tabs);
      const searchBox = await box(search);
      const placeholderFits = await search.evaluate((input) => {
        if (!(input instanceof HTMLInputElement)) return false;
        const style = getComputedStyle(input);
        const context = document.createElement("canvas").getContext("2d");
        if (context === null) return false;
        context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
        const room =
          input.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
        return context.measureText(input.placeholder).width <= room;
      });
      return {
        sameLine:
          Math.round(tabsBox.y + tabsBox.h / 2) === Math.round(searchBox.y + searchBox.h / 2),
        width: Math.round(searchBox.w),
        placeholderFits,
      };
    };
    expect(await layoutAt(1440)).toEqual({ sameLine: true, width: 216, placeholderFits: true });
    const narrow = await layoutAt(900);
    expect(narrow).toMatchObject({ sameLine: true, placeholderFits: true });
    expect(narrow.width).toBeGreaterThanOrEqual(160);
    const middle = await layoutAt(1100);
    expect(middle.placeholderFits).toBe(true);
    expect(middle.width).toBeGreaterThanOrEqual(160);
  });

  it("주소에 sel 이 없으면 자동으로 고른 첫 티켓을 replace 로 sel 에 적고, 탭을 바꿔도 화면과 주소가 같은 티켓을 말한다(GAN-146 S10)", async () => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`/tickets?ws=${workspaceId}`);
    await hydrated(page);
    const historyLength = await page.evaluate(() => history.length);
    const sel = () => new URL(page.url()).searchParams.get("sel");
    const panel = page.getByRole("region", { name: panelLabel });
    const shownMatchesAddress = async () => {
      const id = sel();
      if (id === null) return false;
      const title = (await panel.getByRole("heading").first().textContent()) ?? "";
      const rowText = await page.evaluate(
        (key) =>
          [...document.querySelectorAll<HTMLElement>("[data-row-key]")].find(
            (row) => JSON.stringify(row.dataset["rowKey"]) === key,
          )?.textContent ?? "",
        id,
      );
      return title !== "" && rowText.includes(title);
    };
    await expect.poll(sel).not.toBeNull();
    await expect.poll(shownMatchesAddress).toBe(true);
    expect(await page.evaluate(() => history.length)).toBe(historyLength);

    await page.getByRole("tab", { name: tickets.filter.assignable }).click();
    await expect.poll(() => new URL(page.url()).searchParams.get("f")).toBe("assignable");
    await expect.poll(shownMatchesAddress).toBe(true);
    expect(await page.evaluate(() => history.length)).toBe(historyLength);
  });

  it("할당하면 토스트에 진행 중에서 보기가 있고, 목록에서 빠진 티켓의 패널은 빈 안내로 바뀐다(D6)", async () => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`${ticketUrl(toTicketKey("ACME-61"))}&f=assignable`);
    await hydrated(page);
    const panel = page.getByRole("region", { name: panelLabel });
    await panel.getByRole("button", { name: tickets.panel.assign }).click();
    const dialog = page.getByRole("dialog", {
      name: fill(tickets.assign.title, { key: "ACME-61" }),
    });
    await dialog.getByRole("button", { name: tickets.assign.submit }).click();
    const showInProgress = page.getByRole("button", { name: tickets.assign.showInProgress });
    await showInProgress.waitFor();
    await page.getByText(tickets.panel.empty, { exact: true }).waitFor();
    await expect.poll(() => new URL(page.url()).searchParams.get("sel")).toBeNull();
    expect(await page.getByText(tickets.panel.empty, { exact: true }).isVisible()).toBe(true);

    await page.getByRole("tab", { name: tickets.filter.assignable }).focus();
    await showInProgress.click();
    await expect.poll(() => new URL(page.url()).searchParams.get("f")).toBe("in-progress");
    await panel.getByRole("heading", { name: "Ticket number 61" }).waitFor();
    await expect
      .poll(() =>
        page.evaluate(() => {
          const active = document.activeElement;
          return {
            row: active?.closest("[data-row-key]")?.textContent?.includes("ACME-61") ?? false,
            select: active?.hasAttribute("data-issue-select") ?? false,
            tab: active?.getAttribute("role") === "tab",
          };
        }),
      )
      .toEqual({ row: true, select: true, tab: false });
  });
});

function truncatedNotice(project: string, count: string): string {
  return tickets.truncated.replace("{project}", project).replace("{limit, number}", count);
}
