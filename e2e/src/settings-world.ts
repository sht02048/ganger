import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  toAgentId,
  toCodeHostKind,
  toLabelId,
  toRunnerId,
  toRunnerKind,
  toRunnerProjectId,
  toTrackerStateId,
} from "@ganger/core";
import {
  SecretBox,
  migrate,
  openDatabase,
  recordRunnerCheck,
  replaceMapping,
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
import { afterAll, beforeAll, beforeEach, onTestFailed } from "vitest";
import settings from "../../apps/web/messages/ko/settings.json" with { type: "json" };
import { connection, fakeKind, trackerProject, workspaceId } from "./browser/fixtures.js";
import { startWebServer } from "./web-server.js";

const webRoot = fileURLToPath(new URL("../../apps/web", import.meta.url));
const adaptersModule = join(webRoot, "src/server/adapters.ts");
const settingsAdaptersModule = fileURLToPath(new URL("./settings-adapters.ts", import.meta.url));
const resultsDir = fileURLToPath(new URL("../test-results", import.meta.url));

export const encryptionKey = new Uint8Array(32).fill(7);

let dir: string;
export let db: Database;
let web: ViteDevServer;
export let baseUrl: string;
export let browser: Browser;
export let page: Page;

export const lockedHost = "settings.example.test";
export const projectPath = `/settings/projects/${connection}/${trackerProject}`;
export const connectionPath = `/settings/connections/${connection}`;
export const tokenOpen = `${settings.github.token} ${settings.github.tokenChange}`;
export const keyChange = `${settings.connection.apiKey} ${settings.change}`;

const settingsAdapters: Plugin = {
  name: "e2e-settings-adapters",
  enforce: "pre",
  config: () => ({ server: { allowedHosts: true } }),
  async resolveId(source, importer, options) {
    if (importer === undefined || !source.endsWith("/adapters")) return null;
    const resolved = await this.resolve(source, importer, { ...options, skipSelf: true });
    return resolved?.id === adaptersModule ? settingsAdaptersModule : null;
  },
};

export function setUpSettings(): void {
  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), "ganger-settings-"));
    const dbPath = join(dir, "ganger.db");
    db = openDatabase(dbPath);
    migrate(db);
    seed(db);

    process.env["DATABASE_PATH"] = dbPath;
    process.env["ENCRYPTION_KEY"] = Buffer.from(encryptionKey).toString("base64");
    process.env["GANGER_TAILSCALE_CLI"] = join(dir, "no-tailscale");
    ({ server: web, baseUrl } = await startWebServer({
      plugins: [settingsAdapters],
    }));

    browser = await chromium.launch({
      channel: "chrome",
      args: [`--host-resolver-rules=MAP ${lockedHost} 127.0.0.1`],
    });

    const warm = await browser.newPage({ baseURL: baseUrl, locale: "ko-KR" });
    warm.setDefaultTimeout(110_000);
    await openSettings(warm);
    await warm.close();
  }, 240_000);

  afterAll(async () => {
    await browser?.close();
    await web?.close();
    db?.$client.close();
    delete process.env["DATABASE_PATH"];
    delete process.env["ENCRYPTION_KEY"];
    delete process.env["GANGER_TAILSCALE_CLI"];
    if (dir !== undefined) rmSync(dir, { recursive: true, force: true });
  });

  beforeEach(async (context) => {
    page = await browser.newPage({ baseURL: baseUrl, locale: "ko-KR" });
    page.setDefaultTimeout(30_000);
    const current = page;
    onTestFailed(async () => {
      mkdirSync(resultsDir, { recursive: true });
      const name = context.task.name.replace(/[^\p{L}\p{N}_-]+/gu, "-");
      await current.screenshot({ path: join(resultsDir, `${name}.png`), fullPage: true });
    });
  });
}

export async function current(nav: Locator): Promise<string | null> {
  const link = nav.locator('[aria-current="page"]');
  return (await link.count()) === 0 ? null : link.first().textContent();
}

export function section(name: string): Locator {
  return page.getByRole("region", { name, exact: true });
}

export async function shot(target: Page, name: string): Promise<void> {
  const dir = process.env["UPDATE_SCREENSHOTS"];
  if (dir === undefined) return;
  mkdirSync(dir, { recursive: true });
  await target.screenshot({ path: join(dir, `${name}.png`), fullPage: true });
}

export async function openSettings(target: Page, path = "/settings"): Promise<void> {
  await target.goto(`${path}?ws=${workspaceId}`);
  await target.waitForFunction(() => "__TSR_ROUTER__" in globalThis);
  await target.waitForLoadState("networkidle");
}

export async function focused(): Promise<string | null> {
  const active = page.locator(":focus");
  return (await active.count()) === 0 ? null : active.first().textContent();
}

function seed(target: Database): void {
  saveTrackerConnection(target, new SecretBox(encryptionKey), {
    id: connection,
    kind: fakeKind,
    name: "Acme",
    config: {},
    secrets: { apiKey: "lin_api_example" },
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
    runnerProject: toRunnerProjectId("fake:acme/web"),
    agent: toAgentId("claude"),
  });
  saveAutoAssignLabel(target, { workspaceId, connection, labelId: toLabelId("factory") });
  saveRunner(target, {
    id: toRunnerId("runner-a"),
    kind: toRunnerKind("fake"),
    name: "runner-a",
    config: {},
    capacity: 8,
  });
  recordRunnerCheck(target, {
    runnerId: toRunnerId("runner-a"),
    online: true,
    checkedAt: new Date(),
    error: null,
    assignmentBlocked: false,
    projects: ["web", "api", "infra"].map((name) => ({
      id: toRunnerProjectId(`fake:acme/${name}`),
      displayName: `acme/${name}`,
      setupState: "ready" as const,
    })),
  });
}

export function resetMapping(): void {
  replaceMapping(db, {
    connection,
    trackerProject,
    agent: toAgentId("claude"),
    repos: [{ project: toRunnerProjectId("fake:acme/web"), isDefault: true, labelId: null }],
  });
}

export async function pick(target: Page, combobox: string, option: string): Promise<void> {
  await target.getByRole("combobox", { name: combobox }).click();
  await target.getByRole("option", { name: option, exact: true }).click();
}

export function fill(message: string, values: Record<string, string>): string {
  return message.replace(/\{(\w+)\}/g, (all, name: string) => values[name] ?? all);
}
