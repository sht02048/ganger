import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  V1_NOTIFICATION_PATHS,
  V1_PATHS,
  connectResponseSchema,
  dashboardResponseSchema,
  notificationOverviewResponseSchema,
  parseConnectionQr,
  runActionResponseSchema,
  v1ErrorSchema,
  v1RunActionPath,
} from "@ganger/api";
import type { V1NotificationOverview } from "@ganger/api";
import {
  DeviceConnectionCodes,
  connectDevice,
  startDeviceConnection,
} from "@ganger/app/devices/connection";
import type { RunnerId, WorktreeRef } from "@ganger/core";
import { getRun, syncNotificationEvents } from "@ganger/db";
import type { NotificationCause, StoredRun } from "@ganger/db";
import type { Worker } from "@ganger/worker";
import type { Plugin, ViteDevServer } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Harness, projectA, workspaceId } from "../../apps/worker/src/test-fixtures.js";
import { startWebServer } from "./web-server.js";

const webRoot = fileURLToPath(new URL("../../apps/web", import.meta.url));
const adaptersModule = join(webRoot, "src/server/adapters.ts");
const fakeAdaptersModule = fileURLToPath(new URL("./browser/fake-adapters.ts", import.meta.url));
const encryptionKey = new Uint8Array(32).fill(7);
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

const fakeAdapters: Plugin = {
  name: "notification-overview-fake-adapters",
  enforce: "pre",
  async resolveId(source, importer, options) {
    if (importer === undefined || !source.endsWith("/adapters")) return null;
    const resolved = await this.resolve(source, importer, { ...options, skipSelf: true });
    return resolved?.id === adaptersModule ? fakeAdaptersModule : null;
  },
};

let h: Harness;
let web: ViteDevServer;
let baseUrl: string;
let worker: Worker;
let runnerId: RunnerId;
let token: string;
let historyRun: StoredRun;
let questionRun: StoredRun;
let failedRun: StoredRun;

function worktreeOf(run: StoredRun): WorktreeRef {
  const found = getRun(h.db, run.id);
  if (found === null || found.state === "queued" || found.worktree === null) {
    throw new Error("런이 시작되지 않았다");
  }
  return found.worktree;
}

function runCause(run: StoredRun, kind: "permission" | "human-check"): NotificationCause {
  return {
    kind,
    cause: `${kind}:${run.id}:earlier`,
    target: {
      kind: "run",
      runId: run.id,
      workspaceId,
      ticketKey: run.ticket.key,
    },
    subject: run.ticket.key,
    detail: null,
  };
}

function seedHistory(run: StoredRun): void {
  const now = Date.now();
  const at = (agoMs: number) => new Date(now - agoMs);
  syncNotificationEvents(h.db, [runCause(run, "permission")], at(9 * DAY));
  syncNotificationEvents(h.db, [], at(8 * DAY));
  syncNotificationEvents(h.db, [runCause(run, "human-check")], at(2 * HOUR));
  syncNotificationEvents(h.db, [], at(HOUR));
}

beforeAll(async () => {
  h = new Harness();
  h.now = new Date();
  runnerId = h.addRunner({ id: "runner-a", capacity: 40, projects: [projectA] });
  h.addRunner({ id: "studio", capacity: 1, online: false, projects: [] });
  worker = h.worker();

  historyRun = h.assign("INBOX-1", projectA);
  seedHistory(historyRun);

  questionRun = h.assign("INBOX-2", projectA);
  failedRun = h.assign("INBOX-3", projectA);
  await worker.tick();
  h.runner(runnerId).ask(worktreeOf(questionRun), {
    body: "어느 쪽으로 할까요?",
    options: ["A", "B"],
    at: h.now,
  });
  h.runner(runnerId).report(worktreeOf(failedRun), {
    outcome: "failed",
    body: "# 큐를 나누지 못했어요",
  });
  await worker.tick();

  const codes = new DeviceConnectionCodes();
  const started = startDeviceConnection({ codes, webAddress: "https://ganger.example.com" });
  if (!started.ok) throw new Error(started.reason);
  const qr = parseConnectionQr(started.qr);
  if (qr === null) throw new Error("QR을 읽지 못했다");
  const reply = connectDevice({ db: h.db, codes }, { code: qr.code, name: "iPhone" }, new Date());
  if (reply.status !== 200) throw new Error("기기를 연결하지 못했다");
  token = connectResponseSchema.shape.data.parse(reply.result).token;

  process.env["DATABASE_PATH"] = h.dbPath;
  process.env["ENCRYPTION_KEY"] = Buffer.from(encryptionKey).toString("base64");
  ({ server: web, baseUrl } = await startWebServer({
    plugins: [fakeAdapters],
    cacheDir: join(h.dbPath, "..", "vite-cache"),
  }));
  const warm = await fetch(new URL(V1_NOTIFICATION_PATHS.overview, baseUrl));
  if (warm.status !== 401) throw new Error(`warm-up failed: ${warm.status}`);
}, 240_000);

