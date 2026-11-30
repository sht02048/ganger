import net from "node:net";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { LinearClient, LinearTrackerError, failedBeforeSending } from "./client.js";
import type { Fetch } from "./client.js";

const READ = "query Viewer { viewer { id } }";
const WRITE = `mutation AddComment($issueId: String!, $body: String!) {
  commentCreate(input: { issueId: $issueId, body: $body }) { success }
}`;
const viewerSchema = z.object({ viewer: z.object({ id: z.string() }) });
const commentSchema = z.object({ commentCreate: z.object({ success: z.boolean() }) });

function connectError(code: string, address: string): Error {
  return Object.assign(new Error(`connect ${code} ${address}:443`), {
    code,
    syscall: "connect",
    address,
    port: 443,
  });
}

function happyEyeballsTimeout(): TypeError {
  const attempts = Object.assign(
    new AggregateError([
      connectError("ETIMEDOUT", "192.0.2.1"),
      connectError("EHOSTUNREACH", "2001:db8::1"),
      connectError("ETIMEDOUT", "192.0.2.2"),
      connectError("EHOSTUNREACH", "2001:db8::2"),
    ]),
    { code: "ETIMEDOUT" },
  );
  return new TypeError("fetch failed", { cause: attempts });
}

function connectTimeout(): TypeError {
  const cause = Object.assign(new Error("Connect Timeout Error"), {
    name: "ConnectTimeoutError",
    code: "UND_ERR_CONNECT_TIMEOUT",
  });
  return new TypeError("fetch failed", { cause });
}

function dnsFailure(): TypeError {
  const cause = Object.assign(new Error("getaddrinfo ENOTFOUND api.example.com"), {
    code: "ENOTFOUND",
    syscall: "getaddrinfo",
  });
  return new TypeError("fetch failed", { cause });
}

function resetAfterSending(): TypeError {
  const cause = Object.assign(new Error("read ECONNRESET"), {
    code: "ECONNRESET",
    syscall: "read",
  });
  return new TypeError("fetch failed", { cause });
}

function closedBeforeResponse(): TypeError {
  const cause = Object.assign(new Error("other side closed"), {
    name: "SocketError",
    code: "UND_ERR_SOCKET",
  });
  return new TypeError("fetch failed", { cause });
}

function timeout(): DOMException {
  return new DOMException("The operation was aborted due to timeout", "TimeoutError");
}

function ok(data: unknown): Response {
  return new Response(JSON.stringify({ data }), { status: 200 });
}

function serverError(): Response {
  return new Response("bad gateway", { status: 502 });
}

function scripted(...outcomes: Array<Response | Error>): { fetch: Fetch; calls: () => number } {
  let calls = 0;
  const queue = [...outcomes];
  const fetch: Fetch = () => {
    calls += 1;
    const next = queue.shift();
    if (next === undefined) return Promise.reject(new Error("응답을 준비하지 않은 요청"));
    if (next instanceof Error) return Promise.reject(next);
    return Promise.resolve(next);
  };
  return { fetch, calls: () => calls };
}

function client(fetch: Fetch): LinearClient {
  return new LinearClient({ apiKey: "lin_api_test", fetch, retryDelaysMs: [0, 0] });
}

async function listen(server: net.Server): Promise<number> {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("TCP 포트가 아니다");
  return address.port;
}

async function rejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error("거절되지 않았다");
}

