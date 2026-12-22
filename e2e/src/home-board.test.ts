import { toQuestionId, toTicketKey } from "@ganger/core";
import { changeRunState, listRunQuestions, recordRunQuestions } from "@ganger/db";
import type { Page } from "playwright-core";
import { describe, expect, it } from "vitest";
import home from "../../apps/web/messages/ko/home.json" with { type: "json" };
import questionJson from "../../apps/web/messages/ko/question.json" with { type: "json" };
import runJson from "../../apps/web/messages/ko/run.json" with { type: "json" };
import shellJson from "../../apps/web/messages/ko/shell.json" with { type: "json" };
import tickets from "../../apps/web/messages/ko/tickets.json" with { type: "json" };
import { workspaceId } from "./browser/fixtures.js";
import {
  opsKey,
  db,
  baseUrl,
  browser,
  page,
  runIds,
  longChoice,
  refetchScreen,
  longCommitHeadline,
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
