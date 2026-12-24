import { toRunnerId, toRunnerKind } from "@ganger/core";
import { saveRunner } from "@ganger/db";
import type { Locator } from "playwright-core";
import { describe, expect, it } from "vitest";
import settings from "../../apps/web/messages/ko/settings.json" with { type: "json" };
import runners from "../../apps/web/messages/ko/runners.json" with { type: "json" };
import { workspaceId } from "./browser/fixtures.js";
import {
  db,
  baseUrl,
  browser,
  page,
  projectPath,
  tokenOpen,
  keyChange,
  section,
  shot,
  openSettings,
  focused,
  resetMapping,
  setUpSettings,
} from "./settings-world.js";

setUpSettings();

describe("Settings 폼과 도움말(브라우저, 0119 리뷰 후속)", () => {
  it("도움말 단추는 눌러도 열리고 다시 누르면 닫힌다", async () => {
    await openSettings(page, "/settings/general");
    const tip = page.getByRole("button", { name: "최대 실행 시간 도움말" });
    await tip.click();
    await page.getByRole("tooltip").getByText("Failed로 끝내요", { exact: false }).waitFor();
    await tip.click();
    await expect.poll(() => page.getByRole("tooltip").filter({ visible: true }).count()).toBe(0);
  });

  it("고친 값이 남은 줄이 펼쳐져 있으면 다른 줄을 펼치기 전에 저장·버리고 옮기기·계속 고치기를 묻는다(F13)", async () => {
    await openSettings(page, "/settings/connections");
    const acme = page.getByRole("group", { name: "Acme", exact: true });
    await acme.getByRole("button", { name: keyChange }).click();
    const key = page.getByRole("textbox", { name: settings.connection.apiKey, exact: true });
    await key.fill("lin_api_draft");
    await page.getByRole("button", { name: tokenOpen }).click();
    await leave(settings.leave.keep);
    expect(await page.getByText("한 번 더 누르면", { exact: false }).count()).toBe(0);
    await expect.poll(() => key.evaluate((el) => el === document.activeElement)).toBe(true);
    expect(await key.inputValue()).toBe("lin_api_draft");
    expect(await page.getByRole("textbox", { name: settings.github.token }).count()).toBe(0);
    await page.getByRole("button", { name: tokenOpen }).click();
    await leave(settings.leave.discard);
    await page.getByRole("textbox", { name: settings.github.token }).waitFor();
    expect(await key.count()).toBe(0);
  });

  it("연결 더하기는 목록을 밀지 않는 오른쪽 Sheet 이고, 키를 비운 채 저장하면 키 칸 아래에 알리며 닫으면 더하기로 포커스를 돌린다(0240)", async () => {
    await openSettings(page, "/settings/connections");
    const linear = section(settings.connections.linear);
    const acme = page.getByRole("group", { name: "Acme", exact: true });
    const before = await acme.boundingBox();
    await linear.getByRole("button", { name: settings.connections.add }).click();
    const sheet = page.getByRole("dialog", { name: settings.connections.addLabel });
    const steps = sheet.getByRole("list", { name: settings.connections.addSteps });
    await expect.poll(() => steps.getByRole("listitem").count()).toBe(3);
    expect(await acme.boundingBox()).toEqual(before);
    const key = sheet.getByRole("textbox", { name: settings.connections.stepKey, exact: true });
    await expect.poll(() => key.evaluate((el) => el === document.activeElement)).toBe(true);
    expect(await key.getAttribute("type")).toBe("password");

    await sheet.getByRole("button", { name: settings.save, exact: true }).click();
    await sheet.getByText(settings.credentials.keyRequired).waitFor();
    await key.fill("lin_api");
    await sheet.getByText(settings.credentials.keyRequired).waitFor({ state: "detached" });
    await key.fill("lin_api_example_new");
    await sheet.getByText(settings.connections.keyCheckedNoName).waitFor();
    await sheet.getByText("••••_new", { exact: true }).waitFor();
    await shot(page, "connection-add-sheet-1280");

    await page.keyboard.press("Escape");
    await sheet.waitFor({ state: "detached" });
    await expect.poll(focused).toBe(settings.connections.add);
  });

  it("GitHub 토큰을 비운 채 저장하면 칸 아래에 토큰을 넣으라고 알린다", async () => {
    await openSettings(page, "/settings/connections");
    const github = section(settings.github.label);
    await github.getByRole("button", { name: tokenOpen }).click();
    await github.getByRole("button", { name: settings.save, exact: true }).click();
    await github.getByText(settings.credentials.tokenRequired, { exact: true }).waitFor();
    const token = page.getByRole("textbox", { name: settings.github.token, exact: true });
    expect(await token.getAttribute("aria-invalid")).toBe("true");
  });

  it("계속 고치기를 고르면 고친 값이 남은 줄을 화면에 보이고 그 칸으로 포커스를 옮긴다(F13)", async () => {
    await page.setViewportSize({ width: 1280, height: 700 });
    await openSettings(page, "/settings/connections");
    await page
      .getByRole("button", {
        name: `${settings.connections.webhookAddress} ${settings.addresses.set}`,
      })
      .click();
    const webhook = page.getByRole("textbox", { name: settings.webhook.address.field });
    await webhook.fill("https://draft.example.com");
    await page.getByRole("button", { name: keyChange }).click();
    await leave(settings.leave.keep);
    await expect.poll(() => webhook.evaluate((el) => el === document.activeElement)).toBe(true);
    expect(await webhook.isVisible()).toBe(true);
    await page.keyboard.press("Escape");
  });

  it("고친 값이 남아 있으면 다른 메뉴로 옮기기 전에 묻고, 계속 고치기는 머물고 버리고 옮기기는 옮긴다(F13)", async () => {
    await openSettings(page, "/settings/general");
    const main = page.getByRole("main");
    await main
      .getByRole("button", { name: `${settings.workspace.name} ${settings.change}` })
      .click();
    const name = main.getByRole("textbox", { name: settings.workspace.name, exact: true });
    await name.fill("Acme Leaving");
    const nav = page.getByRole("navigation", { name: settings.nav.label });
    await nav.getByRole("link", { name: settings.pages.mcp }).click();
    await leave(settings.leave.keep);
    expect(new URL(page.url()).pathname).toBe("/settings/general");
    expect(await name.inputValue()).toBe("Acme Leaving");
    await nav.getByRole("link", { name: settings.pages.mcp }).click();
    await leave(settings.leave.discard);
    await page.waitForURL(/\/settings\/mcp/);
  });

  it("펼친 편집 영역의 행동 줄은 바닥줄 오른쪽 끝에 [닫기][저장] 순서로 같은 높이이고, 긴 지시 편집기는 행동 줄이 늘 보인다(F2)", async () => {
    await page.setViewportSize({ width: 1280, height: 600 });
    await openSettings(page, "/settings/general");
    const main = page.getByRole("main");
    await main
      .getByRole("button", { name: `${settings.workspace.name} ${settings.change}` })
      .click();
    const row = main.locator("form[data-editing]");
    const actionsOf = async (scope: Locator) => {
      const close = await scope
        .getByRole("button", { name: settings.close, exact: true })
        .boundingBox();
      const save = await scope.locator('button[type="submit"]').last().boundingBox();
      const box = await scope.boundingBox();
      if (close === null || save === null || box === null) throw new Error("행동 줄이 없다");
      return { close, save, box };
    };
    const inline = await actionsOf(row);
    expect(inline.close.x + inline.close.width).toBeLessThan(inline.save.x);
    expect(inline.close.height).toBe(inline.save.height);
    expect(inline.save.height).toBeGreaterThanOrEqual(32);
    expect(inline.box.x + inline.box.width - (inline.save.x + inline.save.width)).toBeLessThan(32);
    await main.getByRole("button", { name: settings.close, exact: true }).click();

    await main.getByRole("button", { name: `${settings.brief.title} ${settings.change}` }).click();
    const editor = main.locator("[data-editing]");
    const bar = editor.locator("[data-editor-actions]");
    expect(await bar.evaluate((node) => getComputedStyle(node).position)).toBe("sticky");
    const brief = await actionsOf(editor);
    expect(brief.close.x + brief.close.width).toBeLessThan(brief.save.x);
    expect(brief.close.height).toBe(brief.save.height);
    expect(brief.save.y + brief.save.height).toBeLessThanOrEqual(600);
    await main.getByRole("button", { name: settings.close, exact: true }).click();
  });

  it("스위치 줄의 이름을 눌러도 스위치가 바뀐다", async () => {
    await openSettings(page, "/settings/mcp");
    const write = page.getByRole("switch", { name: settings.mcp.writeToggle });
    const before = await write.getAttribute("aria-checked");
    await page.locator("label", { hasText: settings.mcp.writeToggle }).click();
    await expect.poll(() => write.getAttribute("aria-checked")).not.toBe(before);
    await page.getByText(settings.status.saved, { exact: true }).waitFor();
    await write.click();
    await expect.poll(() => write.getAttribute("aria-checked")).toBe(before);
  });
});

