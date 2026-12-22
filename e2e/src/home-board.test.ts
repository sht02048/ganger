import { toQuestionId, toTicketKey } from "@ganger/core";
import { changeRunState, recordRunQuestions } from "@ganger/db";
import type { Locator, Page } from "playwright-core";
import { describe, expect, it } from "vitest";
import home from "../../apps/web/messages/ko/home.json" with { type: "json" };
import questionJson from "../../apps/web/messages/ko/question.json" with { type: "json" };
import shellJson from "../../apps/web/messages/ko/shell.json" with { type: "json" };
import { workspaceId } from "./browser/fixtures.js";
import {
  opsKey,
  db,
  baseUrl,
  browser,
  context,
  page,
  runIds,
  settledKeys,
  doneHeadLink,
  startRun,
  ok,
  card,
  cardButton,
  openHome,
  focusedSoon,
  hydrated,
  setUpHome,
} from "./home-world.js";

setUpHome();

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

describe("Dashboard 칸반 배치(브라우저, 0100)", () => {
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
