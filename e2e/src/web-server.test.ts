import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Plugin } from "vite";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { webCacheDirFor } from "./web-dev-server.js";
import { startWebServer } from "./web-server.js";
import type { WebServer } from "./web-server.js";

const srcDir = fileURLToPath(new URL(".", import.meta.url));
const encryptionKey = new Uint8Array(32).fill(7);

let dir: string;
const started: WebServer[] = [];

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "ganger-web-server-"));
  process.env["DATABASE_PATH"] = join(dir, "ganger.db");
  process.env["ENCRYPTION_KEY"] = Buffer.from(encryptionKey).toString("base64");
});

afterAll(async () => {
  await Promise.all(started.map(({ server }) => server.close()));
  delete process.env["DATABASE_PATH"];
  delete process.env["ENCRYPTION_KEY"];
  if (dir !== undefined) rmSync(dir, { recursive: true, force: true });
});

function plugin(name: string): Plugin {
  return { name, enforce: "pre" };
}

function readOptimizedDeps(cacheDir: string) {
  const metadata = join(cacheDir, "deps", "_metadata.json");
  return { content: readFileSync(metadata, "utf8"), writtenAt: statSync(metadata).mtimeMs };
}

describe("e2e web dev 서버", () => {
  it("플러그인이 다른 서버가 떠도 먼저 뜬 서버의 최적화한 의존성을 지우거나 바꾸지 않는다", async () => {
    const cacheDir = webCacheDirFor(inject("webCacheRoot"), false);
    const prebundled = readOptimizedDeps(cacheDir);

    started.push(await startWebServer({ plugins: [plugin("e2e-first")] }));
    started.push(await startWebServer({ plugins: [plugin("e2e-second"), plugin("e2e-third")] }));

    expect(started.map(({ server }) => server.config.cacheDir)).toEqual([cacheDir, cacheDir]);
    for (const { server } of started) {
      const optimizer = server.environments.client.depsOptimizer;
      expect(optimizer?.options.noDiscovery).toBe(true);
      expect(Object.keys(optimizer?.metadata.optimized ?? {})).toContain("react");
    }
    expect(readOptimizedDeps(cacheDir)).toEqual(prebundled);
    expect(readdirSync(cacheDir)).toEqual(["deps"]);
  }, 120_000);

  it("e2e 시험 파일은 vite createServer 를 직접 부르지 않고 startWebServer 로 서버를 띄운다", () => {
    const direct = readdirSync(srcDir)
      .filter((name) => name.endsWith(".test.ts"))
      .filter((name) =>
        /import \{[^}]*\bcreateServer\b[^}]*\} from "vite"/.test(
          readFileSync(join(srcDir, name), "utf8"),
        ),
      );
    expect(direct).toEqual([]);
  });
});
