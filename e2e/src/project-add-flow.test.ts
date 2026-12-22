import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  AdapterError,
  AdapterRegistry,
  toAgentId,
  toCodeHostKind,
  toLabelId,
  toRunnerId,
  toRunnerKind,
  toRunnerProjectId,
  toTrackerConnectionId,
  toTrackerProjectId,
  toTrackerStateId,
} from "@ganger/core";
import type { TrackerProject } from "@ganger/core";
import { FakeTracker } from "@ganger/core/testing";
import {
  SecretBox,
  getMapping,
  migrate,
  openDatabase,
  recordRunnerCheck,
  saveAutoAssignLabel,
  saveCodeHostConnection,
  saveMapping,
  saveRunner,
  saveTrackerConnection,
  saveWorkspace,
  saveWorkspaceTrackerProject,
  toCodeHostConnectionId,
  toWorkspaceId,
} from "@ganger/db";
import type { Database } from "@ganger/db";
import { chromium } from "playwright-core";
import type { Browser, Page } from "playwright-core";
import type { Plugin, ViteDevServer } from "vite";
import { afterAll, beforeAll, describe, expect, it, onTestFailed, onTestFinished } from "vitest";
import type { TestContext } from "vitest";
import settingsJson from "../../apps/web/messages/ko/settings.json" with { type: "json" };
import { connection, fakeKind, workspaceId } from "./browser/fixtures.js";
import { waitForScreenQuerySettled } from "./query-settled.js";
import { startWebServer } from "./web-server.js";

const webRoot = fileURLToPath(new URL("../../apps/web", import.meta.url));
const adaptersModule = join(webRoot, "src/server/adapters.ts");
const fakeAdaptersModule = fileURLToPath(new URL("./browser/fake-adapters.ts", import.meta.url));
const resultsDir = fileURLToPath(new URL("../test-results", import.meta.url));

const registryKey = "__gangerE2eProjectAddRegistry";
const virtualAdapters = "\0e2e-project-add-adapters";
const encryptionKey = new Uint8Array(32).fill(7);
const projects = settingsJson.projects;
const project = settingsJson.project;
const broken = toTrackerConnectionId("conn-initech");
const otherWorkspace = toWorkspaceId("ws-globex");
const runnerId = toRunnerId("runner-a");
const billing = toTrackerProjectId("tp-billing");
const mapping = settingsJson.mapping;

const teams = {
  web: { id: "team-web", name: "Web Platform", key: "WEB" },
  growth: { id: "team-growth", name: "Growth", key: "GRO" },
  ops: { id: "team-ops", name: "Operations", key: "OPS" },
};

class CountingTracker extends FakeTracker {
  reads = 0;
  down = false;

  override listProjects(): Promise<ReadonlyArray<TrackerProject>> {
    this.reads += 1;
    return this.down
      ? Promise.reject(new AdapterError({ kind: "network" }))
      : Promise.resolve([...this.projects]);
  }
}

const acmeTracker = new CountingTracker(fakeKind);
const brokenTracker = new CountingTracker(fakeKind);

let dir: string;
let db: Database;
let web: ViteDevServer;
let baseUrl: string;
let browser: Browser;

const fakeAdapters: Plugin = {
  name: "e2e-fake-adapters",
  enforce: "pre",
  async resolveId(source, importer, options) {
    if (importer === undefined || !source.endsWith("/adapters")) return null;
    const resolved = await this.resolve(source, importer, { ...options, skipSelf: true });
    return resolved?.id === adaptersModule ? virtualAdapters : null;
  },
  load(id) {
    if (id !== virtualAdapters) return null;
    return [
      `export * from ${JSON.stringify(fakeAdaptersModule)};`,
      `export function getAdapterRegistry() { return globalThis[${JSON.stringify(registryKey)}]; }`,
    ].join("\n");
  },
};

