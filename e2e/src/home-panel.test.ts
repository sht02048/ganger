import { teamStatusSummary, toTicketKey } from "@ganger/core";
import { fakeTeamSituation } from "@ganger/core/testing";
import { listRunQuestions, recordTeamStatus } from "@ganger/db";
import { describe, expect, it } from "vitest";
import home from "../../apps/web/messages/ko/home.json" with { type: "json" };
import team from "../../apps/web/messages/ko/team.json" with { type: "json" };
import questionJson from "../../apps/web/messages/ko/question.json" with { type: "json" };
import runJson from "../../apps/web/messages/ko/run.json" with { type: "json" };
import tickets from "../../apps/web/messages/ko/tickets.json" with { type: "json" };
import { workspaceId } from "./browser/fixtures.js";
import {
  db,
  page,
  runIds,
  longChoice,
  longCheckName,
  longCommitHeadline,
  card,
  cardButton,
  openHome,
  focusedSoon,
  hydrated,
  setUpHome,
  startSwarmRun,
} from "./home-world.js";

setUpHome();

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
    await panel.getByText("Retry failed payments", { exact: true }).waitFor();
    await panel.getByText("acme/wt-ACME-40 → develop").waitFor();
    await panel.getByRole("tab", { name: new RegExp(`^${home.sheet.pr.tabs.commits}`) }).click();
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

  it("「PR」 탭의 검사는 키보드로 펼치고, 좁은 창에서도 긴 이름을 줄임표로 잘라 가로로 넘치지 않는다(MIN-231)", async () => {
    await page.setViewportSize({ width: 390, height: 800 });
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
    await panel.getByRole("tab", { name: new RegExp(`^${home.sheet.pr.tabs.checks}`) }).focus();
    await page.keyboard.press("ArrowRight");
    await panel.getByRole("button", { name: /^커밋 3개 · 마지막 / }).waitFor();
    await page.keyboard.press("ArrowLeft");
    const passed = panel.getByRole("button", {
      name: home.sheet.pr.checks.passed.replace("{count}", "2"),
    });
    await passed.focus();
    await page.keyboard.press("Enter");
    const long = panel.locator(`a[data-check-run] [title="${longCheckName}"]`);
    await long.waitFor();
    expect(await long.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
    expect(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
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

describe("스웜 팀 런 시트(브라우저, MIN-263)", () => {
  it("스웜 카드를 누르면 팀·게시판·PR 탭이 있는 시트가 열리고, 런 상세로 간다", async () => {
    const key = toTicketKey("ACME-296");
    const id = startSwarmRun(key);
    const now = new Date();
    const { status } = fakeTeamSituation("working", now);
    recordTeamStatus(db, id, { status: teamStatusSummary(status), report: null, readAt: now });
    await openHome(page);
    await page
      .getByRole("region", { name: home.column.running })
      .getByRole("button", { name: /개 더 보기$/ })
      .click();
    await cardButton(page, key).click();
    const sheet = page.getByRole("dialog");
    await sheet.getByText(team.agentsHint).waitFor();
    expect(await sheet.getByRole("tab").allInnerTexts()).toEqual([
      home.sheet.tabs.team,
      home.sheet.tabs.board,
      home.sheet.tabs.pr,
    ]);
    const reader = sheet.getByRole("button", { name: /^reader/ });
    await reader.click();
    await sheet.getByText("#general", { exact: true }).first().waitFor();
    await sheet.getByRole("tab", { name: home.sheet.tabs.board }).click();
    await sheet.getByText("Lessons 1-20 are saved.", { exact: true }).waitFor();
    await expect
      .poll(() => sheet.evaluate((node) => node.scrollHeight - node.scrollTop - node.clientHeight))
      .toBeLessThan(2);
    await sheet.getByRole("tab", { name: home.sheet.tabs.team }).click();
    await sheet.getByRole("link", { name: home.sheet.runDetail }).click();
    await page.waitForURL((url) => url.pathname === `/runs/${id}`);
  });
});
