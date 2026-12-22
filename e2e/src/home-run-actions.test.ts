import { toPermissionRequestId, toTicketKey } from "@ganger/core";
import type { RunId } from "@ganger/core";
import {
  changeRunState,
  completeRunControlRequest,
  listPendingRunControlRequests,
  recordPermissionWaits,
} from "@ganger/db";
import type { Locator, Page } from "playwright-core";
import { describe, expect, it } from "vitest";
import home from "../../apps/web/messages/ko/home.json" with { type: "json" };
import runJson from "../../apps/web/messages/ko/run.json" with { type: "json" };
import runsJson from "../../apps/web/messages/ko/runs.json" with { type: "json" };
import { trackerProject } from "./browser/fixtures.js";
import {
  db,
  baseUrl,
  browser,
  page,
  runIds,
  startRun,
  ok,
  card,
  cardButton,
  openRun,
  boxOf,
  settledPanel,
  openHome,
  setUpHome,
} from "./home-world.js";

setUpHome();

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
