import { HIDDEN_TITLE_BAR, TITLE_BAR_COOKIE } from "@ganger/app/shell/window-chrome";
import { teamStatusSummary, toTicketKey } from "@ganger/core";
import type { RunId } from "@ganger/core";
import { fakeTeamSituation } from "@ganger/core/testing";
import type { FakeTeamSituation } from "@ganger/core/testing";
import { changeRunState, recordTeamStatus } from "@ganger/db";
import type { Page } from "playwright-core";
import { afterEach, describe, expect, it } from "vitest";
import run from "../../apps/web/messages/ko/run.json" with { type: "json" };
import team from "../../apps/web/messages/ko/team.json" with { type: "json" };
import { EXTRA_TEAM_POSTS, workspaceId } from "./browser/fixtures.js";
import { db, hydrated, ok, page, setUpHome, startSwarmRun } from "./home-world.js";

const WIDE = { width: 1440, height: 900 };
const NARROW = { width: 390, height: 844 };
const PANE = "#rd-pane";

setUpHome();

afterEach(() => {
  delete process.env[EXTRA_TEAM_POSTS];
});

function startTeam(key: string, situation: FakeTeamSituation = "working"): RunId {
  const id = startSwarmRun(toTicketKey(key));
  const now = new Date();
  const { status } = fakeTeamSituation(situation, now);
  recordTeamStatus(db, id, {
    status: teamStatusSummary(status),
    report: status.report,
    readAt: now,
  });
  return id;
}

async function openRun(target: Page, id: RunId, hash = ""): Promise<void> {
  await target.goto(`/runs/${id}?ws=${workspaceId}${hash}`);
  await hydrated(target);
  await target.locator("[data-post]").first().waitFor({ state: "attached" });
}

const boardScroller = (target: Page) => target.locator("[data-board-scroller]");

function topPost(target: Page): Promise<{ seq: string | null; offset: number }> {
  return boardScroller(target).evaluate((scroller) => {
    const top = scroller.getBoundingClientRect().top;
    const first = [...scroller.querySelectorAll("[data-post]")].find(
      (post) => post.getBoundingClientRect().bottom > top + 1,
    );
    return {
      seq: first?.getAttribute("data-post") ?? null,
      offset: Math.round((first?.getBoundingClientRect().top ?? 0) - top),
    };
  });
}

const fitsWidth = (target: Page) =>
  target.evaluate(
    () =>
      document.documentElement.scrollWidth <= window.innerWidth &&
      [...document.querySelectorAll("main, main *")].every(
        (node) =>
          node.closest("svg") !== null ||
          node.getBoundingClientRect().right <= window.innerWidth + 1,
      ),
  );

const toggle = (target: Page, name: string) =>
  target.getByRole("button", { name, exact: true }).and(target.locator("[aria-controls]"));

