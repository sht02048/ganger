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
  toPullRequestId,
  toQuestionId,
  toRunnerId,
  toRunnerKind,
  toRunnerProjectId,
  toTicketKey,
  toTrackerProjectId,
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
  toWorkspaceId,
  updateRunRecords,
} from "@ganger/db";
import type { Database } from "@ganger/db";
import { chromium } from "playwright-core";
import type { Browser, BrowserContext, Locator, Page } from "playwright-core";
import type { Plugin, ViteDevServer } from "vite";
import { afterAll, beforeAll, beforeEach, onTestFailed } from "vitest";
import {
  EXTRA_TRACKER_TICKETS,
  connection,
  extraTrackerTicketsEnv,
  fakeKind,
  trackerProject,
  workspaceId,
} from "./browser/fixtures.js";
import { startWebServer } from "./web-server.js";

const webRoot = fileURLToPath(new URL("../../apps/web", import.meta.url));
const adaptersModule = join(webRoot, "src/server/adapters.ts");
const fakeAdaptersModule = fileURLToPath(new URL("./browser/fake-adapters.ts", import.meta.url));
const resultsDir = fileURLToPath(new URL("../test-results", import.meta.url));

const runnerKind = toRunnerKind("fake");
const runnerId = toRunnerId("runner-a");
const runnerProject = toRunnerProjectId("fake:acme/web");
const agent = toAgentId("claude");
const encryptionKey = new Uint8Array(32).fill(7);
const opsWorkspace = toWorkspaceId("ws-ops");
const opsProject = toTrackerProjectId("tp-ops");
export const opsKey = "OPS-1";

let dir: string;
export let db: Database;
let web: ViteDevServer;
export let baseUrl: string;
export let browser: Browser;
export let context: BrowserContext;
export let page: Page;
export const runIds = new Map<string, RunId>();

const fakeAdapters: Plugin = {
  name: "e2e-fake-adapters",
  enforce: "pre",
  async resolveId(source, importer, options) {
    if (importer === undefined || !source.endsWith("/adapters")) return null;
    const resolved = await this.resolve(source, importer, { ...options, skipSelf: true });
    return resolved?.id === adaptersModule ? fakeAdaptersModule : null;
  },
};

export const longChoice =
  "Keep the cache in SQLite so that it survives restarts, and add a nightly job that removes entries older than thirty days from every table";

export const settledKeys = ["ACME-50", "ACME-51", "ACME-52", "ACME-53", "ACME-54", "ACME-55"];

export const longCommitHeadline =
  "Rename the client option to keep it consistent with the rest of the checkout module, the settings screen and the mobile app";

export function setUpHome(): void {
  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), "ganger-home-"));
    const dbPath = join(dir, "ganger.db");
    db = openDatabase(dbPath);
    migrate(db);
    seed(db);

    process.env["DATABASE_PATH"] = dbPath;
    process.env["ENCRYPTION_KEY"] = Buffer.from(encryptionKey).toString("base64");
    process.env[EXTRA_TRACKER_TICKETS] = extraTrackerTicketsEnv([
      { key: "ACME-31" },
      { key: "ACME-34" },
    ]);
    ({ server: web, baseUrl } = await startWebServer({
      plugins: [fakeAdapters],
    }));

    browser = await chromium.launch({ channel: "chrome" });

    const warm = await browser.newPage({ baseURL: baseUrl, locale: "ko-KR" });
    warm.setDefaultTimeout(110_000);
    await openHome(warm);
    await warm.close();
  }, 240_000);

  afterAll(async () => {
    await browser?.close();
    await web?.close();
    db?.$client.close();
    delete process.env["DATABASE_PATH"];
    delete process.env["ENCRYPTION_KEY"];
    delete process.env[EXTRA_TRACKER_TICKETS];
    if (dir !== undefined) rmSync(dir, { recursive: true, force: true });
  });

  beforeEach(async (test) => {
    context = await browser.newContext({ baseURL: baseUrl, locale: "ko-KR" });
    page = await context.newPage();
    page.setDefaultTimeout(30_000);
    const current = page;
    onTestFailed(async () => {
      mkdirSync(resultsDir, { recursive: true });
      const name = test.task.name.replace(/[^\p{L}\p{N}_-]+/gu, "-");
      await current.screenshot({ path: join(resultsDir, `${name}.png`), fullPage: true });
    });
  });
}

