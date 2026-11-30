import { readFileSync } from "node:fs";
import net from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import {
  CONNECT_ATTEMPT_TIMEOUT_MS,
  type ConnectAttemptDefault,
  lengthenConnectAttempts,
} from "./connect-attempt.js";

function fakeDefault(initial: number): ConnectAttemptDefault & { writes: number[] } {
  let value = initial;
  const writes: number[] = [];
  return {
    writes,
    getDefaultAutoSelectFamilyAttemptTimeout: () => value,
    setDefaultAutoSelectFamilyAttemptTimeout: (next) => {
      writes.push(next);
      value = next;
    },
  };
}

describe("lengthenConnectAttempts", () => {
  const original = net.getDefaultAutoSelectFamilyAttemptTimeout();
  afterEach(() => net.setDefaultAutoSelectFamilyAttemptTimeout(original));

  it("Node 기본값 250ms 를 주소마다 2.5초로 늘린다", () => {
    const target = fakeDefault(250);
    expect(lengthenConnectAttempts(target)).toBe(2_500);
    expect(target.writes).toEqual([CONNECT_ATTEMPT_TIMEOUT_MS]);
  });

  it("운영자가 NODE_OPTIONS 로 더 길게 잡은 값은 줄이지 않는다", () => {
    const target = fakeDefault(5_000);
    expect(lengthenConnectAttempts(target)).toBe(5_000);
    expect(target.writes).toEqual([]);
  });

  it("인자가 없으면 이 프로세스의 node:net 기본값을 바꾼다", () => {
    net.setDefaultAutoSelectFamilyAttemptTimeout(250);
    expect(lengthenConnectAttempts()).toBe(CONNECT_ATTEMPT_TIMEOUT_MS);
    expect(net.getDefaultAutoSelectFamilyAttemptTimeout()).toBe(CONNECT_ATTEMPT_TIMEOUT_MS);
  });
});

const REPO = new URL("../../../../", import.meta.url);

const SERVER_ENTRIES = [
  "apps/web/src/server.ts",
  "apps/worker/src/main.ts",
  "apps/cli/src/cli.ts",
  "apps/desktop/src/main/main.ts",
];

function bodyAfterImports(source: string): string {
  return source.replace(/^import[\s\S]*?from\s+"[^"]+";\n/gm, "").trimStart();
}

describe("서버 진입점", () => {
  it.each(SERVER_ENTRIES)("%s 는 import 다음 첫 문장으로 연결 시도 시간을 늘린다", (entry) => {
    const source = readFileSync(new URL(entry, REPO), "utf8");
    expect(source).toContain(
      'import { lengthenConnectAttempts } from "@ganger/app/network/connect-attempt";',
    );
    expect(bodyAfterImports(source).startsWith("lengthenConnectAttempts();\n")).toBe(true);
  });
});
