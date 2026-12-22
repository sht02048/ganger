import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  AdapterRegistry,
  toAgentId,
  toCodeHostKind,
  toLabelId,
  toRunnerId,
  toRunnerKind,
  toRunnerProjectId,
  toTrackerProjectId,
  toTrackerStateId,
} from "@ganger/core";
import { FakeTracker } from "@ganger/core/testing";
import {
  SecretBox,
  getMapping,
  listWorkspaces,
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
} from "@ganger/db";
import type { Database } from "@ganger/db";
import { chromium } from "playwright-core";
import type { Browser, Page } from "playwright-core";
import type { Plugin, ViteDevServer } from "vite";
import { afterAll, beforeAll, describe, expect, it, onTestFailed } from "vitest";
import type { TestContext } from "vitest";
import domainJson from "../../apps/web/messages/ko/domain.json" with { type: "json" };
import settingsJson from "../../apps/web/messages/ko/settings.json" with { type: "json" };
import shellJson from "../../apps/web/messages/ko/shell.json" with { type: "json" };
import { connection, fakeKind, trackerProject, workspaceId } from "./browser/fixtures.js";
import { waitForScreenQuerySettled } from "./query-settled.js";
import { startWebServer } from "./web-server.js";

const webRoot = fileURLToPath(new URL("../../apps/web", import.meta.url));
const adaptersModule = join(webRoot, "src/server/adapters.ts");
const fakeAdaptersModule = fileURLToPath(new URL("./browser/fake-adapters.ts", import.meta.url));
const resultsDir = fileURLToPath(new URL("../test-results", import.meta.url));

