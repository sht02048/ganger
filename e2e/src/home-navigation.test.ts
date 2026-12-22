import { toQuestionId, toTicketKey } from "@ganger/core";
import {
  changeRunState,
  completeRunControlRequest,
  listPendingRunControlRequests,
  recordRunQuestions,
} from "@ganger/db";
import type { Locator, Page } from "playwright-core";
import { describe, expect, it } from "vitest";
import home from "../../apps/web/messages/ko/home.json" with { type: "json" };
import questionJson from "../../apps/web/messages/ko/question.json" with { type: "json" };
import runJson from "../../apps/web/messages/ko/run.json" with { type: "json" };
import { workspaceId } from "./browser/fixtures.js";
import {
  db,
  context,
  page,
  runIds,
  settledKeys,
  refetchScreen,
  startRun,
  ok,
  card,
  cardButton,
  openRun,
  boxOf,
  settledPanel,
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
