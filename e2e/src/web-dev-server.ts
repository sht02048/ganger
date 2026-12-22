import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import type { Logger, Plugin, ViteDevServer } from "vite";

const webRoot = fileURLToPath(new URL("../../apps/web", import.meta.url));

const PLUGIN_SLOTS = 2;

function fillPluginSlots(plugins: Plugin[]): Plugin[] {
  if (plugins.length > PLUGIN_SLOTS || plugins.some(({ enforce }) => enforce !== "pre")) {
    throw new Error(`e2e web server takes up to ${PLUGIN_SLOTS} plugins with enforce "pre"`);
  }
  return Array.from({ length: PLUGIN_SLOTS }, (_, slot) => ({
    enforce: "pre",
    ...plugins[slot],
    name: `e2e-slot-${slot}`,
  }));
}

export function webCacheDirFor(cacheRoot: string, hmr: boolean): string {
  return join(cacheRoot, hmr ? "hmr" : "no-hmr");
}

export async function createWebDevServer(options: {
  plugins: Plugin[];
  cacheRoot: string;
  discoverDeps: boolean;
  hmr?: boolean;
  port?: number;
  logger?: Logger;
}): Promise<ViteDevServer> {
  const hmr = options.hmr ?? false;
  return createServer({
    root: webRoot,
    configFile: join(webRoot, "vite.config.ts"),
    cacheDir: webCacheDirFor(options.cacheRoot, hmr),
    logLevel: "warn",
    ...(options.logger === undefined ? {} : { customLogger: options.logger }),
    optimizeDeps: { noDiscovery: !options.discoverDeps },
    plugins: fillPluginSlots(options.plugins),
    server: {
      host: "127.0.0.1",
      port: options.port ?? 0,
      strictPort: options.port !== undefined,
      hmr,
      watch: null,
    },
  });
}