describe("스웜 팀 런 상세(브라우저, MIN-264)", () => {
  it("1440px에서 게시판과 팀 칸을 나란히 두고, 접고 펴도 맨 위 글이 그 자리에 있다", async () => {
    process.env[EXTRA_TEAM_POSTS] = "40";
    await page.setViewportSize(WIDE);
    await openRun(page, startTeam("ACME-401"));
    await page.locator(PANE).getByText(run.team.moments.title).waitFor();
    expect(await fitsWidth(page)).toBe(true);
    for (const fraction of [0.4, 1]) {
      await boardScroller(page).evaluate((node, at) => {
        node.scrollTop = (node.scrollHeight - node.clientHeight) * at;
      }, fraction);
      await page.waitForTimeout(100);
      const before = await topPost(page);
      const width = await boardScroller(page).evaluate((node) => node.clientWidth);
      await toggle(page, run.team.pane.close).click();
      await expect.poll(() => page.locator(PANE).isVisible()).toBe(false);
      expect(await boardScroller(page).evaluate((node) => node.clientWidth)).toBeGreaterThan(width);
      const collapsed = await topPost(page);
      expect(collapsed.seq).toBe(before.seq);
      expect(Math.abs(collapsed.offset - before.offset)).toBeLessThanOrEqual(1);
      await toggle(page, run.team.pane.open).click();
      await page.locator(PANE).waitFor();
      const opened = await topPost(page);
      expect(opened.seq).toBe(before.seq);
      expect(Math.abs(opened.offset - before.offset)).toBeLessThanOrEqual(1);
    }
    await expect.poll(() => page.locator("[data-leaving-pane]").count()).toBe(0);
  });

  it("읽는 중에 새 글이 오면 자리를 지키고, 새 글 버튼으로 맨 아래에 간다", async () => {
    process.env[EXTRA_TEAM_POSTS] = "40";
    await page.setViewportSize(WIDE);
    await openRun(page, startTeam("ACME-402"));
    await boardScroller(page).evaluate((node) => {
      node.scrollTop = node.scrollHeight / 3;
    });
    await page.waitForTimeout(100);
    const before = await topPost(page);
    process.env[EXTRA_TEAM_POSTS] = "43";
    const jump = page.getByRole("button", { name: run.team.board.jump });
    await jump.waitFor();
    expect(await topPost(page)).toEqual(before);
    await jump.click();
    await expect
      .poll(
        () =>
          boardScroller(page).evaluate(
            (node) => node.scrollHeight - node.scrollTop - node.clientHeight,
          ),
        { timeout: 5_000 },
      )
      .toBeLessThan(2);
    await jump.waitFor({ state: "hidden" });
  });

  it("칸을 빠르게 접고 펴도 누른 대로 끝나고, 움직임 줄이기에서는 움직이지 않는다", async () => {
    await page.setViewportSize(WIDE);
    await openRun(page, startTeam("ACME-403"));
    const button = page.locator(`[aria-controls="rd-pane"]`);
    for (let press = 0; press < 5; press += 1) await button.click({ delay: 0 });
    expect(await button.getAttribute("aria-expanded")).toBe("false");
    await expect.poll(() => page.locator("[data-leaving-pane]").count()).toBe(0);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await button.click();
    const moving = () => page.locator(PANE).evaluate((pane) => pane.getAnimations().length);
    expect(await moving()).toBe(0);
    await button.click();
    expect(await page.locator("[data-leaving-pane]").count()).toBe(0);
  });

  it("지도에서 에이전트를 누르면 접힌 칸이 그 에이전트 정보로 열린다", async () => {
    await page.setViewportSize(WIDE);
    await openRun(page, startTeam("ACME-404"));
    await toggle(page, run.team.pane.close).click();
    await page.getByRole("tab", { name: run.team.tabs.board }).focus();
    await page.keyboard.press("ArrowRight");
    await page.locator('[data-map-agent="reader"]').click();
    await page.locator('[data-agent-info="reader"]').waitFor();
    expect(await page.locator("[data-team-link]").count()).toBeGreaterThan(0);
  });

  it("Dashboard 시트에서 에이전트의 글을 열면 그 에이전트가 골라져 있다", async () => {
    await page.setViewportSize(WIDE);
    const id = startTeam("ACME-405");
    await page.goto(`/?ws=${workspaceId}&run=${id}`);
    await hydrated(page);
    const sheet = page.getByRole("dialog");
    await sheet.getByRole("button", { name: /^reader/ }).click();
    await sheet.getByRole("link", { name: team.agentPosts.replace("{name}", "reader") }).click();
    await page.waitForURL((url) => url.pathname === `/runs/${id}`);
    await page.locator('[data-agent-info="reader"]').waitFor();
    expect(await page.locator('[data-side-row="reader"]').getAttribute("aria-pressed")).toBe(
      "true",
    );
  });

  it("390px에서 가로로 넘치지 않고 정보 탭 맨 아래에 런 멈추기가 있다", async () => {
    await page.setViewportSize(NARROW);
    await openRun(page, startTeam("ACME-406"));
    expect(await fitsWidth(page)).toBe(true);
    const stop = page.getByRole("button", { name: run.stop.trigger });
    expect(await stop.count()).toBe(0);
    expect(await page.locator('[aria-controls="rd-pane"]').isVisible()).toBe(false);
    await page.getByRole("button", { name: run.team.stacked.info, exact: true }).click();
    expect(
      await page.locator(PANE).evaluate((pane) => pane.scrollHeight - pane.clientHeight),
    ).toBeLessThan(2);
    await stop.scrollIntoViewIfNeeded();
    const box = await stop.boundingBox();
    expect(box?.height).toBe(44);
    const main = await page.locator("main").boundingBox();
    expect(box?.width).toBe((main?.width ?? 0) - 32);
    expect(await fitsWidth(page)).toBe(true);
    const lastSide = await page.locator("[data-team-side]").boundingBox();
    expect(box?.y).toBeGreaterThan((lastSide?.y ?? 0) + (lastSide?.height ?? 0) - 1);
  });

  it("390px에서는 앱 레일이 비켜 게시판이 화면 폭을 거의 다 쓴다", async () => {
    await page.setViewportSize(NARROW);
    await openRun(page, startTeam("ACME-409"));
    const board = await page.locator("[data-board-scroller]").boundingBox();
    expect(board?.width ?? 0).toBeGreaterThanOrEqual(NARROW.width - 32);
    expect(await fitsWidth(page)).toBe(true);
    expect(await page.locator("aside").first().isVisible()).toBe(false);

    await page.setViewportSize(WIDE);
    expect(await page.locator("aside").first().isVisible()).toBe(true);
  });

  it("제목 표시줄을 숨긴 데스크톱 창은 740px에서도 레일을 남겨 창 버튼이 뒤로 링크를 덮지 않는다", async () => {
    await page.setViewportSize({ width: 740, height: 844 });
    const id = startTeam("ACME-410");
    await openRun(page, id);
    expect(await page.locator("aside").first().isVisible()).toBe(false);
    await page
      .context()
      .addCookies([
        { name: TITLE_BAR_COOKIE, value: HIDDEN_TITLE_BAR, url: new URL(page.url()).origin },
      ]);
    try {
      await openRun(page, id);
      const controls = await page.locator("[data-window-controls]").boundingBox();
      const first = await page.locator("main header a").first().boundingBox();
      expect(controls?.width ?? 0).toBeGreaterThan(0);
      expect(first?.x ?? 0).toBeGreaterThanOrEqual((controls?.x ?? 0) + (controls?.width ?? 0));
      expect(await fitsWidth(page)).toBe(true);
    } finally {
      await page.context().clearCookies({ name: TITLE_BAR_COOKIE });
    }
  });

  it("390px에서 고르면서 누른 버튼이 가려져도 포커스는 보이는 곳에 남는다", async () => {
    await page.setViewportSize(NARROW);
    await openRun(page, startTeam("ACME-408"));
    const focused = () =>
      page.evaluate(() => {
        const element = document.activeElement;
        return element instanceof HTMLElement && element.checkVisibility()
          ? (element.dataset["sideRow"] ?? element.getAttribute("role"))
          : null;
      });
    await page.getByRole("tab", { name: run.team.tabs.map }).click();
    await page.locator('[data-map-agent="reader"]').focus();
    await page.keyboard.press("Enter");
    await expect.poll(focused).toBe("reader");
    await page.locator('[data-team-side] [data-side-row="#review"]').focus();
    await page.keyboard.press("Enter");
    await expect.poll(focused).toBe("region");
  });

  it("끝난 팀에는 런 멈추기가 없고 결과 보고가 있다", async () => {
    await page.setViewportSize(WIDE);
    const id = startTeam("ACME-407", "finished");
    ok(changeRunState(db, id, { to: "ended", agentResult: "reported-success", prState: "none" }));
    await openRun(page, id);
    await page.locator(PANE).getByText(team.report.title).first().waitFor();
    expect(await page.getByRole("button", { name: run.stop.trigger }).count()).toBe(0);
  });
});