function catalogProject(id: string, name: string, projectTeams: ReadonlyArray<typeof teams.web>) {
  return {
    id: toTrackerProjectId(id),
    name,
    url: `https://tracker.example.com/projects/${id}`,
    teams: projectTeams,
  };
}

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "ganger-project-add-"));
  const dbPath = join(dir, "ganger.db");
  db = openDatabase(dbPath);
  migrate(db);
  seed(db);
  acmeTracker.projects.push(
    catalogProject("tp-web", "Web", [teams.web]),
    catalogProject("tp-docs", "Docs", [teams.web]),
    catalogProject("tp-billing", "Billing", [teams.growth, teams.ops]),
    catalogProject("tp-mobile", "Mobile", [teams.growth]),
  );
  acmeTracker.labels.set(billing, [{ id: toLabelId("lb-gateway"), name: "gateway" }]);
  brokenTracker.down = true;
  Object.assign(globalThis, {
    [registryKey]: new AdapterRegistry().registerTracker({
      kind: fakeKind,
      create: (config: unknown) =>
        JSON.stringify(config).includes("initech") ? brokenTracker : acmeTracker,
    }),
  });
  process.env["DATABASE_PATH"] = dbPath;
  process.env["ENCRYPTION_KEY"] = Buffer.from(encryptionKey).toString("base64");
  ({ server: web, baseUrl } = await startWebServer({
    plugins: [fakeAdapters],
    cacheDir: join(dir, "vite-cache"),
  }));
  browser = await chromium.launch({ channel: "chrome" });
  const warm = await browser.newPage({ baseURL: baseUrl, locale: "ko-KR" });
  warm.setDefaultTimeout(110_000);
  await warm.goto(`/settings/projects?ws=${workspaceId}`);
  await waitForScreenQuerySettled(warm, []);
  await warm.close();
}, 240_000);

afterAll(async () => {
  await browser?.close();
  await web?.close();
  db?.$client.close();
  delete process.env["DATABASE_PATH"];
  delete process.env["ENCRYPTION_KEY"];
  Reflect.deleteProperty(globalThis, registryKey);
  if (dir !== undefined) rmSync(dir, { recursive: true, force: true });
});

