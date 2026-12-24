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
  toTicketKey,
  toTrackerProjectId,
  toTrackerStateId,
} from "@ganger/core";
import type {
  Page as TrackerPage,
  Paged,
  ProjectTicketsScope,
  TrackerLabel,
  TrackerListedTicket,
  TrackerProjectId,
  TrackerTicket,
} from "@ganger/core";
import { FakeTracker } from "@ganger/core/testing";
import {
  SecretBox,
  markTrackerChanged,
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
import { afterAll, beforeAll, beforeEach, onTestFailed } from "vitest";
import type { TestContext } from "vitest";
import shell from "../../apps/web/messages/ko/shell.json" with { type: "json" };
import { connection, fakeKind, trackerProject, workspaceId } from "./browser/fixtures.js";
import { serverFnName, waitForRouterIdle, waitForScreen } from "./navigation-timing.js";
import { startWebServer } from "./web-server.js";

const fakeGhModule = fileURLToPath(new URL("./browser/fake-gh.ts", import.meta.url));
const webRoot = fileURLToPath(new URL("../../apps/web", import.meta.url));
const adaptersModule = join(webRoot, "src/server/adapters.ts");
const resultsDir = fileURLToPath(new URL("../test-results", import.meta.url));

const STREAM_PATH = "/api/change-events/stream";
export const VISIBLE_WITHIN_MS = 3_000;
const SETTLE_MS = 700;

export const runnerId = toRunnerId("runner-a");
export const runnerProject = toRunnerProjectId("fake:acme/web");
export const agent = toAgentId("claude");
const encryptionKey = new Uint8Array(32).fill(7);
const registryKey = "__gangerE2eQueryScreensRegistry";
const secretBoxKey = "__gangerE2eQueryScreensSecretBox";
const virtualAdapters = "\0e2e-query-screens-adapters";

class CountingTracker extends FakeTracker {
  ticketReads = 0;
  labelReads = 0;
  failing = false;
  delayMs = 0;

  override async listProjectTickets(
    projectId: TrackerProjectId,
    scope: ProjectTicketsScope,
    page?: TrackerPage,
  ): Promise<Paged<TrackerListedTicket>> {
    this.ticketReads += 1;
    if (this.delayMs > 0) await new Promise((resolve) => setTimeout(resolve, this.delayMs));
    if (this.failing) throw new AdapterError({ kind: "rate-limited" });
    return super.listProjectTickets(projectId, scope, page);
  }

  override listLabels(projectId: TrackerProjectId): Promise<ReadonlyArray<TrackerLabel>> {
    this.labelReads += 1;
    return super.listLabels(projectId);
  }
}

let dir: string;
export let db: Database;
let web: ViteDevServer;
let baseUrl: string;
let browser: Browser;
export let tracker: CountingTracker;
let nextTicket = 1;

const fakeAdapters: Plugin = {
  name: "e2e-query-screens-adapters",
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

export function setUpQueryScreens(): void {
  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), "ganger-query-screens-"));
    const dbPath = join(dir, "ganger.db");
    db = openDatabase(dbPath);
    migrate(db);
    seed(db);

    tracker = new CountingTracker(fakeKind);
    tracker.labels.set(trackerProject, [{ id: toLabelId("factory"), name: "factory" }]);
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

    const warm = await browser.newPage({ baseURL: baseUrl, locale: "ko-KR" });
    warm.setDefaultTimeout(110_000);
    for (const path of ["/runners", "/tickets", "/"]) {
      await warm.goto(`${path}?ws=${workspaceId}`);
      await warm.waitForLoadState("networkidle");
    }
    await warm.close();
  }, 240_000);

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

  beforeEach(() => {
    recordRunnerCheck(db, {
      runnerId,
      online: true,
      checkedAt: new Date(),
      error: null,
      projects: [{ id: runnerProject, displayName: "acme/web", setupState: "ready" }],
      assignmentBlocked: false,
    });
  });
}

interface Opened {
  page: Page;
  serverCalls: string[];
}

