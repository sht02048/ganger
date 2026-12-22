import { toAgentId, toLabelId, toRunnerProjectId } from "@ganger/core";
import {
  SecretBox,
  forgetWebhookReceipt,
  getAutoAssignLabel,
  getMapping,
  replaceMapping,
  saveAutoAssignLabel,
  saveCheckedWebhookAddress,
  saveInstallAddresses,
  saveTrackerConnection,
  trackerReadGeneration,
} from "@ganger/db";
import type { Locator, Page, Route } from "playwright-core";
import { beforeEach, describe, expect, it } from "vitest";
import settings from "../../apps/web/messages/ko/settings.json" with { type: "json" };
import { connection, fakeKind, trackerProject, workspaceId } from "./browser/fixtures.js";
import {
  encryptionKey,
  db,
  baseUrl,
  page,
  projectPath,
  connectionPath,
  section,
  shot,
  openSettings,
  focused,
  resetMapping,
  pick,
  fill,
  setUpSettings,
} from "./settings-world.js";

setUpSettings();

describe("프로젝트 상세의 저장소 여러 개와 즉시 저장(브라우저, 0115·0119)", () => {
  beforeEach(() => resetMapping());

  it("저장소를 더하고 라벨을 붙이면 바로 저장하고 그 행에 저장했어요를 보인다", async () => {
    await openSettings(page, projectPath);
    await addRepo(page, "Web", "acme/api");
    await page.getByRole("status").getByText(settings.status.saved).first().waitFor();
    await expect
      .poll(() => savedRepos().map((r) => r.project))
      .toEqual(["fake:acme/web", "fake:acme/api"]);

    await pick(page, fill(settings.mapping.repoLabel, { repo: "acme/api" }), "api");
    await expect.poll(() => savedRepos()[1]?.labelId ?? null).toBe("label-api");

    await addRepo(page, "Web", "acme/infra");
    await page
      .getByRole("combobox", { name: fill(settings.mapping.repoLabel, { repo: "acme/infra" }) })
      .click();
    const used = page.getByRole("option", {
      name: fill(settings.mapping.labelUsed, { label: "api", repo: "acme/api" }),
    });
    expect(await used.getAttribute("aria-disabled")).toBe("true");
    await page.keyboard.press("Escape");

    await page
      .getByRole("button", { name: fill(settings.mapping.rowMenu, { repo: "acme/api" }) })
      .click();
    await page.getByRole("menuitem", { name: settings.mapping.makeDefault }).click();
    await expect
      .poll(() => savedRepos().find((r) => r.isDefault)?.project ?? null)
      .toBe("fake:acme/api");
    expect(savedRepos().find((r) => r.project === "fake:acme/api")?.labelId ?? null).toBeNull();
    await page
      .getByRole("status")
      .getByText(fill(settings.mapping.labelDropped, { repo: "acme/api", label: "api" }))
      .waitFor();
    await expect
      .poll(() => page.locator(":focus").getAttribute("aria-label"))
      .toBe(fill(settings.mapping.rowMenu, { repo: "acme/web" }));
  });

  it("저장하지 못하면 원래 값으로 되돌리고 이유를 그 행 아래에 보인다", async () => {
    await openSettings(page, projectPath);
    const fail = (route: Route) =>
      route.request().method() === "POST" ? route.abort() : route.continue();
    await page.route("**/_serverFn/**", fail);
    await addRepo(page, "Web", "acme/api");

    await page.getByRole("status").getByText(settings.status.reverted).waitFor();
    await page.getByRole("alert").getByText(settings.revertedRetry).waitFor();
    expect(
      await page
        .getByRole("button", { name: fill(settings.mapping.rowMenu, { repo: "acme/api" }) })
        .count(),
    ).toBe(0);
    expect(
      await page.evaluate(() => document.activeElement?.closest('[role="group"]') !== null),
    ).toBe(true);
    await page.unroute("**/_serverFn/**", fail);
    expect(savedRepos().map((r) => r.project)).toEqual(["fake:acme/web"]);
  });

  it("에이전트를 바꾸면 모델을 기본값으로 비우고 그 줄에 알리며, 잘못된 모델은 모델 줄 오류로 알리고 연결을 탓하지 않는다(F4·F5)", async () => {
    replaceMapping(db, {
      connection,
      trackerProject,
      agent: toAgentId("claude"),
      model: "sonnet",
      repos: [{ project: toRunnerProjectId("fake:acme/web"), isDefault: true, labelId: null }],
    });
    await openSettings(page, projectPath);
    const model = page.getByRole("textbox", { name: settings.mapping.model, exact: true });
    expect(await model.inputValue()).toBe("sonnet");
    await pick(page, settings.mapping.agent, "Codex");
    await page
      .getByRole("status")
      .getByText(settings.mapping.modelReset, { exact: true })
      .waitFor();
    const resetLine = page
      .locator("[data-expand]")
      .filter({ hasText: settings.mapping.modelReset })
      .last();
    await expect.poll(() => resetLine.getAttribute("data-expand")).toBe("open");
    expect(await resetLine.evaluate((node) => getComputedStyle(node).transitionProperty)).toBe(
      "grid-template-rows",
    );
    await expect.poll(() => model.inputValue()).toBe("");
    await expect
      .poll(() => getMapping(db, connection, trackerProject))
      .toMatchObject({ agent: "codex", model: null });

    await model.fill("-sonnet");
    await model.press("Enter");
    await page.getByRole("alert").getByText(settings.mapping.modelInvalid).waitFor();
    expect(await model.getAttribute("aria-invalid")).toBe("true");
    expect(await page.getByText("연결을 확인", { exact: false }).count()).toBe(0);
    expect(getMapping(db, connection, trackerProject)?.model ?? null).toBeNull();
    await model.fill("opus");
    await model.press("Enter");
    await expect.poll(() => getMapping(db, connection, trackerProject)?.model).toBe("opus");
    expect(await page.getByRole("alert").getByText(settings.mapping.modelInvalid).count()).toBe(0);
  });

  it("저장소 줄을 빼면 토스트의 되돌리기로 다시 넣는다(F11)", async () => {
    replaceMapping(db, {
      connection,
      trackerProject,
      agent: toAgentId("claude"),
      repos: [
        { project: toRunnerProjectId("fake:acme/web"), isDefault: true, labelId: null },
        { project: toRunnerProjectId("fake:acme/api"), isDefault: false, labelId: null },
      ],
    });
    await openSettings(page, projectPath);
    await page
      .getByRole("button", { name: fill(settings.mapping.rowMenu, { repo: "acme/api" }) })
      .click();
    await page.getByRole("menuitem", { name: settings.mapping.remove }).click();
    await expect.poll(() => savedRepos().map((r) => r.project)).toEqual(["fake:acme/web"]);
    await page.getByText(fill(settings.mapping.removedRepo, { repo: "acme/api" })).waitFor();
    await page.getByRole("button", { name: settings.mapping.undo, exact: true }).click();
    await expect
      .poll(() => savedRepos().map((r) => r.project))
      .toEqual(["fake:acme/web", "fake:acme/api"]);
  });

  it("Linear에서 다시 읽으면 지금 값을 둔 채 새 값을 읽어 온다", async () => {
    await openSettings(page, projectPath);
    replaceMapping(db, {
      connection,
      trackerProject,
      agent: toAgentId("claude"),
      repos: [
        { project: toRunnerProjectId("fake:acme/web"), isDefault: true, labelId: null },
        { project: toRunnerProjectId("fake:acme/infra"), isDefault: false, labelId: null },
      ],
    });
    expect(await page.getByText("acme/infra", { exact: true }).count()).toBe(0);
    const generation = trackerReadGeneration(db, connection);
    await page.getByRole("button", { name: settings.mapping.reload }).first().click();
    await page.getByRole("status").getByText(settings.mapping.reloaded).first().waitFor();
    expect(trackerReadGeneration(db, connection)).toBeGreaterThan(generation);
    await page.getByText("acme/infra", { exact: true }).waitFor();
    await page.getByText("acme/web", { exact: true }).waitFor();
  });
});

