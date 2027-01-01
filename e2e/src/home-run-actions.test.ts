import { toPermissionRequestId, toQuestionId, toTicketKey } from "@ganger/core";
import type { RunId } from "@ganger/core";
import {
  changeRunState,
  completeRunControlRequest,
  listPendingCancelRequests,
  listPendingRunControlRequests,
  recordPermissionWaits,
  recordRunQuestions,
} from "@ganger/db";
import type { Locator, Page } from "playwright-core";
import { describe, expect, it } from "vitest";
import domain from "../../apps/web/messages/ko/domain.json" with { type: "json" };
import home from "../../apps/web/messages/ko/home.json" with { type: "json" };
import questionJson from "../../apps/web/messages/ko/question.json" with { type: "json" };
import runJson from "../../apps/web/messages/ko/run.json" with { type: "json" };
import runsJson from "../../apps/web/messages/ko/runs.json" with { type: "json" };
import { trackerProject, workspaceId } from "./browser/fixtures.js";
import {
  db,
  baseUrl,
  browser,
  page,
  runIds,
  doneHeadLink,
  startRun,
  startSwarmRun,
  ok,
  card,
  cardButton,
  openHome,
  focusedSoon,
  hydrated,
  setUpHome,
} from "./home-world.js";

setUpHome();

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

