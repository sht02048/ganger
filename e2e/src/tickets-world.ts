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
  toTicketKey,
  toTrackerProjectId,
  toTrackerStateId,
} from "@ganger/core";
import type { RunId, TicketKey } from "@ganger/core";
import { FakeTracker } from "@ganger/core/testing";
import {
  SecretBox,
  assignRun,
  changeRunState,
  migrate,
  openDatabase,
  recordRunnerCheck,
  replaceMapping,
  saveAutoAssignLabel,
  saveCodeHostConnection,
  saveRunner,
  saveTrackerConnection,
  saveWorkspace,
  saveWorkspaceTrackerProject,
  toCodeHostConnectionId,
  toWorkspaceId,
} from "@ganger/db";
import type { Database } from "@ganger/db";
import { chromium } from "playwright-core";
import type { Browser, BrowserContext, Page } from "playwright-core";
import type { Plugin, ViteDevServer } from "vite";
import { afterAll, beforeAll, beforeEach, onTestFailed } from "vitest";
import { connection, fakeKind, trackerProject, workspaceId } from "./browser/fixtures.js";
import { startWebServer } from "./web-server.js";

const fakeGhModule = fileURLToPath(new URL("./browser/fake-gh.ts", import.meta.url));
const webRoot = fileURLToPath(new URL("../../apps/web", import.meta.url));
const adaptersModule = join(webRoot, "src/server/adapters.ts");
const resultsDir = fileURLToPath(new URL("../test-results", import.meta.url));

export const runnerId = toRunnerId("runner-a");
const runnerProject = toRunnerProjectId("fake:acme/web");
export const apiRepo = toRunnerProjectId("fake:acme/api");
const apiLabel = toLabelId("label-api");
export const labeledTicket = 3;
export const agent = toAgentId("claude");
export const opsWorkspace = toWorkspaceId("ws-ops");
export const opsProject = toTrackerProjectId("tp-ops");
export const opsRepo = toRunnerProjectId("fake:acme/ops");
const opsTicketCount = 3;
const encryptionKey = new Uint8Array(32).fill(7);
export const trackerReadLimit = 1000;
const registryKey = "__gangerE2eTicketsRegistry";
const secretBoxKey = "__gangerE2eTicketsSecretBox";
const virtualAdapters = "\0e2e-tickets-adapters";

let dir: string;
export let db: Database;
let web: ViteDevServer;
let baseUrl: string;
let browser: Browser;
export let page: Page;
export let tracker: FakeTracker;
const fakeAdapters: Plugin = {
  name: "e2e-tickets-adapters",
  enforce: "pre",
  async resolveId(source, importer, options) {
    if (importer === undefined || !source.endsWith("/adapters")) return null;
    const resolved = await this.resolve(source, importer, { ...options, skipSelf: true });
    return resolved?.id === adaptersModule ? virtualAdapters : null;
  },
  load(id) {
    if (id !== virtualAdapters) return null;
    return [
      `export function getAdapterRegistry() { return globalThis[${JSON.stringify(registryKey)}]; }`,
      `export function getSecretBox() { return globalThis[${JSON.stringify(secretBoxKey)}]; }`,
      `export { getGitHubAuth } from ${JSON.stringify(fakeGhModule)};`,
    ].join("\n");
  },
};

export function setUpTickets(): void {
  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), "ganger-tickets-"));
    const dbPath = join(dir, "ganger.db");
    db = openDatabase(dbPath);
    migrate(db);
    seed(db);

    tracker = new FakeTracker(fakeKind);
    for (let i = 1; i <= trackerReadLimit + 1; i += 1) {
      tracker.addTicket({
        key: toTicketKey(`ACME-${i}`),
        title: `Ticket number ${i}`,
        body: "",
        url: `https://tracker.example.com/ACME-${i}`,
        labels: i === labeledTicket ? [{ id: apiLabel, name: "api" }] : [],
        project: { id: trackerProject, name: "Web" },
        state: { id: toTrackerStateId("todo"), name: "Todo", category: "unstarted" },
        updatedAt: new Date(Date.UTC(2026, 10, 17) - i * 60_000),
      });
    }
    for (let i = 1; i <= opsTicketCount; i += 1) {
      tracker.addTicket({
        key: toTicketKey(`OPS-${i}`),
        title: `Ops ticket ${i}`,
        body: "",
        url: `https://tracker.example.com/OPS-${i}`,
        labels: [],
        project: { id: opsProject, name: "Ops" },
        state: { id: toTrackerStateId("todo"), name: "Todo", category: "unstarted" },
        updatedAt: new Date(Date.UTC(2026, 10, 17) - i * 60_000),
      });
    }
    Object.assign(globalThis, {
      [registryKey]: new AdapterRegistry().registerTracker({
        kind: fakeKind,
        create: () => tracker,
      }),
      [secretBoxKey]: new SecretBox(encryptionKey),
    });

    process.env["DATABASE_PATH"] = dbPath;
    process.env["ENCRYPTION_KEY"] = Buffer.from(encryptionKey).toString("base64");
    ({ server: web, baseUrl } = await startWebServer({
      plugins: [fakeAdapters],
    }));

    browser = await chromium.launch({ channel: "chrome" });
  }, 120_000);

  afterAll(async () => {
    await browser?.close();
    await web?.close();
    db?.$client.close();
    delete process.env["DATABASE_PATH"];
    delete process.env["ENCRYPTION_KEY"];
    Reflect.deleteProperty(globalThis, registryKey);
    Reflect.deleteProperty(globalThis, secretBoxKey);
    if (dir !== undefined) rmSync(dir, { recursive: true, force: true });
  });

  beforeEach(async (context) => {
    const browserContext: BrowserContext = await browser.newContext({
      baseURL: baseUrl,
      locale: "ko-KR",
      timezoneId: "UTC",
      viewport: { width: 1280, height: 720 },
    });
    page = await browserContext.newPage();
    page.setDefaultTimeout(30_000);
    const current = page;
    onTestFailed(async () => {
      mkdirSync(resultsDir, { recursive: true });
      const name = context.task.name.replace(/[^\p{L}\p{N}_-]+/gu, "-");
      await current.screenshot({ path: join(resultsDir, `${name}.png`), fullPage: true });
    });
  });
}

