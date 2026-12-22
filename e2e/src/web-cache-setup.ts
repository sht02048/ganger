import { chmodSync, existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { createLogger } from "vite";
import type { TestProject } from "vitest/node";
import { createWebDevServer, webCacheDirFor } from "./web-dev-server.ts";

declare module "vitest" {
  export interface ProvidedContext {
    webCacheRoot: string;
  }
}

const PREBUNDLE_TIMEOUT_MS = 120_000;
const HMR_MODES = [false, true];

async function prebundleWebDeps(cacheRoot: string, hmr: boolean): Promise<void> {
  const metadata = join(webCacheDirFor(cacheRoot, hmr), "deps", "_metadata.json");
  const errors: string[] = [];
  const logger = createLogger("warn");
  logger.error = (message) => {
    errors.push(message);
  };
  const server = await createWebDevServer({
    plugins: [],
    cacheRoot,
    discoverDeps: true,
    hmr,
    logger,
  });
  try {
    await server.listen();
    const deadline = Date.now() + PREBUNDLE_TIMEOUT_MS;
    while (errors.length === 0 && !existsSync(metadata)) {
      if (Date.now() > deadline) throw new Error("web dependencies were not prebundled in time");
      await delay(20);
    }
  } finally {
    await server.close();
  }
  if (errors.length > 0) {
    throw new Error(`failed to prebundle web dependencies:\n${errors.join("\n")}`);
  }
}

function setCacheMode(cacheRoot: string, mode: number): void {
  for (const hmr of HMR_MODES) {
    const cacheDir = webCacheDirFor(cacheRoot, hmr);
    for (const dir of [cacheDir, join(cacheDir, "deps")]) if (existsSync(dir)) chmodSync(dir, mode);
  }
}

export default async function setup(project: TestProject): Promise<() => void> {
  const cacheRoot = mkdtempSync(join(tmpdir(), "ganger-web-cache-"));
  const remove = () => {
    setCacheMode(cacheRoot, 0o755);
    rmSync(cacheRoot, { recursive: true, force: true });
  };
  try {
    for (const hmr of HMR_MODES) await prebundleWebDeps(cacheRoot, hmr);
    setCacheMode(cacheRoot, 0o555);
  } catch (error) {
    remove();
    throw error;
  }
  project.provide("webCacheRoot", cacheRoot);
  return remove;
}