describe("런 패널 취소·멈추기 자리, 시간 한 번, 허용 문구, 재개 이동(브라우저, GAN-145)", () => {
  const sheet = home.sheet;

  function pausedRunOf(key: string): RunId {
    const id = startRun(toTicketKey(key));
    ok(changeRunState(db, id, { to: "paused", source: "operator" }));
    return id;
  }

  function actionRow(panel: Locator): Locator {
    return panel.locator("[data-run-actions]");
  }

  async function quietStatus(status: Locator): Promise<boolean> {
    return status.evaluate(
      (node) =>
        node !== document.activeElement &&
        !node.matches(":focus-visible") &&
        getComputedStyle(node).outlineStyle === "none",
    );
  }

  it("멈추기·런 취소를 누르면 누른 버튼이 그 자리에서 busy가 되고 상태 글은 아래 버튼을 밀지 않으며 링이 없다(R4)", async () => {
    startRun(toTicketKey("ACME-91"));
    await page.setViewportSize({ width: 1280, height: 900 });
    await openRun(page, "ACME-91");
    const panel = await settledPanel(page);
    const row = actionRow(panel);
    const status = row.getByRole("status");
    const pause = row.getByRole("button", { name: home.card.pause, exact: true });
    const cancel = row.getByRole("button", { name: runJson.cancel.trigger, exact: true });
    const pauseBefore = await boxOf(pause);
    const cancelBefore = await boxOf(cancel);
    const statusBefore = await boxOf(status);

    await pause.click();
    await status.getByText(home.card.pausing, { exact: true }).waitFor();
    const busyPause = row.locator('button[aria-busy="true"]');
    expect(await busyPause.count()).toBe(1);
    const pauseAfter = await boxOf(busyPause);
    expect(pauseAfter.x).toBeCloseTo(pauseBefore.x, 0);
    expect(pauseAfter.y).toBeCloseTo(pauseBefore.y, 0);
    expect((await boxOf(cancel)).y).toBeCloseTo(cancelBefore.y, 0);
    expect((await boxOf(status)).height).toBeCloseTo(statusBefore.height, 0);
    await page.waitForTimeout(300);
    expect(await quietStatus(status)).toBe(true);

    await cancel.click();
    const confirm = page.getByRole("dialog", { name: runJson.cancel.title });
    await confirm.getByRole("button", { name: runJson.cancel.confirm }).click();
    await confirm.waitFor({ state: "hidden" });
    await status.getByText(sheet.cancelling, { exact: true }).waitFor();
    const busyCancel = row.locator('[data-cancel-run] button[aria-busy="true"]');
    expect(await busyCancel.count()).toBe(1);
    const cancelAfter = await boxOf(busyCancel);
    expect(cancelAfter.x).toBeCloseTo(cancelBefore.x, 0);
    expect(cancelAfter.y).toBeCloseTo(cancelBefore.y, 0);
    expect(await quietStatus(status)).toBe(true);
  });

  it("Disconnected 런의 취소 확인과 취소 중 문구가 러너가 다시 연결되면 취소된다고 말하고 Runners에서 보기를 밀지 않는다(R4, R5)", async () => {
    ok(changeRunState(db, startRun(toTicketKey("ACME-92")), { to: "disconnected" }));
    await page.setViewportSize({ width: 1280, height: 900 });
    await openRun(page, "ACME-92");
    const panel = await settledPanel(page);
    const row = actionRow(panel);
    const runners = row.getByRole("link", { name: sheet.viewRunners, exact: true });
    const cancel = row.getByRole("button", { name: runJson.cancel.trigger, exact: true });
    const runnersBefore = await boxOf(runners);
    const cancelBefore = await boxOf(cancel);

    await cancel.click();
    const confirm = page.getByRole("dialog", { name: runJson.cancel.title });
    await confirm.getByText(runJson.cancel.bodyDisconnected).waitFor();
    expect(runJson.cancel.bodyDisconnected).toContain("러너가 다시 연결되면 취소돼요");
    await confirm.getByRole("button", { name: runJson.cancel.confirm }).click();
    await confirm.waitFor({ state: "hidden" });
    const status = row.getByRole("status");
    await status.getByText(sheet.cancellingDisconnected, { exact: true }).waitFor();
    expect(sheet.cancellingDisconnected).toContain("러너가 다시 연결되면 취소돼요");
    const runnersAfter = await boxOf(runners);
    expect(runnersAfter.y).toBeCloseTo(runnersBefore.y, 0);
    expect(runnersAfter.x).toBeCloseTo(runnersBefore.x, 0);
    const busyCancel = await boxOf(row.locator('[data-cancel-run] button[aria-busy="true"]'));
    expect(busyCancel.y).toBeCloseTo(cancelBefore.y, 0);
    expect(await quietStatus(status)).toBe(true);
  });

  it("Running·Paused 패널은 같은 경과 시간을 두 번 넘게 보이지 않고 지나온 일 끝 줄에는 시간이 없다(R6)", async () => {
    startRun(toTicketKey("ACME-93"), trackerProject, 25);
    ok(
      changeRunState(
        db,
        startRun(toTicketKey("ACME-94"), trackerProject, 25),
        { to: "paused", source: "operator" },
        new Date(Date.now() - 12 * 60_000),
      ),
    );
    for (const [key, tailTitle, since] of [
      ["ACME-93", sheet.timeline.working, sheet.since.running],
      ["ACME-94", sheet.timeline.pausedNow, sheet.since.paused],
    ] as const) {
      await openRun(page, key);
      const panel = await settledPanel(page);
      const tail = panel.locator("[data-run-timeline] [data-event]").last();
      expect((await tail.innerText()).trim()).toBe(tailTitle);
      const pattern = new RegExp(`^${since.replace("{elapsed}", "(.+)")}$`);
      const head = await panel.locator("span").filter({ hasText: pattern }).first().innerText();
      const elapsed = pattern.exec(head.trim())?.[1] ?? "";
      expect(elapsed).not.toBe("");
      const text = await panel.innerText();
      expect(text.split(elapsed).length - 1).toBeLessThanOrEqual(2);
      await page.keyboard.press("Escape");
    }
  });

  it("Permission 런 패널의 지나온 일 끝 줄과 질문 탭 이름이 허용을 기다려요다(R7)", async () => {
    const id = startRun(toTicketKey("ACME-95"));
    ok(changeRunState(db, id, { to: "waiting-for-input" }));
    recordPermissionWaits(db, id, [
      { id: toPermissionRequestId("perm-95"), detail: "Bash: ls", requestedAt: new Date() },
    ]);
    await openRun(page, "ACME-95");
    const panel = await settledPanel(page);
    await panel.getByRole("tab", { name: sheet.tabs.run, exact: true }).click();
    const tail = panel.locator("[data-run-timeline] [data-event]").last();
    expect((await tail.innerText()).trim()).toBe(sheet.timeline.waitingPermission);
    expect(sheet.timeline.waitingPermission).toBe(runsJson.word.permission);
    await panel
      .getByRole("tab", { name: `${sheet.tabs.question} · ${sheet.questionDot.permission}` })
      .waitFor();
    expect(await panel.getByText(sheet.questionDot.answer).count()).toBe(0);
  });

  async function resumeAndRecordNeighbour(target: Page, key: string, below: string) {
    pausedRunOf(key);
    pausedRunOf(below);
    await target.setViewportSize({ width: 1280, height: 900 });
    await openHome(target);
    const running = target.getByRole("region", { name: home.column.running });
    const more = running.getByRole("button", { name: /개 더 보기$/ });
    while ((await more.count()) > 0) await more.first().click();
    await card(target, below).scrollIntoViewIfNeeded();
    const found = await target.evaluate(
      ({ key, below }) => {
        const cards = [...document.querySelectorAll<HTMLElement>("li[data-run]")];
        const mine = cards.find((li) => li.textContent.includes(key));
        const next = cards.find((li) => li.textContent.includes(below));
        if (mine === undefined || next === undefined) return false;
        const inner = next.firstElementChild;
        if (!(inner instanceof HTMLElement)) return false;
        if (next.getBoundingClientRect().y <= mine.getBoundingClientRect().y) return false;
        const log: number[] = [];
        const slides: number[] = [];
        const animate = inner.animate.bind(inner);
        inner.animate = (keyframes, options) => {
          const transform =
            keyframes !== null && !Array.isArray(keyframes) ? keyframes["transform"] : undefined;
          const from = Array.isArray(transform) ? String(transform[0]) : "";
          const duration = typeof options === "object" ? options.duration : options;
          const dy = /translate\([^,]+,\s*(-?[\d.]+)px\)/.exec(from)?.[1];
          if (dy !== undefined && typeof duration === "number") {
            slides.push(Math.round(Number(dy)), duration);
            document.body.setAttribute("data-test-slides", JSON.stringify(slides));
          }
          return animate(keyframes, options);
        };
        const record = () => {
          const offset = Math.round(
            inner.getBoundingClientRect().y - mine.getBoundingClientRect().y,
          );
          if (log.at(-1) !== offset) log.push(offset);
          document.body.setAttribute("data-test-neighbour", JSON.stringify(log));
          requestAnimationFrame(record);
        };
        record();
        return true;
      },
      { key, below },
    );
    expect(found).toBe(true);
    await cardButton(target, key).click();
    const panel = await settledPanel(target);
    await panel.getByRole("button", { name: home.card.resume, exact: true }).click();
    const runId = runIds.get(key);
    await expect
      .poll(() => listPendingRunControlRequests(db).some((request) => request.runId === runId))
      .toBe(true);
    await target.waitForTimeout(1_000);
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
      .poll(
        async () => {
          const log = await target.locator("body").getAttribute("data-test-neighbour");
          return numbersOf(log).length;
        },
        { timeout: 15_000 },
      )
      .toBeGreaterThan(1);
    await target.waitForTimeout(1_000);
    const neighbour = numbersOf(await target.locator("body").getAttribute("data-test-neighbour"));
    const slides = numbersOf(await target.locator("body").getAttribute("data-test-slides"));
    return { neighbour, slides };
  }

  it("Paused 런을 재개해 카드 높이가 바뀌면 아래 이웃 카드가 120~300ms 동안 한 번 미끄러진다(R9)", async () => {
    const { neighbour, slides } = await resumeAndRecordNeighbour(page, "ACME-98", "ACME-99");
    const first = neighbour[0] ?? 0;
    const last = neighbour.at(-1) ?? 0;
    expect(last).toBeLessThan(first);
    expect(slides).toHaveLength(2);
    const [dy = 0, duration = 0] = slides;
    expect(Math.abs(dy - (first - last))).toBeLessThanOrEqual(1);
    expect(duration).toBeGreaterThanOrEqual(120);
    expect(duration).toBeLessThanOrEqual(300);
  });

  it("Reduce Motion에서는 재개 뒤 아래 이웃 카드가 미끄러지지 않고 바로 바뀐다(R9)", async () => {
    const reduced = await browser.newContext({
      baseURL: baseUrl,
      locale: "ko-KR",
      reducedMotion: "reduce",
    });
    const target = await reduced.newPage();
    target.setDefaultTimeout(30_000);
    try {
      const { neighbour, slides } = await resumeAndRecordNeighbour(target, "ACME-88", "ACME-89");
      expect(neighbour).toHaveLength(2);
      expect(neighbour[1] ?? 0).toBeLessThan(neighbour[0] ?? 0);
      expect(slides).toEqual([]);
    } finally {
      await reduced.close();
    }
  });
});