describe("트래커 프로젝트 넣기 목록(브라우저, 0239)", () => {
  it("연결·팀으로 묶고, 이 Workspace 와 다른 Workspace 에 있는 프로젝트는 이유와 함께 누를 수 없게 둔다", async (context) => {
    const page = await newPage(context);
    const list = await openCandidates(page);
    const acme = list.getByRole("region", {
      name: fill(projects.groupTitle, { connection: "Acme" }),
    });
    await acme.getByText(projects.readNow).waitFor();
    const text = await acme.innerText();
    expect(text.indexOf(fill(projects.team, { team: "Growth" }))).toBeLessThan(
      text.indexOf(fill(projects.team, { team: "Web Platform" })),
    );
    expect(text.indexOf("Billing")).toBeLessThan(
      text.indexOf(fill(projects.team, { team: "Web Platform" })),
    );
    const billing = acme.getByRole("listitem").filter({ hasText: "Billing" });
    await billing.getByText(fill(projects.moreTeams, { count: "1" })).waitFor();
    const web = acme
      .getByRole("listitem")
      .filter({ hasText: "Web" })
      .filter({ hasNotText: "Platform" });
    await web.getByText(projects.inThis).waitFor();
    expect(await web.getByRole("button").count()).toBe(0);
    const mobile = acme.getByRole("listitem").filter({ hasText: "Mobile" });
    await mobile.getByText(fill(projects.inOtherWorkspace, { workspace: "Globex" })).waitFor();
    expect(await mobile.getByRole("button").count()).toBe(0);
  }, 120_000);

  it("찾기 칸은 프로젝트 이름과 팀 이름으로 좁힌다", async (context) => {
    const page = await newPage(context);
    const list = await openCandidates(page);
    const acme = list.getByRole("region", {
      name: fill(projects.groupTitle, { connection: "Acme" }),
    });
    await acme.getByText(projects.readNow).waitFor();
    const search = list.getByRole("searchbox", { name: projects.searchLabel });
    await expect
      .poll(() => page.evaluate(() => document.activeElement?.getAttribute("type")))
      .toBe("search");
    await search.fill("operations");
    await expect.poll(() => acme.getByRole("listitem").allInnerTexts()).toHaveLength(1);
    await acme.getByRole("listitem").filter({ hasText: "Billing" }).waitFor();
    await search.fill("docs");
    await expect.poll(() => acme.getByRole("listitem").allInnerTexts()).toHaveLength(1);
    await acme.getByRole("listitem").filter({ hasText: "Docs" }).waitFor();
    await search.fill("nothing-like-this");
    await acme.getByText(projects.noMatch).waitFor();
  }, 120_000);

  it("읽지 못한 연결은 그 자리에 이유와 다시 읽기를 보이고, 다시 읽으면 목록을 보인다", async (context) => {
    brokenTracker.down = true;
    const page = await newPage(context);
    await page.goto(`/settings/projects?ws=${workspaceId}`);
    await waitForScreenQuerySettled(page, ["settings"]);
    const before = await quietReads(brokenTracker);
    const list = await openCandidates(page);
    const initech = list.getByRole("region", {
      name: fill(projects.groupTitle, { connection: "Initech" }),
    });
    await initech.getByText(fill(projects.readFailed, { connection: "Initech" })).waitFor();
    expect(brokenTracker.reads).toBeGreaterThan(before);
    expect(await initech.getByText(projects.noneToAdd).count()).toBe(0);
    const acme = list.getByRole("region", {
      name: fill(projects.groupTitle, { connection: "Acme" }),
    });
    await acme.getByRole("listitem").filter({ hasText: "Docs" }).waitFor();

    brokenTracker.down = false;
    brokenTracker.projects.splice(0, brokenTracker.projects.length);
    await initech
      .getByRole("button", { name: fill(projects.rereadLabel, { connection: "Initech" }) })
      .click();
    await initech.getByText(projects.noneToAdd).waitFor();
    await initech.getByText(projects.createInTracker).waitFor();
    brokenTracker.down = true;
  }, 120_000);

  it("열 때마다 트래커에서 새로 읽어 그 사이 생긴 프로젝트를 보인다", async (context) => {
    const page = await newPage(context);
    let list = await openCandidates(page);
    const acmeName = fill(projects.groupTitle, { connection: "Acme" });
    await list.getByRole("region", { name: acmeName }).getByText(projects.readNow).waitFor();
    const reads = acmeTracker.reads;
    acmeTracker.projects.push(catalogProject("tp-reports", "Reports", [teams.ops]));
    await page
      .getByRole("main")
      .getByRole("button", { name: settingsJson.close, exact: true })
      .click();
    list = await openCandidates(page);
    await list
      .getByRole("region", { name: acmeName })
      .getByRole("listitem")
      .filter({ hasText: "Reports" })
      .waitFor();
    expect(acmeTracker.reads).toBeGreaterThan(reads);
  }, 120_000);

  it("넣으면 그 프로젝트 상세로 옮기고 맨 위에 진행 줄을 보이며, 같은 말의 토스트를 띄우지 않고 포커스를 진행 줄(링 없음)에 두고, 빈 저장소 카드의 위·아래 안쪽 여백이 같다(GAN-147 T2·T5)", async (context) => {
    const page = await newPage(context);
    const list = await openCandidates(page);
    const acme = list.getByRole("region", {
      name: fill(projects.groupTitle, { connection: "Acme" }),
    });
    await acme
      .getByRole("listitem")
      .filter({ hasText: "Docs" })
      .getByRole("button", { name: projects.add })
      .click();
    await page.waitForURL((url) => url.pathname === `/settings/projects/${connection}/tp-docs`);
    const progress = page
      .getByRole("status")
      .filter({ hasText: fill(project.progressAdded, { project: "Docs" }) });
    await progress.waitFor();
    expect(await progress.innerText()).toContain(
      "저장소와 에이전트를 고르면 티켓을 맡길 수 있어요",
    );
    await expect
      .poll(() =>
        progress.evaluate((band) => {
          const active = document.activeElement;
          return active !== null && active !== document.body && band.contains(active);
        }),
      )
      .toBe(true);
    expect(
      await page.evaluate(() =>
        document.activeElement === null
          ? null
          : getComputedStyle(document.activeElement).outlineStyle,
      ),
    ).toBe("none");
    await page.waitForTimeout(500);
    expect(
      await page
        .getByRole("region", { name: "알림" })
        .getByText(fill(projects.added, { project: "Docs" }))
        .count(),
    ).toBe(0);

    const empty = page.getByText(mapping.noRepoYet, { exact: true });
    await empty.waitFor();
    const padding = await empty.evaluate((node) => {
      let card = node.parentElement;
      while (card !== null && getComputedStyle(card).backgroundColor === "rgba(0, 0, 0, 0)") {
        card = card.parentElement;
      }
      if (card === null) throw new Error("카드가 없다");
      const outer = card.getBoundingClientRect();
      const content = node.getBoundingClientRect();
      return { top: content.top - outer.top, bottom: outer.bottom - content.bottom };
    });
    expect(padding.top).toBeGreaterThan(0);
    expect(Math.abs(padding.top - padding.bottom)).toBeLessThanOrEqual(1);
  }, 120_000);
});