describe("프로젝트 페이지의 바로 할당 라벨(브라우저, 0115·0119·0214)", () => {
  it("연결 묶음 맨 위에서 고르면 저장하고, Linear에 없는 라벨은 ganger 라벨을 만들어 고른다", async () => {
    saveAutoAssignLabel(db, { workspaceId, connection, labelId: toLabelId("factory") });
    await openSettings(page, "/settings/projects");
    await page.getByText(fill(settings.label.gone, { name: "ganger" })).waitFor();

    const select = fill(settings.projects.autoLabelSelect, { connection: "Acme" });
    await pick(page, select, fill(settings.label.create, { name: "ganger" }));
    const confirm = page.getByRole("dialog", { name: settings.label.confirmTitle });
    await confirm.getByText("ganger 라벨이 붙은 티켓이 바로 할당돼요.", { exact: true }).waitFor();
    await confirm.getByRole("button", { name: settings.label.confirmKeep }).click();
    await confirm.waitFor({ state: "detached" });
    expect(getAutoAssignLabel(db, workspaceId, connection)).toBe("factory");
    await pick(page, select, fill(settings.label.create, { name: "ganger" }));
    await confirm.getByRole("button", { name: "ganger로 바꾸기", exact: true }).click();
    await confirm.waitFor({ state: "detached" });
    await expect
      .poll(() => getAutoAssignLabel(db, workspaceId, connection))
      .toBe("label-created-1");
    await page
      .getByText(fill(settings.label.gone, { name: "ganger" }))
      .waitFor({ state: "detached" });

    await page.getByRole("combobox", { name: select }).click();
    await page
      .getByRole("option", { name: fill(settings.label.pickExisting, { name: "ganger" }) })
      .waitFor();
    expect(
      await page
        .getByRole("option", { name: fill(settings.label.create, { name: "ganger" }) })
        .count(),
    ).toBe(0);
    await page.keyboard.press("Escape");
  });
});

