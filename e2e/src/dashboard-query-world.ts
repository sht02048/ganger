/// <reference lib="dom" />

import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  toAgentId,
  toAgentRef,
  toCodeHostKind,
  toLabelId,
  toPermissionRequestId,
  toQuestionId,
  toRunnerId,
  toRunnerKind,
  toRunnerProjectId,
  toTicketKey,
  toTrackerStateId,
  toWorktreeRef,
} from "@ganger/core";
import type { RunId, TicketKey } from "@ganger/core";
import {
  SecretBox,
  assignRun,
  changeRunState,
  migrate,
  openDatabase,
  recordPermissionWaits,
  recordRunQuestions,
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
import type { Browser, Locator, Page } from "playwright-core";
import type { Plugin, ViteDevServer } from "vite";
import { afterAll, beforeAll, onTestFailed } from "vitest";
import type { TestContext } from "vitest";
import { connection, fakeKind, trackerProject, workspaceId } from "./browser/fixtures.js";
import { serverFnName, waitForRouterIdle } from "./navigation-timing.js";
import { DONE_COLUMN_DAYS } from "@ganger/app/home/model";
import { DAY_MS, calendarDay } from "@ganger/app/time-zone";
import { startWebServer } from "./web-server.js";

const webRoot = fileURLToPath(new URL("../../apps/web", import.meta.url));
const adaptersModule = join(webRoot, "src/server/adapters.ts");
const fakeAdaptersModule = fileURLToPath(new URL("./browser/fake-adapters.ts", import.meta.url));
const resultsDir = fileURLToPath(new URL("../test-results", import.meta.url));

export const STREAM_PATH = "/api/change-events/stream";
export const VISIBLE_WITHIN_MS = 3_000;

export const SETTLE_MS = 1_500;

export const SEOUL = "Asia/Seoul";

const runnerKind = toRunnerKind("fake");
const runnerId = toRunnerId("runner-a");
export const spareRunnerId = toRunnerId("runner-b");
const runnerProject = toRunnerProjectId("fake:acme/web");
const agent = toAgentId("claude");
const encryptionKey = new Uint8Array(32).fill(7);
const projects = [{ id: runnerProject, displayName: "acme/web", setupState: "ready" as const }];

let dir: string;
export let db: Database;
let web: ViteDevServer;
let baseUrl: string;
let browser: Browser;
const runIds = new Map<string, RunId>();

const fakeAdapters: Plugin = {
  name: "e2e-fake-adapters",
  enforce: "pre",
  async resolveId(source, importer, options) {
    if (importer === undefined || !source.endsWith("/adapters")) return null;
    const resolved = await this.resolve(source, importer, { ...options, skipSelf: true });
    return resolved?.id === adaptersModule ? fakeAdaptersModule : null;
  },
};

export const dashboardPath = `/?ws=${workspaceId}`;
export const statsPath = `/stats?ws=${workspaceId}`;

export function setUpDashboardQuery(): void {
  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), "ganger-dashboard-query-"));
    const dbPath = join(dir, "ganger.db");
    db = openDatabase(dbPath);
    migrate(db);
    seed(db);

    process.env["DATABASE_PATH"] = dbPath;
    process.env["ENCRYPTION_KEY"] = Buffer.from(encryptionKey).toString("base64");
    ({ server: web, baseUrl } = await startWebServer({
      plugins: [fakeAdapters],
    }));
    browser = await chromium.launch({ channel: "chrome" });

    const warm = await browser.newPage({ baseURL: baseUrl, locale: "ko-KR" });
    warm.setDefaultTimeout(110_000);
    for (const path of [dashboardPath, statsPath]) {
      await warm.goto(path);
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
    if (dir !== undefined) rmSync(dir, { recursive: true, force: true });
  });
}

interface PageOptions {
  stream?: "open" | "blocked";
  timeZoneCookie?: boolean;
  fakeClock?: boolean;
  browserTimeZone?: string;
}

export async function newPage(
  context: TestContext,
  options: PageOptions = {},
): Promise<{ page: Page; serverCalls: string[] }> {
  const browserContext = await browser.newContext({
    baseURL: baseUrl,
    locale: "ko-KR",
    timezoneId: options.browserTimeZone ?? "UTC",
  });
  if (options.timeZoneCookie !== false) {
    await browserContext.addCookies([{ name: "tz", value: "UTC", url: baseUrl }]);
  }
  const page = await browserContext.newPage();
  page.setDefaultTimeout(30_000);
  if (options.fakeClock === true) await page.clock.install();
  if (options.stream === "blocked") {
    await page.route(`**${STREAM_PATH}**`, (route) => route.abort());
  }
  const serverCalls: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/_serverFn/")) serverCalls.push(serverFnName(request.url()));
  });
  onTestFailed(async () => {
    mkdirSync(resultsDir, { recursive: true });
    const name = context.task.name.replace(/[^\p{L}\p{N}_-]+/gu, "-");
    await page.screenshot({ path: join(resultsDir, `${name}.png`), fullPage: true });
  });
  context.onTestFinished(() => browserContext.close());
  return { page, serverCalls };
}

export async function openDashboard(page: Page): Promise<void> {
  await page.goto(dashboardPath);
  await waitForRouterIdle(page, "/");
}

export function fill(template: string, values: Record<string, string>): string {
  return Object.entries(values).reduce(
    (text, [name, value]) => text.replace(`{${name}}`, value),
    template,
  );
}