const runnerId = toRunnerId("runner-a");
const webRepo = toRunnerProjectId("fake:acme/web");
const registryKey = "__gangerE2eMappingUnsavedRegistry";
const virtualAdapters = "\0e2e-mapping-unsaved-adapters";
const encryptionKey = new Uint8Array(32).fill(7);
const settings = settingsJson;
const mapping = settingsJson.mapping;
const freeProjects = [
  { id: toTrackerProjectId("tp-operator"), name: "Operator" },
  { id: toTrackerProjectId("tp-agent-first"), name: "AgentFirst" },
  { id: toTrackerProjectId("tp-repo-first"), name: "RepoFirst" },
  { id: toTrackerProjectId("tp-half"), name: "Half" },
  { id: toTrackerProjectId("tp-repo-only"), name: "RepoOnly" },
  { id: toTrackerProjectId("tp-columns"), name: "Columns" },
];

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

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "ganger-mapping-unsaved-"));
  const dbPath = join(dir, "ganger.db");
  db = openDatabase(dbPath);
  migrate(db);
  seed(db);
  const tracker = new FakeTracker(fakeKind);
  tracker.projects.push(
    { id: trackerProject, name: "Web", url: "https://tracker.example.com/projects/web" },
    ...freeProjects.map((p) => ({ ...p, url: `https://tracker.example.com/projects/${p.id}` })),
  );
  Object.assign(globalThis, {
    [registryKey]: new AdapterRegistry().registerTracker({
      kind: fakeKind,
      create: () => tracker,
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
  await open(warm, `/settings/projects?ws=${workspaceId}`);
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

describe("연결 편집기는 다 고르지 않은 초안을 남기고 옮길 때 막지 않는다(브라우저, 0237·0239)", () => {
  it("러너에 저장소가 없으면 에이전트만 고르고 Runners 로 가도 막지 않고, 돌아오면 고른 에이전트가 남아 저장소만 고르면 저장된다", async (context) => {
    runnerHas([]);
    const page = await newPage(context);
    const created = await createWorkspace(page, "Operator", "Operator");
    await openProject(page, "Operator");
    await page.getByText(settings.project.noRunnerRepos).waitFor();
    await pickAgent(page);
    await page.getByRole("link", { name: settings.project.toRunners }).click();
    await page.waitForURL(
      (url) => url.pathname === "/runners" && url.searchParams.get("ws") === created,
    );
    expect(await page.getByRole("dialog", { name: settings.leave.title }).count()).toBe(0);

    runnerHas(["acme/web"]);
    await page.goBack();
    await page.waitForURL((url) => url.pathname.startsWith("/settings/projects/"));
    await waitForScreenQuerySettled(page, ["settings"]);
    await expect
      .poll(() => page.getByRole("combobox", { name: mapping.agent }).innerText())
      .toBe(domainJson.agent.claude);
    await page.getByText(settings.project.noRunnerRepos).waitFor({ state: "detached" });
    await addFirstRepo(page, "Operator");
    await page.getByRole("status").getByText(settings.status.saved).first().waitFor();
    await expect.poll(() => savedMapping("Operator")).toEqual(claudeOnWeb);
    await leaveToGeneral(page, created);
  }, 120_000);

  it("에이전트를 먼저 고르고 저장소를 더해도 저장되고 다른 페이지로 옮긴다", async (context) => {
    runnerHas(["acme/web"]);
    const page = await newPage(context);
    const created = await createWorkspace(page, "Agent First", "AgentFirst");
    await openProject(page, "AgentFirst");
    await pickAgent(page);
    await page.getByText(mapping.needRepo).waitFor();
    await addFirstRepo(page, "AgentFirst");
    await page.getByRole("status").getByText(settings.status.saved).first().waitFor();
    await expect.poll(() => savedMapping("AgentFirst")).toEqual(claudeOnWeb);
    await leaveToGeneral(page, created);
  }, 120_000);

  it("저장소를 먼저 더하고 에이전트를 골라도 저장되고 다른 페이지로 옮긴다", async (context) => {
    runnerHas(["acme/web"]);
    const page = await newPage(context);
    const created = await createWorkspace(page, "Repo First", "RepoFirst");
    await openProject(page, "RepoFirst");
    await addFirstRepo(page, "RepoFirst");
    await page.getByText(mapping.needAgent).waitFor();
    await pickAgent(page);
    await page.getByRole("status").getByText(settings.status.saved).first().waitFor();
    await expect.poll(() => savedMapping("RepoFirst")).toEqual(claudeOnWeb);
    await leaveToGeneral(page, created);
  }, 120_000);

  it("저장소만 고르고 에이전트를 안 고르면 표에 저장 전으로 보이고, 떠날 때 확인을 묻는다(F15)", async (context) => {
    runnerHas(["acme/web"]);
    const page = await newPage(context);
    const created = await createWorkspace(page, "Repo Only", "RepoOnly");
    await openProject(page, "RepoOnly");
    await addFirstRepo(page, "RepoOnly");
    const table = page.getByRole("table", { name: mapping.routesTitle });
    await table.getByText(mapping.unsavedRow, { exact: true }).waitFor();
    const nav = page.getByRole("navigation", { name: settings.nav.label });
    await nav.getByRole("link", { name: settings.pages.general }).click();
    const dialog = page.getByRole("dialog", { name: settings.leave.title });
    await dialog.waitFor();
    expect(await page.getByRole("alert").getByText(mapping.needAgent).count()).toBe(0);
    await dialog.getByRole("button", { name: settings.leave.keep, exact: true }).click();
    await dialog.waitFor({ state: "detached" });
    expect(new URL(page.url()).pathname.startsWith("/settings/projects/")).toBe(true);
    await nav.getByRole("link", { name: settings.pages.general }).click();
    await dialog.getByRole("button", { name: settings.leave.discard, exact: true }).click();
    await page.waitForURL(
      (url) => url.pathname === "/settings/general" && url.searchParams.get("ws") === created,
    );
    expect(savedMapping("RepoOnly")).toBeNull();
  }, 120_000);

  it("저장할 수 없는 채 떠나면 저장을 막고 이유를 말하며 닫으면 에이전트 칸으로 가고, 에이전트를 골라 저장 전이 빠져도 표 열이 옆으로 가지 않고 안내 줄은 접힌다(GAN-141 N3·N4·N5)", async (context) => {
    runnerHas(["acme/web"]);
    const page = await newPage(context);
    await createWorkspace(page, "Columns", "Columns");
    await openProject(page, "Columns");
    await addFirstRepo(page, "Columns");
    const table = page.getByRole("table", { name: mapping.routesTitle });
    await table.getByText(mapping.unsavedRow, { exact: true }).waitFor();
    const agent = page.getByRole("combobox", { name: mapping.agent });
    const agentFocused = () => agent.evaluate((node) => node === document.activeElement);
    const nav = page.getByRole("navigation", { name: settings.nav.label });
    const dialog = page.getByRole("dialog", { name: settings.leave.title });

    await nav.getByRole("link", { name: settings.pages.general }).click();
    await dialog.waitFor();
    const save = dialog.getByRole("button", { name: settings.leave.save, exact: true });
    expect(await save.getAttribute("aria-disabled")).toBe("true");
    await save.click({ force: true });
    expect(await dialog.isVisible()).toBe(true);
    await dialog.getByText(settings.leave.needAgent, { exact: true }).waitFor();
    expect(await save.getAttribute("aria-describedby")).toBe(
      await dialog.getByText(settings.leave.needAgent, { exact: true }).getAttribute("id"),
    );
    await dialog.getByRole("button", { name: settings.leave.keep, exact: true }).click();
    await dialog.waitFor({ state: "detached" });
    await expect.poll(agentFocused).toBe(true);

    await nav.getByRole("link", { name: settings.pages.general }).click();
    await dialog.waitFor();
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "detached" });
    await expect.poll(agentFocused).toBe(true);
    expect(new URL(page.url()).pathname.startsWith("/settings/projects/")).toBe(true);

    const toColumnX = async () => (await table.locator("th").nth(1).boundingBox())?.x ?? Number.NaN;
    const before = await toColumnX();
    const needAgentLine = page
      .locator("[data-expand]")
      .filter({ hasText: mapping.needAgent })
      .last();
    expect(await needAgentLine.getAttribute("data-expand")).toBe("open");
    const closing = needAgentLine.evaluate(
      (node) =>
        new Promise<{ property: string; duration: string }>((resolve) => {
          const watch = new MutationObserver(() => {
            if (!(node instanceof HTMLElement) || node.dataset["expand"] !== "closed") return;
            watch.disconnect();
            const style = getComputedStyle(node);
            resolve({ property: style.transitionProperty, duration: style.transitionDuration });
          });
          watch.observe(node, { attributes: true, attributeFilter: ["data-expand"] });
        }),
    );
    await pickAgent(page);
    expect(await closing).toEqual({ property: "grid-template-rows", duration: "0.16s" });
    await table.getByText(mapping.unsavedRow, { exact: true }).waitFor({ state: "detached" });
    await expect.poll(() => savedMapping("Columns")).toEqual(claudeOnWeb);
    expect(Math.abs((await toColumnX()) - before)).toBeLessThanOrEqual(1);
  }, 120_000);

  it("고를 저장소가 있어도 에이전트만 고르고 옮기면 막지 않고, 돌아오면 고른 에이전트가 남아 있다", async (context) => {
    runnerHas(["acme/web"]);
    const page = await newPage(context);
    const created = await createWorkspace(page, "Half", "Half");
    await openProject(page, "Half");
    await pickAgent(page);
    await leaveToGeneral(page, created);
    await page.goBack();
    await page.waitForURL((url) => url.pathname.startsWith("/settings/projects/"));
    await expect
      .poll(() => page.getByRole("combobox", { name: mapping.agent }).innerText())
      .toBe(domainJson.agent.claude);
    expect(savedMapping("Half")).toBeNull();
  }, 120_000);
});

async function createWorkspace(page: Page, name: string, project: string): Promise<string> {
  const copy = shellJson.workspace.create;
  await open(page, `/settings/projects?ws=${workspaceId}`);
  await page.getByRole("button", { name: /Workspace 바꾸기/u }).click();
  await page.getByRole("menuitem", { name: shellJson.workspace.new }).click();
  const dialog = page.getByRole("dialog", { name: copy.title });
  await dialog.getByRole("textbox", { name: copy.name }).fill(name);
  await dialog.getByRole("checkbox", { name: new RegExp(project, "u") }).click();
  await dialog.getByRole("button", { name: copy.submit, exact: true }).click();
  await dialog.waitFor({ state: "hidden" });
  const id = listWorkspaces(db).find((workspace) => workspace.name === name)?.id;
  expect(id).toBeDefined();
  await page.waitForURL(
    (url) => url.pathname === "/settings/projects" && url.searchParams.get("ws") === id,
  );
  await waitForScreenQuerySettled(page, ["settings"]);
  return id ?? "";
}

async function openProject(page: Page, project: string): Promise<void> {
  await page
    .getByRole("main")
    .getByRole("link", { name: new RegExp(`^${project}`, "u") })
    .click();
  await page.waitForURL((url) => url.pathname.startsWith("/settings/projects/"));
  await page.getByRole("combobox", { name: mapping.agent }).waitFor();
}

async function pickAgent(page: Page): Promise<void> {
  await page.getByRole("combobox", { name: mapping.agent }).click();
  await page.getByRole("option", { name: domainJson.agent.claude, exact: true }).click();
}

async function addFirstRepo(page: Page, project: string): Promise<void> {
  await page.getByRole("button", { name: fill(mapping.addFirstLabel, { project }) }).click();
  await page.getByRole("option", { name: /^acme\/web/u }).click();
}

async function leaveToGeneral(page: Page, ws: string): Promise<void> {
  const nav = page.getByRole("navigation", { name: settings.nav.label });
  await nav.getByRole("link", { name: settings.pages.general }).click();
  await page.waitForURL(
    (url) => url.pathname === "/settings/general" && url.searchParams.get("ws") === ws,
  );
  expect(await page.getByRole("dialog", { name: settings.leave.title }).count()).toBe(0);
}

const claudeOnWeb = { agent: "claude", repos: [webRepo] };

function savedMapping(project: string): { agent: string; repos: string[] } | null {
  const id = freeProjects.find((p) => p.name === project)?.id;
  if (id === undefined) throw new Error(`unknown project ${project}`);
  const saved = getMapping(db, connection, id);
  return saved === null
    ? null
    : { agent: saved.agent, repos: saved.repos.map((repo) => repo.project) };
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
  onTestFailed(async () => {
    mkdirSync(resultsDir, { recursive: true });
    const name = context.task.name.replace(/[^\p{L}\p{N}_-]+/gu, "-");
    await page.screenshot({ path: join(resultsDir, `${name}.png`), fullPage: true });
  });
  return page;
}

async function open(page: Page, path: string): Promise<void> {
  await page.goto(path);
  await waitForScreenQuerySettled(page, []);
}

function seed(target: Database): void {
  saveTrackerConnection(target, new SecretBox(encryptionKey), {
    id: connection,
    kind: fakeKind,
    name: "Linear",
    config: {},
    secrets: { apiKey: "secret" },
  });
  saveCodeHostConnection(target, new SecretBox(encryptionKey), {
    id: toCodeHostConnectionId("github"),
    kind: toCodeHostKind("github"),
    name: "github",
    config: {},
    secrets: { token: "github_pat_example" },
  });
  saveWorkspace(target, { id: workspaceId, name: "Acme" });
  saveWorkspaceTrackerProject(target, {
    workspaceId,
    connection,
    projectId: trackerProject,
    name: "Web",
    inProgressStateId: toTrackerStateId("in-progress"),
  });
  saveMapping(target, {
    connection,
    trackerProject,
    runnerProject: webRepo,
    agent: toAgentId("claude"),
  });
  saveAutoAssignLabel(target, { workspaceId, connection, labelId: toLabelId("factory") });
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
    projects: [{ id: webRepo, displayName: "acme/web", setupState: "ready" as const }],
    assignmentBlocked: false,
  });
}

function runnerHas(repos: ReadonlyArray<string>): void {
  recordRunnerCheck(db, {
    runnerId,
    online: true,
    checkedAt: new Date(),
    error: null,
    projects: repos.map((repo) => ({
      id: toRunnerProjectId(`fake:${repo}`),
      displayName: repo,
      setupState: "ready" as const,
    })),
    assignmentBlocked: false,
  });
}