describe("트래커 연결 상세의 webhook 켜기(브라우저, 0130)", () => {
  const address = "https://hooks.example.com";
  const webhookUrl = `${address}/api/webhooks/tracker/${connection}`;

  const deliver = (body: string) =>
    fetch(new URL(`/api/webhooks/tracker/${connection}`, baseUrl), { method: "POST", body });

  const resetWebhook = () => {
    saveInstallAddresses(db, { webAddress: null, webhookAddress: null }, new Date());
    saveTrackerConnection(db, new SecretBox(encryptionKey), {
      id: connection,
      kind: fakeKind,
      name: "Acme",
      config: {},
      secrets: { apiKey: "lin_api_example" },
    });
    forgetWebhookReceipt(db, connection);
  };

  beforeEach(() => resetWebhook());

  it("닿을 주소를 정하기 전에는 2·3단계가 잠겨 있고, 주소는 연결 페이지 한 줄에서 정하며 형식이 틀리면 이유를 보인다", async () => {
    await openSettings(page, connectionPath);
    const steps = page.getByRole("list", { name: settings.webhook.steps });
    const current = steps.locator('[aria-current="step"]');
    await current.getByText(settings.webhook.address.label, { exact: true }).waitFor();
    expect(await steps.getByText(settings.webhook.create.urlLabel).count()).toBe(0);
    expect(await steps.getByRole("textbox", { name: settings.webhook.secret.field }).count()).toBe(
      0,
    );
    expect(await steps.getByText(settings.webhook.stepState.locked).count()).toBe(2);
    expect(await steps.getByRole("textbox").count()).toBe(0);

    await steps.getByRole("link", { name: settings.webhook.address.setOnConnections }).click();
    await page.waitForURL((url) => url.pathname === "/settings/connections");
    await page
      .getByRole("button", {
        name: `${settings.connections.webhookAddress} ${settings.addresses.set}`,
      })
      .click();
    const field = page.getByRole("textbox", { name: settings.webhook.address.field });
    await field.fill("http://hooks.example.com");
    await page.getByRole("button", { name: settings.save, exact: true }).click();
    await page.getByText(settings.webhook.address.error["invalid-address"]).waitFor();
    expect(await field.getAttribute("aria-invalid")).toBe("true");
    await expect.poll(() => field.evaluate((el) => el === document.activeElement)).toBe(true);
  });

  it("주소를 확인한 뒤 secret 을 넣고 켜면 기다리고, 가짜 webhook 을 받으면 켜짐으로 바뀐다", async () => {
    saveCheckedWebhookAddress(db, address, new Date());
    await page.setViewportSize({ width: 1280, height: 1000 });
    await openSettings(page, connectionPath);
    const webhook = section(settings.webhook.title);
    await webhook.getByText(settings.webhook.status.off).waitFor();
    await webhook.getByText(address, { exact: true }).waitFor();
    await webhook.getByText(webhookUrl, { exact: true }).waitFor();
    await webhook.getByRole("link", { name: new RegExp(settings.webhook.create.open) }).waitFor();
    await shot(page, "webhook-create-open-1280");

    await webhook
      .getByRole("link", { name: settings.webhook.address.changeOnConnections })
      .waitFor();

    const secret = webhook.getByRole("textbox", { name: settings.webhook.secret.field });
    await webhook.getByRole("button", { name: settings.webhook.secret.turnOn }).click();
    await webhook.getByText(settings.webhook.secret.required).waitFor();
    await secret.fill("whsec_example");
    await webhook.getByRole("button", { name: settings.webhook.secret.turnOn }).click();
    await webhook.getByRole("status").getByText(settings.webhook.status.waiting).waitFor();
    const waiting = webhook.locator("#webhook-waiting");
    await waiting.waitFor();
    await expect
      .poll(() => waiting.evaluate((el) => el.contains(document.activeElement)))
      .toBe(true);
    await shot(page, "webhook-waiting-1280");

    expect((await deliver("signed:delivery-1")).status).toBe(200);
    await webhook.getByText(settings.webhook.status.receiving).waitFor({ timeout: 15_000 });
    await webhook.getByText(settings.webhook.lastReceived).waitFor();
    await shot(page, "webhook-receiving-1280");

    expect((await deliver("tampered")).status).toBe(401);
    expect((await deliver("tampered")).status).toBe(401);
    await page.reload();
    await page.waitForFunction(() => "__TSR_ROUTER__" in globalThis);
    await webhook.getByText(fill(settings.webhook.rejected.title, { count: "2" })).waitFor();
    await webhook.getByText(settings.webhook.status.rejected).waitFor();
    await shot(page, "webhook-rejected-1280");

    await openSettings(page, "/settings/connections");
    const acme = page.getByRole("group", { name: "Acme", exact: true });
    await acme.getByText("서명이 맞지 않아 받지 못해요", { exact: false }).waitFor();
    const nav = page.getByRole("navigation", { name: settings.nav.label });
    await nav
      .getByRole("link", { name: settings.pages.connections })
      .getByText(settings.nav.problem)
      .waitFor();
    await shot(page, "webhook-settings-rows-1280");

    await page
      .getByRole("button", { name: `${settings.connections.webhookAddress} ${settings.change}` })
      .click();
    const addressField = page.getByRole("textbox", { name: settings.webhook.address.field });
    await expect
      .poll(() => addressField.evaluate((el) => el === document.activeElement))
      .toBe(true);
    await page.keyboard.press("Escape");
    await expect.poll(focused).toBe(settings.change);

    await openSettings(page, connectionPath);
    await webhook
      .getByRole("button", { name: settings.webhook.rejected.reenter, exact: true })
      .click();
    const again = webhook.getByRole("textbox", { name: settings.webhook.secret.field });
    await expect.poll(() => again.evaluate((el) => el === document.activeElement)).toBe(true);
    await again.fill("whsec_new");
    await webhook.getByRole("button", { name: settings.webhook.secret.save }).click();
    await webhook.getByText(settings.webhook.status.waiting).waitFor();
    await again.waitFor({ state: "detached" });
    await webhook.getByText(settings.status.saved, { exact: true }).waitFor();

    await webhook.getByRole("button", { name: settings.webhook.off.trigger, exact: true }).click();
    const offDialog = page.getByRole("dialog");
    expect(await offDialog.getByRole("button").allTextContents()).toEqual([
      settings.webhook.off.cancel,
      settings.webhook.off.confirm,
    ]);
    expect(settings.webhook.off.cancel).toBe("그대로 두기");
    await offDialog.getByRole("button", { name: settings.webhook.off.confirm }).click();
    await webhook.getByText(settings.webhook.status.off).waitFor();
    await expect.poll(focused).toContain(settings.webhook.title);
    await openSettings(page, "/settings/connections");
    await page
      .getByRole("group", { name: "Acme", exact: true })
      .getByText(settings.connections.rowOff)
      .waitFor();
  });

  it("400px 에서도 단계와 주소가 가로로 넘치지 않는다", async () => {
    saveCheckedWebhookAddress(db, address, new Date());
    await page.setViewportSize({ width: 400, height: 1000 });
    await openSettings(page, connectionPath);
    await page.getByText(webhookUrl, { exact: true }).waitFor();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      400,
    );
    await shot(page, "webhook-400");
  });
});