function inDoneColumn(at: Date, now: Date, timeZone: string): boolean {
  const today = calendarDay(now, timeZone);
  const day = calendarDay(at, timeZone);
  return day >= today - (DONE_COLUMN_DAYS - 1) * DAY_MS && day <= today;
}

function endedOnlyForOneTimeZone(now: Date): Date {
  const HOUR_MS = 60 * 60_000;
  const differing: Date[] = [];
  for (let hours = 0; hours <= (DONE_COLUMN_DAYS + 2) * 24; hours += 1) {
    const at = new Date(now.getTime() - hours * HOUR_MS - HOUR_MS / 2);
    if (inDoneColumn(at, now, "UTC") !== inDoneColumn(at, now, SEOUL)) differing.push(at);
  }
  const middle = differing[Math.floor(differing.length / 2)];
  if (middle === undefined) throw new Error("no time that only one time zone counts as Done");
  return middle;
}

export function countOf(serverCalls: ReadonlyArray<string>, name: string): number {
  return serverCalls.filter((call) => call === name).length;
}

export function card(target: Page | Locator, key: string): Locator {
  const page = "page" in target ? target.page() : target;
  return target.locator("li[data-run]").filter({ has: page.getByText(key, { exact: true }) });
}

export function runOf(key: string): RunId {
  const run = runIds.get(key);
  if (run === undefined) throw new Error(`no run for ${key}`);
  return run;
}

export function ok(result: { ok: true } | { ok: false; error: unknown }): void {
  if (!result.ok) throw new Error(`state change failed: ${JSON.stringify(result.error)}`);
}

export function assign(key: TicketKey, now: Date = new Date()): RunId {
  const assigned = assignRun(db, {
    ticket: { connection, key },
    trackerProject,
    runnerProject,
    agent,
    runnerId,
    now,
  });
  if (!assigned.ok) throw new Error(`assign ${key} failed: ${assigned.reason}`);
  runIds.set(key, assigned.run.id);
  return assigned.run.id;
}

export function start(run: RunId): void {
  const worktree = `wt-${run}`;
  ok(
    changeRunState(db, run, {
      to: "running",
      started: {
        worktree: toWorktreeRef(worktree),
        branch: `acme/${worktree}`,
        agentRef: toAgentRef(`agent-${worktree}`),
      },
    }),
  );
}

function seed(database: Database): void {
  saveTrackerConnection(database, new SecretBox(encryptionKey), {
    id: connection,
    kind: fakeKind,
    name: "Acme",
    config: {},
    secrets: { apiKey: "secret" },
  });
  saveCodeHostConnection(database, new SecretBox(encryptionKey), {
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
  for (const [id, capacity] of [
    [runnerId, 8],
    [spareRunnerId, 1],
  ] as const) {
    saveRunner(database, { id, kind: runnerKind, name: id, config: {}, capacity });
    recordRunnerCheck(database, {
      runnerId: id,
      online: true,
      checkedAt: new Date(),
      error: null,
      projects,
      assignmentBlocked: false,
    });
  }

  const questionRun = assign(toTicketKey("ACME-1"));
  start(questionRun);
  ok(changeRunState(database, questionRun, { to: "waiting-for-input" }));
  recordRunQuestions(database, questionRun, [
    {
      id: toQuestionId("q-1"),
      body: "Which database should the cache use?",
      options: ["SQLite", "In memory"],
      askedAt: new Date(),
    },
  ]);

  const permissionRun = assign(toTicketKey("ACME-2"));
  start(permissionRun);
  ok(changeRunState(database, permissionRun, { to: "waiting-for-input" }));
  recordPermissionWaits(database, permissionRun, [
    { id: toPermissionRequestId("p-2"), detail: "git push --force", requestedAt: new Date() },
  ]);

  const lateQuestionRun = assign(toTicketKey("ACME-7"));
  start(lateQuestionRun);
  ok(changeRunState(database, lateQuestionRun, { to: "waiting-for-input" }));
  recordRunQuestions(database, lateQuestionRun, [
    { id: toQuestionId("q-7"), body: "Ship it?", options: ["Yes", "No"], askedAt: new Date() },
  ]);

  const latePermissionRun = assign(toTicketKey("ACME-8"));
  start(latePermissionRun);
  ok(changeRunState(database, latePermissionRun, { to: "waiting-for-input" }));
  recordPermissionWaits(database, latePermissionRun, [
    { id: toPermissionRequestId("p-8"), detail: "rm -rf dist", requestedAt: new Date() },
  ]);

  start(assign(toTicketKey("ACME-3")));
  start(assign(toTicketKey("ACME-4")));
  assign(toTicketKey("ACME-40"));
  assign(toTicketKey("ACME-50"));
  assign(toTicketKey("ACME-51"));

  for (const key of ["ACME-30", "ACME-31"]) {
    const run = assign(toTicketKey(key));
    start(run);
    ok(
      changeRunState(database, run, {
        to: "ended",
        agentResult: "reported-success",
        prState: "none",
      }),
    );
  }

  const boundaryRun = assign(toTicketKey("ACME-90"));
  start(boundaryRun);
  ok(
    changeRunState(
      database,
      boundaryRun,
      { to: "ended", agentResult: "reported-success", prState: "none" },
      endedOnlyForOneTimeZone(new Date()),
    ),
  );
}