describe("다시 시도(0238)", () => {
  it("조회는 연결 단계에서 실패하면 다시 시도해 읽는다", async () => {
    const { fetch, calls } = scripted(happyEyeballsTimeout(), ok({ viewer: { id: "u1" } }));

    await expect(client(fetch).request(READ, {}, viewerSchema)).resolves.toEqual({
      viewer: { id: "u1" },
    });
    expect(calls()).toBe(2);
  });

  it("조회는 요청을 보낸 뒤 끊기거나 5xx 여도 다시 시도한다", async () => {
    const { fetch, calls } = scripted(
      resetAfterSending(),
      serverError(),
      ok({ viewer: { id: "u1" } }),
    );

    await expect(client(fetch).request(READ, {}, viewerSchema)).resolves.toEqual({
      viewer: { id: "u1" },
    });
    expect(calls()).toBe(3);
  });

  it("세 번 모두 실패하면 마지막 network 오류를 던진다", async () => {
    const last = closedBeforeResponse();
    const { fetch, calls } = scripted(happyEyeballsTimeout(), resetAfterSending(), last);

    const error = await rejection(client(fetch).request(READ, {}, viewerSchema));

    expect(error).toBeInstanceOf(LinearTrackerError);
    expect(error).toMatchObject({ detail: { kind: "network", cause: last } });
    expect(calls()).toBe(3);
  });

  it("30초 타임아웃은 이미 오래 기다렸으니 조회도 다시 시도하지 않는다", async () => {
    const { fetch, calls } = scripted(timeout(), ok({ viewer: { id: "u1" } }));

    await expect(rejection(client(fetch).request(READ, {}, viewerSchema))).resolves.toMatchObject({
      detail: { kind: "network" },
    });
    expect(calls()).toBe(1);
  });

  it("쓰기는 연결 단계에서 실패하면 요청이 나가지 않았으니 다시 시도한다", async () => {
    for (const failure of [happyEyeballsTimeout(), connectTimeout(), dnsFailure()]) {
      const { fetch, calls } = scripted(failure, ok({ commentCreate: { success: true } }));

      await expect(
        client(fetch).request(WRITE, { issueId: "ACME-1", body: "x" }, commentSchema),
      ).resolves.toEqual({ commentCreate: { success: true } });
      expect(calls()).toBe(2);
    }
  });

  it("쓰기는 요청을 보낸 뒤 실패하면 두 번 쓰지 않도록 다시 시도하지 않는다", async () => {
    for (const failure of [resetAfterSending(), closedBeforeResponse(), timeout(), serverError()]) {
      const { fetch, calls } = scripted(failure, ok({ commentCreate: { success: true } }));

      await expect(
        rejection(client(fetch).request(WRITE, { issueId: "ACME-1", body: "x" }, commentSchema)),
      ).resolves.toMatchObject({ detail: { kind: "network" } });
      expect(calls()).toBe(1);
    }
  });

  it("query 로 시작하지 않는 요청은 쓰기로 보고 요청 뒤 실패에서 다시 보내지 않는다", async () => {
    const commented = `# 결과 코멘트\n${WRITE}`;
    const { fetch, calls } = scripted(
      resetAfterSending(),
      ok({ commentCreate: { success: true } }),
    );

    await expect(
      rejection(client(fetch).request(commented, { issueId: "ACME-1", body: "x" }, commentSchema)),
    ).resolves.toMatchObject({ detail: { kind: "network" } });
    expect(calls()).toBe(1);
  });

  it("5xx network 오류는 HTTP 상태를 오류 원인으로 남긴다", async () => {
    const { fetch } = scripted(serverError());

    const error = await rejection(client(fetch).request(WRITE, {}, commentSchema));

    expect(error).toBeInstanceOf(LinearTrackerError);
    expect(error).toMatchObject({ cause: { message: "Linear 응답 HTTP 502" } });
  });

  it("인증 실패와 rate limit 은 다시 시도하지 않는다", async () => {
    const unauthorized = scripted(new Response("{}", { status: 401 }));
    const limited = scripted(new Response("{}", { status: 429, headers: { "retry-after": "5" } }));

    await expect(
      rejection(client(unauthorized.fetch).request(READ, {}, viewerSchema)),
    ).resolves.toMatchObject({ detail: { kind: "unauthorized" } });
    await expect(
      rejection(client(limited.fetch).request(READ, {}, viewerSchema)),
    ).resolves.toMatchObject({ detail: { kind: "rate-limited", retryAfterSeconds: 5 } });
    expect(unauthorized.calls()).toBe(1);
    expect(limited.calls()).toBe(1);
  });

  it("다시 시도할 때 정한 만큼 기다린다", async () => {
    const { fetch } = scripted(dnsFailure(), dnsFailure(), ok({ viewer: { id: "u1" } }));
    const slow = new LinearClient({ apiKey: "lin_api_test", fetch, retryDelaysMs: [30, 60] });
    const startedAt = performance.now();

    await slow.request(READ, {}, viewerSchema);

    expect(performance.now() - startedAt).toBeGreaterThanOrEqual(85);
  });
});

describe("failedBeforeSending(0238)", () => {
  it("모든 주소 연결이 실패한 happy eyeballs 오류를 연결 단계로 본다", () => {
    expect(failedBeforeSending(happyEyeballsTimeout(), 5)).toBe(true);
  });

  it("연결 뒤 끊김·타임아웃·오류 아닌 값은 연결 단계가 아니다", () => {
    expect(failedBeforeSending(resetAfterSending(), 5)).toBe(false);
    expect(failedBeforeSending(closedBeforeResponse(), 5)).toBe(false);
    expect(failedBeforeSending(timeout(), 5)).toBe(false);
    expect(failedBeforeSending("fetch failed", 5)).toBe(false);
  });

  it("실제 fetch 가 닫힌 포트에 연결하지 못한 오류를 연결 단계로 본다", async () => {
    const server = net.createServer();
    const port = await listen(server);
    await new Promise<void>((resolve) => server.close(() => resolve()));

    const error = await rejection(fetch(`http://127.0.0.1:${port}/`, { method: "POST" }));

    expect(failedBeforeSending(error, 5)).toBe(true);
  });

  it("실제 fetch 가 요청을 보낸 뒤 서버가 끊은 오류는 연결 단계가 아니다", async () => {
    const server = net.createServer((socket) => {
      socket.once("data", () => socket.resetAndDestroy());
    });
    const port = await listen(server);

    try {
      const error = await rejection(
        fetch(`http://127.0.0.1:${port}/`, { method: "POST", body: "{}" }),
      );

      expect(error).toBeInstanceOf(TypeError);
      expect(failedBeforeSending(error, 5)).toBe(false);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