describe("Runners 의 러너 고치기(브라우저, 0119)", () => {
  it("상세 패널에서 고치기를 눌러 줄 안에서 고치고, 닫으면 고치기로 포커스가 돌아온다", async () => {
    await openSettings(page, "/runners");
    await page
      .getByRole("button", { name: runners.panel.editLabel.replace("{name}", "runner-a") })
      .click();
    const capacity = page.getByRole("textbox", { name: settings.runners.capacity, exact: true });
    expect(await capacity.getAttribute("inputmode")).toBe("numeric");
    await capacity.fill("");
    await page.getByRole("textbox", { name: settings.runners.name, exact: true }).focus();
    await page.getByText(settings.runners.capacityInvalid).waitFor();
    await page.keyboard.press("Escape");
    await capacity.waitFor({ state: "detached" });
    await expect
      .poll(() => page.locator(":focus").getAttribute("aria-label"))
      .toBe(runners.panel.editLabel.replace("{name}", "runner-a"));

    await page.getByRole("button", { name: runners.panel.edit }).click();
    await page.getByRole("textbox", { name: settings.runners.capacity, exact: true }).fill("4");
    await page
      .getByRole("textbox", { name: settings.runners.sshTarget, exact: true })
      .fill("ganger@runner-a.example.com");
    await page
      .getByRole("textbox", { name: settings.runners.orcaPath, exact: true })
      .fill("/opt/orca/bin/orca");
    await page.getByRole("button", { name: settings.runners.save }).click();
    await capacity.waitFor({ state: "detached" });
    await page.getByText(settings.runners.savedAndChecking).waitFor();
  });
});