describe("저장소 고르기와 티켓이 가는 저장소(브라우저, 0239)", () => {
  it("찾기 팝오버는 비슷한 이름을 맨 위에, 나머지를 계정별로 보이고 키보드로 고르고 닫으며, 표와 줄 메뉴로 라벨·기본·빼기를 바꾼다", async (context) => {
    const page = await newPage(context);
    await page.goto(`/settings/projects/${connection}/${billing}?ws=${workspaceId}`);
    await waitForScreenQuerySettled(page, ["settings"]);
    await page.getByRole("combobox", { name: mapping.agent }).click();
    await page.getByRole("option", { name: "Claude Code", exact: true }).click();

    const trigger = page.getByRole("button", {
      name: fill(mapping.addFirstLabel, { project: "Billing" }),
    });
    await trigger.click();
    const picker = page.getByRole("dialog");
    await picker.waitFor();
    await expect
      .poll(() => page.evaluate(() => document.activeElement?.getAttribute("aria-label")))
      .toBe(mapping.pickSearchLabel);
    const text = await picker.innerText();
    const order = [
      mapping.pickSimilar,
      "billing-api",
      "Acme",
      "docs",
      "web",
      "beta",
      "Payments",
      mapping.pickOtherOwner,
      "tools",
    ];
    let from = 0;
    for (const part of order) {
      const at = text.indexOf(part, from);
      expect({ part, found: at >= 0 }).toEqual({ part, found: true });
      from = at + part.length;
    }
    await picker
      .getByRole("option", { name: /^web/u })
      .getByText("acme/web · runner-a · Web")
      .waitFor();
    await picker.getByRole("link", { name: mapping.pickToRunners }).waitFor();

    await page.keyboard.type("doc");
    await expect.poll(() => picker.getByRole("option").count()).toBe(1);
    await page.keyboard.press("Enter");
    await picker.waitFor({ state: "detached" });
    const table = page.getByRole("table", { name: mapping.routesTitle });
    await table
      .getByRole("row")
      .filter({ hasText: mapping.otherTickets })
      .filter({ hasText: "docs" })
      .waitFor();

    const more = page.getByRole("button", { name: fill(mapping.addLabel, { project: "Billing" }) });
    await more.click();
    await page.keyboard.type("we");
    await page.keyboard.press("Escape");
    await picker.waitFor({ state: "detached" });
    await expect
      .poll(() => page.evaluate(() => document.activeElement?.getAttribute("aria-label")))
      .toBe(fill(mapping.addLabel, { project: "Billing" }));

    await more.click();
    await picker.getByRole("option", { name: /^web/u }).click();
    const webRow = table.getByRole("row").filter({ hasText: "acme/web" });
    await webRow.getByText(mapping.pickLabelHint).waitFor();
    await webRow.getByRole("combobox", { name: fill(mapping.repoLabel, { repo: "web" }) }).click();
    await page.getByRole("option", { name: "gateway", exact: true }).click();
    await webRow.getByText(fill(mapping.labelRoute, { label: "gateway" })).waitFor();
    const rows = await table.getByRole("row").allInnerTexts();
    expect(rows.findIndex((row) => row.includes("gateway"))).toBeLessThan(
      rows.findIndex((row) => row.includes(mapping.otherTickets)),
    );
    await expect.poll(() => getMapping(db, connection, billing)?.repos.length ?? 0).toBe(2);

    await webRow.getByRole("button", { name: fill(mapping.rowMenu, { repo: "web" }) }).click();
    await page.getByRole("menuitem", { name: mapping.changeLabel }).click();
    await webRow
      .getByRole("combobox", { name: fill(mapping.repoLabel, { repo: "web" }) })
      .waitFor();
    await page.keyboard.press("Escape");

    await webRow.getByRole("button", { name: fill(mapping.rowMenu, { repo: "web" }) }).click();
    await page.getByRole("menuitem", { name: mapping.makeDefault }).click();
    await expect
      .poll(() => getMapping(db, connection, billing)?.repos.find((r) => r.isDefault)?.project)
      .toBe("github:acme/web");
    const docsRow = table.getByRole("row").filter({ hasText: "Acme/docs" });
    await docsRow.getByRole("button", { name: fill(mapping.rowMenu, { repo: "docs" }) }).click();
    const remove = page.getByRole("menuitem", { name: mapping.remove });
    expect(await remove.getAttribute("data-tone")).toBe("danger");
    await remove.click();
    await expect
      .poll(() => getMapping(db, connection, billing)?.repos.map((r) => r.project))
      .toEqual(["github:acme/web"]);

    await more.click();
    await picker.getByRole("link", { name: mapping.pickToRunners }).click();
    await page.waitForURL(
      (url) => url.pathname === "/runners" && url.searchParams.get("ws") === workspaceId,
    );
  }, 120_000);
});