export function ticketUrl(key: string): string {
  const sel = encodeURIComponent(JSON.stringify(JSON.stringify([connection, key])));
  return `/tickets?ws=${workspaceId}&sel=${sel}`;
}

export function assignQueued(key: TicketKey, now?: Date): RunId {
  const assigned = assignRun(db, {
    ticket: { connection, key },
    trackerProject,
    runnerProject,
    agent,
    runnerId,
    ...(now === undefined ? {} : { now }),
  });
  if (!assigned.ok) throw new Error(`assign ${key} failed: ${assigned.reason}`);
  return assigned.run.id;
}

export function endCanceled(id: RunId, now: Date): void {
  const ended = changeRunState(
    db,
    id,
    { to: "ended", agentResult: "canceled", prState: "none" },
    now,
  );
  if (!ended.ok) throw new Error(`end ${id} failed`);
}

export function fill(message: string, values: Record<string, string>): string {
  return message.replace(/\{(\w+)\}/g, (all, name: string) => values[name] ?? all);
}

export async function focused(): Promise<string | null> {
  const active = page.locator(":focus");
  return (await active.count()) === 0 ? null : active.first().textContent();
}

function seed(db: Database): void {
  saveTrackerConnection(db, new SecretBox(encryptionKey), {
    id: connection,
    kind: fakeKind,
    name: "Acme",
    config: {},
    secrets: { apiKey: "secret" },
  });
  saveCodeHostConnection(db, new SecretBox(encryptionKey), {
    id: toCodeHostConnectionId("github"),
    kind: toCodeHostKind("github"),
    name: "github",
    config: {},
    secrets: { token: "github_pat_example" },
  });
  saveWorkspace(db, { id: workspaceId, name: "Acme" });
  saveWorkspaceTrackerProject(db, {
    workspaceId,
    connection,
    projectId: trackerProject,
    name: "Web",
    inProgressStateId: toTrackerStateId("in-progress"),
  });
  replaceMapping(db, {
    connection,
    trackerProject,
    agent,
    repos: [
      { project: runnerProject, isDefault: true, labelId: null },
      { project: apiRepo, isDefault: false, labelId: apiLabel },
    ],
  });
  saveAutoAssignLabel(db, { workspaceId, connection, labelId: toLabelId("factory") });
  saveWorkspace(db, { id: opsWorkspace, name: "Ops" }, new Date(Date.now() + 60_000));
  saveWorkspaceTrackerProject(db, {
    workspaceId: opsWorkspace,
    connection,
    projectId: opsProject,
    name: "Ops",
    inProgressStateId: toTrackerStateId("in-progress"),
  });
  replaceMapping(db, {
    connection,
    trackerProject: opsProject,
    agent,
    repos: [{ project: opsRepo, isDefault: true, labelId: null }],
  });
  saveRunner(db, {
    id: runnerId,
    kind: toRunnerKind("fake"),
    name: "runner-a",
    config: {},
    capacity: 4,
  });
  recordRunnerCheck(db, {
    runnerId,
    online: true,
    checkedAt: new Date(),
    error: null,
    projects: [
      { id: runnerProject, displayName: "acme/web", setupState: "ready" as const },
      { id: apiRepo, displayName: "acme/api", setupState: "ready" as const },
      { id: opsRepo, displayName: "acme/ops", setupState: "ready" as const },
    ],
    assignmentBlocked: false,
  });
}

export async function hydrated(target: Page): Promise<void> {
  await target.waitForFunction(() => "__TSR_ROUTER__" in globalThis);
  await target.waitForLoadState("networkidle");
}