export async function newPage(
  context: TestContext,
  options: { stream: boolean; clock?: boolean },
): Promise<Opened> {
  const browserContext = await browser.newContext({
    baseURL: baseUrl,
    locale: "ko-KR",
    timezoneId: "UTC",
    viewport: { width: 1280, height: 800 },
  });
  const page = await browserContext.newPage();
  page.setDefaultTimeout(30_000);
  if (options.clock === true) await page.clock.install();
  if (!options.stream)
    await page.route(
      (url) => url.pathname === STREAM_PATH,
      (route) => route.abort(),
    );
  const serverCalls: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/_serverFn/")) serverCalls.push(serverFnName(request.url()));
  });
  onTestFailed(async () => {
    mkdirSync(resultsDir, { recursive: true });
    const name = context.task.name.replace(/[^\p{L}\p{N}_-]+/gu, "-");
    await page.screenshot({ path: join(resultsDir, `${name}.png`), fullPage: true });
  });
  return { page, serverCalls };
}

export async function open(
  page: Page,
  path: string,
  screen: "runners" | "tickets" | "runs" | "stats",
): Promise<void> {
  await page.goto(`${path}${path.includes("?") ? "&" : "?"}ws=${workspaceId}`);
  await waitForScreen(page, screen);
  await waitForRouterIdle(page, new URL(path, baseUrl).pathname);
  await page.waitForLoadState("networkidle");
}

export async function settle(page: Page): Promise<void> {
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(SETTLE_MS);
}

export function addTicket(title: string, projectId = trackerProject): TrackerTicket {
  const ticket: TrackerTicket = {
    key: toTicketKey(`ACME-${nextTicket}`),
    title,
    body: "",
    url: `https://tracker.example.com/ACME-${nextTicket}`,
    labels: [],
    project: { id: projectId, name: "Web" },
    state: { id: toTrackerStateId("todo"), name: "Todo", category: "unstarted" },
    updatedAt: new Date(Date.UTC(2026, 10, 17) + nextTicket * 60_000),
  };
  nextTicket += 1;
  tracker.addTicket(ticket);
  markTrackerChanged(db, connection);
  return ticket;
}

export function addUnreadWorkspace(name: string): {
  ws: ReturnType<typeof toWorkspaceId>;
  project: TrackerProjectId;
} {
  const ws = toWorkspaceId(`ws-${name}`);
  const project = toTrackerProjectId(`tp-${name}`);
  saveWorkspace(db, { id: ws, name });
  saveWorkspaceTrackerProject(db, {
    workspaceId: ws,
    connection,
    projectId: project,
    name,
    inProgressStateId: toTrackerStateId("in-progress"),
  });
  return { ws, project };
}

export function railLink(page: Page, name: string) {
  return page.getByRole("navigation", { name: shell.nav.label }).getByRole("link", { name });
}

function seed(database: Database): void {
  const secretBox = new SecretBox(encryptionKey);
  saveTrackerConnection(database, secretBox, {
    id: connection,
    kind: fakeKind,
    name: "Acme",
    config: {},
    secrets: { apiKey: "secret" },
  });
  saveCodeHostConnection(database, secretBox, {
    id: toCodeHostConnectionId("github"),
    kind: toCodeHostKind("github"),
    name: "github",
    config: {},
    secrets: { token: "github_pat_example" },
  });
  saveWorkspace(database, { id: workspaceId, name: "Acme" });
  saveWorkspaceTrackerProject(database, {
    workspaceId,
    connection,
    projectId: trackerProject,
    name: "Web",
    inProgressStateId: toTrackerStateId("in-progress"),
  });
  saveMapping(database, { connection, trackerProject, runnerProject, agent });
  saveAutoAssignLabel(database, { workspaceId, connection, labelId: toLabelId("factory") });
  saveRunner(database, {
    id: runnerId,
    kind: toRunnerKind("fake"),
    name: "runner-a",
    config: {},
    capacity: 4,
  });
}