async function quietReads(tracker: CountingTracker): Promise<number> {
  let last = -1;
  while (last !== tracker.reads) {
    last = tracker.reads;
    await new Promise((resolve) => setTimeout(resolve, 2500));
  }
  return last;
}

async function openCandidates(page: Page) {
  if (!new URL(page.url()).pathname.startsWith("/settings/projects")) {
    await page.goto(`/settings/projects?ws=${workspaceId}`);
    await waitForScreenQuerySettled(page, ["settings"]);
  }
  await page.getByRole("button", { name: projects.open }).click();
  const list = page.getByRole("group", { name: projects.candidates });
  await list.getByRole("searchbox", { name: projects.searchLabel }).waitFor();
  return list;
}

function fill(message: string, values: Record<string, string>): string {
  return message.replace(/\{(\w+)\}/g, (all, name: string) => values[name] ?? all);
}

async function newPage(context: TestContext): Promise<Page> {
  const browserContext = await browser.newContext({
    baseURL: baseUrl,
    locale: "ko-KR",
    timezoneId: "UTC",
    viewport: { width: 1280, height: 900 },
  });
  const page = await browserContext.newPage();
  page.setDefaultTimeout(30_000);
  onTestFinished(() => browserContext.close());
  onTestFailed(async () => {
    mkdirSync(resultsDir, { recursive: true });
    const name = context.task.name.replace(/[^\p{L}\p{N}_-]+/gu, "-");
    await page.screenshot({ path: join(resultsDir, `${name}.png`), fullPage: true });
  });
  return page;
}

function seed(target: Database): void {
  const box = new SecretBox(encryptionKey);
  saveTrackerConnection(target, box, {
    id: connection,
    kind: fakeKind,
    name: "Acme",
    config: {},
    secrets: { apiKey: "acme" },
  });
  saveTrackerConnection(target, box, {
    id: broken,
    kind: fakeKind,
    name: "Initech",
    config: {},
    secrets: { apiKey: "initech" },
  });
  saveCodeHostConnection(target, box, {
    id: toCodeHostConnectionId("github"),
    kind: toCodeHostKind("github"),
    name: "github",
    config: {},
    secrets: { token: "github_pat_example" },
  });
  saveWorkspace(target, { id: workspaceId, name: "Acme" });
  saveWorkspace(target, { id: otherWorkspace, name: "Globex" });
  saveWorkspaceTrackerProject(target, {
    workspaceId,
    connection,
    projectId: toTrackerProjectId("tp-web"),
    name: "Web",
    inProgressStateId: toTrackerStateId("in-progress"),
  });
  saveAutoAssignLabel(target, { workspaceId, connection, labelId: toLabelId("factory") });
  saveMapping(target, {
    connection,
    trackerProject: toTrackerProjectId("tp-web"),
    runnerProject: toRunnerProjectId("github:acme/web"),
    agent: toAgentId("claude"),
  });
  saveWorkspaceTrackerProject(target, {
    workspaceId,
    connection,
    projectId: billing,
    name: "Billing",
    inProgressStateId: null,
  });
  saveWorkspaceTrackerProject(target, {
    workspaceId: otherWorkspace,
    connection,
    projectId: toTrackerProjectId("tp-mobile"),
    name: "Mobile",
    inProgressStateId: null,
  });
  saveRunner(target, {
    id: runnerId,
    kind: toRunnerKind("fake"),
    name: "runner-a",
    config: {},
    capacity: 1,
  });
  recordRunnerCheck(target, {
    runnerId,
    online: true,
    checkedAt: new Date(),
    error: null,
    projects: [
      { id: toRunnerProjectId("github:acme/web"), displayName: "web", setupState: "ready" },
      { id: toRunnerProjectId("github:Acme/docs"), displayName: "docs", setupState: "ready" },
      {
        id: toRunnerProjectId("github:beta/payments"),
        displayName: "Payments",
        setupState: "ready",
      },
      {
        id: toRunnerProjectId("github:beta/billing-api"),
        displayName: "billing-api",
        setupState: "ready",
      },
      { id: toRunnerProjectId("local/tools"), displayName: "tools", setupState: "ready" },
    ],
    assignmentBlocked: false,
  });
}