export async function refetchScreen(target: Page): Promise<void> {
  await target.evaluate(() => {
    const field = (owner: unknown, name: string): unknown =>
      typeof owner === "object" && owner !== null ? Reflect.get(owner, name) : undefined;
    const router: unknown = Reflect.get(window, "__TSR_ROUTER__");
    const client = field(field(field(router, "options"), "context"), "queryClient");
    const invalidate = field(client, "invalidateQueries");
    if (typeof invalidate === "function") Reflect.apply(invalidate, client, []);
  });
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
  saveMapping(db, { connection, trackerProject, runnerProject, agent });
  saveAutoAssignLabel(db, { workspaceId, connection, labelId: toLabelId("factory") });

  const projects = [{ id: runnerProject, displayName: "acme/web", setupState: "ready" as const }];
  saveRunner(db, { id: runnerId, kind: runnerKind, name: "runner-a", config: {}, capacity: 8 });
  recordRunnerCheck(db, {
    runnerId,
    online: true,
    checkedAt: new Date(),
    error: null,
    projects,
    assignmentBlocked: false,
  });

  saveRunner(db, {
    id: toRunnerId("runner-b"),
    kind: runnerKind,
    name: "runner-b",
    config: {},
    capacity: 1,
  });
  recordRunnerCheck(db, {
    runnerId: toRunnerId("runner-b"),
    online: false,
    checkedAt: new Date(),
    error: null,
    projects: null,
    assignmentBlocked: false,
  });

  const question = (key: string, id: string, body: string, options: string[]) => {
    const run = startRun(toTicketKey(key));
    ok(changeRunState(db, run, { to: "waiting-for-input" }));
    recordRunQuestions(db, run, [{ id: toQuestionId(id), body, options, askedAt: new Date() }]);
  };
  question("ACME-1", "q-1", "Which database should the cache use?", ["SQLite", "In memory"]);
  question("ACME-3", "q-3", "Rename the module?", [longChoice, "Keep the name"]);
  question("ACME-4", "q-4", "Add a retry?", ["Yes", "No"]);
  question("ACME-6", "q-6", "When should it ship?", []);

  const denyRun = startRun(toTicketKey("ACME-5"));
  ok(changeRunState(db, denyRun, { to: "waiting-for-input" }));
  recordPermissionWaits(db, denyRun, [
    { id: toPermissionRequestId("p-5"), detail: "rm -rf build", requestedAt: new Date() },
  ]);

  for (const key of ["ACME-30", "ACME-31", "ACME-32", "ACME-33", "ACME-34"]) {
    ok(
      changeRunState(db, startRun(toTicketKey(key)), {
        to: "ended",
        agentResult: "timed-out",
        prState: "none",
      }),
    );
  }

  for (const key of settledKeys) {
    ok(
      changeRunState(db, startRun(toTicketKey(key)), {
        to: "ended",
        agentResult: "reported-success",
        prState: "merged",
      }),
    );
  }

  const withCommits = startRun(toTicketKey("ACME-40"));
  updateRunRecords(db, withCommits, {
    pullRequest: {
      id: toPullRequestId("PR_40"),
      displayId: "#40",
      url: "https://code.example.com/acme/web/pull/40",
      ci: "success",
      checkedAt: new Date(),
      headCommit: "c3",
      signals: {
        open: true,
        headCommit: "c3",
        ciFailed: false,
        checkTotal: 2,
        failedCount: 0,
        failedChecks: [],
        checksTruncated: false,
        conflict: false,
        behindBy: 0,
        title: "Retry failed payments",
        baseBranch: "develop",
        commits: [
          prCommit("c3c3c3c3c3", "Fix lint", 5),
          prCommit("c2c2c2c2c2", longCommitHeadline, 30),
          prCommit("c1c1c1c1c1", "Add retry", 90),
        ],
      },
    },
  });

  const permissionRun = startRun(toTicketKey("ACME-2"));
  ok(changeRunState(db, permissionRun, { to: "waiting-for-input" }));
  recordPermissionWaits(db, permissionRun, [
    { id: toPermissionRequestId("p-1"), detail: "git push --force", requestedAt: new Date() },
  ]);

  saveWorkspace(db, { id: opsWorkspace, name: "Ops" }, new Date(Date.now() + 60_000));
  saveWorkspaceTrackerProject(db, {
    workspaceId: opsWorkspace,
    connection,
    projectId: opsProject,
    name: "Ops",
    inProgressStateId: toTrackerStateId("in-progress"),
  });
  saveMapping(db, { connection, trackerProject: opsProject, runnerProject, agent });
  ok(
    changeRunState(db, startRun(toTicketKey(opsKey), opsProject), {
      to: "ended",
      agentResult: "reported-success",
      prState: "merged",
    }),
  );
}