describe("Runners 고치는 중 다른 러너 고르기(브라우저, 0119 리뷰 후속)", () => {
  it("고친 값을 저장하지 않았으면 다른 러너로 옮기지 않고 알리고, 한 번 더 고르면 버리고 옮긴다", async () => {
    saveRunner(db, {
      id: toRunnerId("runner-b"),
      kind: toRunnerKind("fake"),
      name: "runner-b",
      config: {},
      capacity: 2,
    });
    await page.goto(`/runners?ws=${workspaceId}&sel=runner-a`);
    await page.waitForFunction(() => "__TSR_ROUTER__" in globalThis);
    await page.waitForLoadState("networkidle");
    await page
      .getByRole("button", { name: runners.panel.editLabel.replace("{name}", "runner-a") })
      .click();
    const capacity = page.getByRole("textbox", { name: settings.runners.capacity, exact: true });
    await capacity.fill("5");
    await page.getByRole("option", { name: /runner-b/ }).click();
    await page.getByRole("alert").getByText(runners.panel.unsavedBlocked).waitFor();
    expect(await capacity.inputValue()).toBe("5");
    await page.getByRole("option", { name: /runner-b/ }).click();
    await page.waitForURL(/sel=runner-b/);
  });
});

describe("Settings 다시 써 본 뒤 다듬기(브라우저, GAN-141)", () => {
  type ExpandMotion = {
    state: string | undefined;
    property: string;
    height: string;
    fade: string;
    easing: string;
  } | null;

  const motionOf = (frame: Locator): Promise<ExpandMotion> =>
    frame.evaluate((node) => {
      const content = node.firstElementChild?.firstElementChild;
      if (!(node instanceof HTMLElement) || !(content instanceof HTMLElement)) return null;
      const style = getComputedStyle(node);
      return {
        state: node.dataset["expand"],
        property: style.transitionProperty,
        height: style.transitionDuration,
        fade: getComputedStyle(content).transitionDuration,
        easing: style.transitionTimingFunction,
      };
    });

  const motionWhenClosing = (frame: Locator): Promise<ExpandMotion> =>
    frame.evaluate(
      (node) =>
        new Promise<ExpandMotion>((resolve) => {
          const content = node.firstElementChild?.firstElementChild;
          if (!(node instanceof HTMLElement) || !(content instanceof HTMLElement)) {
            resolve(null);
            return;
          }
          const watch = new MutationObserver(() => {
            if (node.dataset["expand"] !== "closed") return;
            watch.disconnect();
            const style = getComputedStyle(node);
            resolve({
              state: node.dataset["expand"],
              property: style.transitionProperty,
              height: style.transitionDuration,
              fade: getComputedStyle(content).transitionDuration,
              easing: style.transitionTimingFunction,
            });
          });
          watch.observe(node, { attributes: true, attributeFilter: ["data-expand"] });
        }),
    );

  async function closingMotion(frame: Locator, close: () => Promise<void>): Promise<ExpandMotion> {
    const closing = motionWhenClosing(frame);
    await close();
    return closing;
  }

  const easeOut = "cubic-bezier(0.23, 1, 0.32, 1)";

  it("펼친 편집은 열 때 220ms·닫을 때 160ms 높이를 펼치고 접으며, 에이전트 지시 편집기도 같고, 움직임 줄이기에서는 흐려지기만 한다(N1)", async () => {
    for (const [mode, opening, closing] of [
      [
        "no-preference",
        { height: "0.22s", fade: "0.22s", easing: easeOut },
        { height: "0.16s", fade: "0.16s" },
      ],
      ["reduce", { height: "0s", fade: "0.15s" }, { height: "0s", fade: "0.15s" }],
    ] as const) {
      const context = await browser.newContext({
        baseURL: baseUrl,
        locale: "ko-KR",
        reducedMotion: mode,
        viewport: { width: 1280, height: 900 },
      });
      const motionPage = await context.newPage();
      motionPage.setDefaultTimeout(30_000);
      try {
        await openSettings(motionPage, "/settings/connections");
        const github = motionPage.getByRole("region", { name: settings.github.label, exact: true });
        await github.getByRole("button", { name: tokenOpen }).click();
        const row = github.locator("form[data-editing]");
        const below = row.locator("[data-expand]").filter({
          has: motionPage.getByRole("link", { name: new RegExp(settings.github.guideLink) }),
        });
        await expect.poll(async () => (await motionOf(below))?.state).toBe("open");
        expect(await motionOf(below)).toMatchObject({
          property: "grid-template-rows",
          ...opening,
        });
        expect(
          await closingMotion(below, () =>
            github.getByRole("button", { name: settings.close, exact: true }).click(),
          ),
        ).toMatchObject({ state: "closed", ...closing });

        await openSettings(motionPage, "/settings/general");
        const main = motionPage.getByRole("main");
        await main
          .getByRole("button", { name: `${settings.brief.title} ${settings.change}` })
          .click();
        const editor = main
          .locator("[data-editing] [data-expand]")
          .filter({ has: motionPage.locator("textarea") });
        await expect.poll(async () => (await motionOf(editor))?.state).toBe("open");
        expect(await motionOf(editor)).toMatchObject({
          property: "grid-template-rows",
          ...opening,
        });
        expect(
          await closingMotion(editor, () =>
            main.getByRole("button", { name: settings.close, exact: true }).click(),
          ),
        ).toMatchObject({ state: "closed", ...closing });
        await main
          .getByRole("button", { name: `${settings.brief.title} ${settings.change}` })
          .waitFor();
        await expect.poll(() => main.locator("textarea").count()).toBe(0);
      } finally {
        await context.close();
      }
    }
  });

  it("떠나기 확인은 고친 줄 이름으로 묻고, 저장하고 옮기면 옮긴 화면에 '<줄 이름>을 저장했어요' 토스트가 한 번 뜬다(N2, GAN-147 T4)", async () => {
    await openSettings(page, "/settings/general");
    const main = page.getByRole("main");
    await main
      .getByRole("button", { name: `${settings.workspace.maxRun} ${settings.change}` })
      .click();
    await main.getByRole("textbox", { name: settings.workspace.maxRun }).fill("45");
    const nav = page.getByRole("navigation", { name: settings.nav.label });
    await nav.getByRole("link", { name: settings.pages.mcp }).click();
    await page
      .getByRole("dialog", { name: settings.leave.title })
      .getByText("최대 실행 시간을 저장하고 옮길까요?", { exact: true })
      .waitFor();
    await leave(settings.leave.save);
    await page.waitForURL(/\/settings\/mcp/);
    const toasts = page.getByRole("region", { name: "알림" }).getByText(/저장했어요$/u);
    await toasts.first().waitFor();
    expect(await toasts.allTextContents()).toEqual([`${settings.workspace.maxRun}을 저장했어요`]);
    await page.waitForTimeout(500);
    expect(await toasts.count()).toBe(1);
  });

  it("다 갖춘 프로젝트 상세의 첫 구역 제목은 다른 Settings 화면 첫 구역 제목과 같은 높이에 있다(N6)", async () => {
    resetMapping();
    const firstHeadingY = async () => {
      const heading = page.getByRole("main").locator("h2[data-section-heading]").first();
      await heading.waitFor();
      return (await heading.boundingBox())?.y ?? Number.NaN;
    };
    await openSettings(page, "/settings/connections");
    const connections = await firstHeadingY();
    await openSettings(page, projectPath);
    const project = await firstHeadingY();
    expect(Math.abs(project - connections)).toBeLessThanOrEqual(1);
  });

  it("레일 Settings 는 빈 /settings 를 거치지 않고 바로 일반 화면으로 간다(N11)", async () => {
    await page.goto(`/?ws=${workspaceId}`);
    await page.waitForFunction(() => "__TSR_ROUTER__" in globalThis);
    const rail = page.getByRole("navigation", { name: "화면" });
    const link = rail.getByRole("link", { name: "Settings" });
    const href = await link.getAttribute("href");
    expect(new URL(href ?? "", baseUrl).pathname).toBe("/settings/general");
    await link.click();
    await page.waitForURL(
      (url) => url.pathname === "/settings/general" && url.searchParams.get("ws") === workspaceId,
    );
    await page.getByRole("heading", { level: 1, name: settings.pages.general }).waitFor();
  });
});

async function leave(choice: string): Promise<void> {
  const dialog = page.getByRole("dialog", { name: settings.leave.title });
  await dialog.waitFor();
  expect(await dialog.getByRole("button").allTextContents()).toEqual([
    settings.leave.keep,
    settings.leave.discard,
    expect.stringContaining(settings.leave.save),
  ]);
  await dialog.getByRole("button", { name: choice, exact: true }).click();
  await dialog.waitFor({ state: "detached" });
}