describe("Settings 세 번째 리뷰 다듬기(브라우저, GAN-147)", () => {
  const boxOf = async (target: Locator) => {
    const box = await target.boundingBox();
    if (box === null) throw new Error("보이지 않는다");
    return box;
  };

  const cardPadding = (inner: Locator) =>
    inner.evaluate((node) => {
      let card = node.parentElement;
      while (card !== null && getComputedStyle(card).backgroundColor === "rgba(0, 0, 0, 0)") {
        card = card.parentElement;
      }
      if (card === null) throw new Error("카드가 없다");
      const outer = card.getBoundingClientRect();
      const content = node.getBoundingClientRect();
      return { top: content.top - outer.top, bottom: outer.bottom - content.bottom };
    });

  it("바로 할당 라벨을 바꿔 확인하면 '저장했어요'가 그 줄 상태 칸에 떠도 아래 줄이 움직이지 않는다(T1)", async () => {
    resetMapping();
    saveAutoAssignLabel(db, { workspaceId, connection, labelId: toLabelId("label-api") });
    try {
      await page.setViewportSize({ width: 1280, height: 900 });
      await openSettings(page, "/settings/projects");
      const main = page.getByRole("main");
      const below = main.getByRole("link", { name: /^Web/u });
      const before = (await boxOf(below)).y;
      const select = fill(settings.projects.autoLabelSelect, { connection: "Acme" });
      const selectBox = await boxOf(page.getByRole("combobox", { name: select }));
      await pick(page, select, "infra");
      const confirm = page.getByRole("dialog", { name: settings.label.confirmTitle });
      await confirm.getByRole("button", { name: "infra로 바꾸기", exact: true }).click();
      const saved = main.getByRole("status").getByText(settings.status.saved, { exact: true });
      await saved.waitFor();
      expect((await boxOf(below)).y).toBe(before);
      const savedBox = await boxOf(saved);
      expect(savedBox.x + savedBox.width).toBeLessThanOrEqual(selectBox.x + 1);
      expect(
        Math.abs(savedBox.y + savedBox.height / 2 - (selectBox.y + selectBox.height / 2)),
      ).toBeLessThanOrEqual(2);
      await expect.poll(() => getAutoAssignLabel(db, workspaceId, connection)).toBe("label-infra");
    } finally {
      saveAutoAssignLabel(db, { workspaceId, connection, labelId: toLabelId("factory") });
    }
  });

  it("저장소 표 카드의 위·아래 안쪽 여백이 같다(T2)", async () => {
    resetMapping();
    await page.setViewportSize({ width: 1280, height: 900 });
    await openSettings(page, projectPath);
    const table = page.getByRole("table", { name: settings.mapping.routesTitle });
    await table.waitFor();
    const padding = await cardPadding(table);
    expect(padding.top).toBeGreaterThan(0);
    expect(Math.abs(padding.top - padding.bottom)).toBeLessThanOrEqual(1);
  });

  it("메뉴가 있는 저장소 줄을 빼도 '이 저장소로' 열이 옆으로 가지 않는다(T6)", async () => {
    replaceMapping(db, {
      connection,
      trackerProject,
      agent: toAgentId("claude"),
      repos: [
        { project: toRunnerProjectId("fake:acme/web"), isDefault: true, labelId: null },
        { project: toRunnerProjectId("fake:acme/api"), isDefault: false, labelId: null },
      ],
    });
    await page.setViewportSize({ width: 1280, height: 900 });
    await openSettings(page, projectPath);
    const table = page.getByRole("table", { name: settings.mapping.routesTitle });
    const toColumn = table.getByRole("columnheader", { name: settings.mapping.routeTo });
    const before = (await boxOf(toColumn)).x;
    await page
      .getByRole("button", { name: fill(settings.mapping.rowMenu, { repo: "acme/api" }) })
      .click();
    await page.getByRole("menuitem", { name: settings.mapping.remove }).click();
    await expect.poll(() => savedRepos().map((r) => r.project)).toEqual(["fake:acme/web"]);
    await table.getByRole("row").nth(2).waitFor({ state: "detached" });
    expect(Math.abs((await boxOf(toColumn)).x - before)).toBeLessThanOrEqual(1);
  });

  it("저장소 더하기 메뉴는 내용 높이라 마지막 줄과 바닥 줄 사이가 16px 이하이고, 찾는 것이 없을 때만 빈 안내가 자리를 차지한다(T8)", async () => {
    resetMapping();
    await page.setViewportSize({ width: 1280, height: 900 });
    await openSettings(page, projectPath);
    await page
      .getByRole("button", { name: fill(settings.mapping.addLabel, { project: "Web" }) })
      .click();
    const options = page.getByRole("option");
    await options.first().waitFor();
    const last = await boxOf(options.last());
    const footer = await boxOf(
      page.getByText(settings.mapping.pickMissing, { exact: true }).locator(".."),
    );
    expect(footer.y - (last.y + last.height)).toBeLessThanOrEqual(16);
    const list = page.getByRole("listbox");
    const minHeight = await list.evaluate((node) => getComputedStyle(node).minHeight);
    expect(["0px", "auto"]).toContain(minHeight);
    const search = page.getByRole("combobox", { name: settings.mapping.pickSearchLabel });
    const searchBox = await boxOf(search);
    expect(
      await page.evaluate(
        ({ x, y }) => document.elementFromPoint(x, y)?.getAttribute("aria-label") ?? null,
        { x: searchBox.x + 2, y: searchBox.y + 2 },
      ),
    ).toBe(settings.mapping.pickSearchLabel);
    await page
      .getByRole("combobox", { name: settings.mapping.pickSearchLabel })
      .fill("없는-저장소");
    const empty = page.getByText(settings.mapping.pickEmpty, { exact: true });
    await empty.waitFor();
    expect(await empty.evaluate((node) => getComputedStyle(node).position)).toBe("static");
  });
});

function savedRepos() {
  return getMapping(db, connection, trackerProject)?.repos ?? [];
}

async function addRepo(target: Page, project: string, repo: string): Promise<void> {
  await target.getByRole("button", { name: fill(settings.mapping.addLabel, { project }) }).click();
  await target.getByRole("option", { name: new RegExp(`^${repo}`, "u") }).click();
}