function prCommit(oid: string, headline: string, minutesAgo: number) {
  return {
    oid,
    url: `https://code.example.com/acme/web/commit/${oid}`,
    headline,
    author: "kim",
    committedAt: new Date(Date.now() - minutesAgo * 60_000).toISOString(),
  };
}

export function startRun(key: TicketKey, project = trackerProject, startedMinutesAgo = 0): RunId {
  const startedAt = new Date(Date.now() - startedMinutesAgo * 60_000);
  const assigned = assignRun(db, {
    ticket: { connection, key },
    trackerProject: project,
    runnerProject,
    agent,
    runnerId,
    now: new Date(startedAt.getTime() - 3 * 60_000),
  });
  if (!assigned.ok) throw new Error(`assign ${key} failed: ${assigned.reason}`);
  const worktree = `wt-${key}`;
  ok(
    changeRunState(
      db,
      assigned.run.id,
      {
        to: "running",
        started: {
          worktree: toWorktreeRef(worktree),
          branch: `acme/${worktree}`,
          agentRef: toAgentRef(`agent-${worktree}`),
        },
      },
      startedAt,
    ),
  );
  runIds.set(key, assigned.run.id);
  return assigned.run.id;
}

export function ok(result: { ok: true } | { ok: false; error: unknown }): void {
  if (!result.ok) throw new Error(`state change failed: ${JSON.stringify(result.error)}`);
}

export function card(target: Page, key: string): Locator {
  return target.locator("li[data-run]").filter({ has: target.getByText(key, { exact: true }) });
}

export function cardButton(target: Page, key: string): Locator {
  return card(target, key).locator('button[aria-haspopup="dialog"]');
}

export async function openRun(target: Page, key: string): Promise<void> {
  await target.goto(`/?ws=${workspaceId}&run=${runIds.get(key)}`);
  await hydrated(target);
  await target
    .getByRole("dialog")
    .getByRole("heading", { name: new RegExp(key) })
    .waitFor();
}

export async function boxOf(locator: Locator) {
  const box = await locator.boundingBox();
  if (box === null) throw new Error("no box");
  return box;
}

export async function settledPanel(target: Page): Promise<Locator> {
  const panel = target.getByRole("dialog");
  await panel.evaluate(async (dialog) => {
    while (dialog.hasAttribute("data-starting-style")) {
      await new Promise(requestAnimationFrame);
    }
    await Promise.all(dialog.getAnimations().map((animation) => animation.finished));
  });
  return panel;
}

export async function openHome(target: Page): Promise<void> {
  await target.goto(`/?ws=${workspaceId}`);
  await hydrated(target);
}

export async function focusedSoon(locator: Locator): Promise<boolean> {
  return locator.evaluate(
    (el) =>
      new Promise<boolean>((resolve) => {
        const started = Date.now();
        const check = () => {
          if (document.activeElement === el) resolve(true);
          else if (Date.now() - started > 5_000) resolve(false);
          else requestAnimationFrame(check);
        };
        check();
      }),
  );
}

export async function hydrated(target: Page): Promise<void> {
  await target.waitForFunction(() => "__TSR_ROUTER__" in globalThis);
  await target.waitForLoadState("networkidle");
}