afterAll(async () => {
  await web?.close();
  await h?.cleanup();
  delete process.env["DATABASE_PATH"];
  delete process.env["ENCRYPTION_KEY"];
});

function get(path: string, auth: string | null = token): Promise<Response> {
  return fetch(new URL(path, baseUrl), {
    headers: auth === null ? {} : { authorization: `Bearer ${auth}` },
  });
}

async function overview(): Promise<V1NotificationOverview> {
  const response = await get(V1_NOTIFICATION_PATHS.overview);
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  return notificationOverviewResponseSchema.parse(await response.json()).data;
}

async function dashboardTodo(): Promise<number> {
  const response = await get(`${V1_PATHS.dashboard}?ws=all`);
  const { todo } = dashboardResponseSchema.parse(await response.json()).data.summary;
  return todo.check + todo.answer + todo.stopped;
}

describe("v1 알림 모아보기", () => {
  it("기기 토큰이 없거나 틀리면 401로 거절한다", async () => {
    for (const auth of [null, "wrong-token"]) {
      const response = await get(V1_NOTIFICATION_PATHS.overview, auth);
      expect(response.status).toBe(401);
      expect(v1ErrorSchema.parse(await response.json()).error.reason).toBe("invalid-token");
    }
  });

  it("처리할 일·러너·지난 알림 묶음을 돌려준다", async () => {
    const data = await overview();
    expect(data.todo.map(({ kind, run }) => [run.ticketKey, kind])).toEqual(
      expect.arrayContaining([
        ["INBOX-2", "question"],
        ["INBOX-3", "failed"],
      ]),
    );
    expect(data.todo.find(({ run }) => run.id === failedRun.id)?.line).toBe(
      "에이전트가 실패를 보고했어요 · 큐를 나누지 못했어요",
    );
    expect(data.runners).toEqual([
      expect.objectContaining({ kind: "runner-offline", subject: "studio" }),
    ]);
    expect(data.history).toEqual([
      expect.objectContaining({
        kind: "human-check",
        subject: "INBOX-1",
        title: "Ticket INBOX-1",
      }),
    ]);
    expect(data.history[0]?.target).toMatchObject({ kind: "run", runId: historyRun.id });
  });

  it("7일보다 오래된 해결 알림은 지난 알림에 없다", async () => {
    const data = await overview();
    expect(data.history.some((item) => item.kind === "permission")).toBe(false);
  });

  it("처리할 일 수가 같은 시점 Dashboard(모든 Workspace) 처리할 일 합과 같다", async () => {
    const data = await overview();
    expect(data.todoCount).toBe(data.todo.length);
    expect(data.todoCount).toBe(await dashboardTodo());
  });

  it("실패 런을 확인했어요로 넘기면 처리할 일에서 빠지고 수가 준다", async () => {
    const before = await overview();
    const cleared = await fetch(new URL(v1RunActionPath(failedRun.id, "clear-todo"), baseUrl), {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
      body: JSON.stringify({ requestId: "notification-overview-clear-0001" }),
    });
    expect(cleared.status).toBe(200);
    runActionResponseSchema.parse(await cleared.json());

    const after = await overview();
    expect(after.todo.some(({ run }) => run.id === failedRun.id)).toBe(false);
    expect(after.todoCount).toBe(before.todoCount - 1);
    expect(after.todoCount).toBe(await dashboardTodo());
  });
});