function numbersOf(json: string | null): number[] {
  const value: unknown = JSON.parse(json ?? "[]");
  return Array.isArray(value)
    ? value.filter((item): item is number => typeof item === "number")
    : [];
}

describe("스웜 런 멈추기(브라우저, MIN-262)", () => {
  const requests = (id: RunId) => listPendingCancelRequests(db).filter((r) => r.runId === id);

  const places = [
    { name: "런 패널", open: (key: string) => openRun(page, key) },
    {
      name: "Run 상세",
      open: async (key: string) => {
        await page.goto(`/runs/${runIds.get(key)}?ws=${workspaceId}`);
        await hydrated(page);
      },
    },
  ];

  it.each(places)(
    "$name: 계속 두기와 Esc는 보내지 않고 포커스를 버튼으로 돌려주며, 런 멈추기는 한 번 보낸다",
    async ({ name, open }) => {
      const key = name === "런 패널" ? "ACME-291" : "ACME-292";
      const id = startSwarmRun(toTicketKey(key));
      await open(key);
      const trigger = page.getByRole("button", { name: runJson.stop.trigger, exact: true });
      const confirm = page.getByRole("dialog", { name: runJson.stop.title });
      const leaves = [
        () => confirm.getByRole("button", { name: runJson.stop.dismiss }).click(),
        () => page.keyboard.press("Escape"),
      ];
      for (const leave of leaves) {
        await trigger.click();
        await confirm.waitFor();
        expect(await confirm.innerText()).toContain(runJson.stop.body);
        await leave();
        await confirm.waitFor({ state: "hidden" });
        expect(await focusedSoon(trigger)).toBe(true);
        expect(requests(id)).toHaveLength(0);
      }
      await trigger.click();
      await confirm.getByRole("button", { name: runJson.stop.confirm }).click();
      await confirm.waitFor({ state: "hidden" });
      await expect.poll(() => requests(id).length).toBe(1);
    },
  );

  it("끝난 스웜 런에는 멈추기 버튼이 없다", async () => {
    const id = startSwarmRun(toTicketKey("ACME-293"));
    ok(changeRunState(db, id, { to: "ended", agentResult: "reported-partial", prState: "none" }));
    for (const { open } of places) {
      await open("ACME-293");
      await page.getByText(domain.summary["needs-check"]).first().waitFor();
      expect(await page.getByRole("button", { name: runJson.stop.trigger }).count()).toBe(0);
    }
  });
});

async function openRun(target: Page, key: string): Promise<void> {
  await target.goto(`/?ws=${workspaceId}&run=${runIds.get(key)}`);
  await hydrated(target);
  await target
    .getByRole("dialog")
    .getByRole("heading", { name: new RegExp(key) })
    .waitFor();
}

async function boxOf(locator: Locator) {
  const box = await locator.boundingBox();
  if (box === null) throw new Error("no box");
  return box;
}

async function settledPanel(target: Page): Promise<Locator> {
  const panel = target.getByRole("dialog");
  await panel.evaluate(async (dialog) => {
    while (dialog.hasAttribute("data-starting-style")) {
      await new Promise(requestAnimationFrame);
    }
    await Promise.all(dialog.getAnimations().map((animation) => animation.finished));
  });
  return panel;
}
