import type { Plugin, ViteDevServer } from "vite";
import { inject } from "vitest";
import { createWebDevServer } from "./web-dev-server.js";

export interface WebServer {
  server: ViteDevServer;
  baseUrl: string;
}

export async function startWebServer(options: {
  plugins: Plugin[];
  hmr?: boolean;
  port?: number;
}): Promise<WebServer> {
  const server = await createWebDevServer({
    ...options,
    cacheRoot: inject("webCacheRoot"),
    discoverDeps: false,
  });
  await server.listen();
  const address = server.httpServer?.address();
  if (address === null || address === undefined || typeof address === "string") {
    await server.close();
    throw new Error("web dev server has no TCP address");
  }
  return { server, baseUrl: `http://127.0.0.1:${address.port}` };
}
