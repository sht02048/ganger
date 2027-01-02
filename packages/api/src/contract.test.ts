import { describe, expect, it } from "vitest";

import {
  CLIENT_CONTRACT_HEADER,
  CONTRACT_VERSION,
  clientContractHeaders,
  contractFit,
  parseClientContractVersion,
} from "./contract.js";
import { v1MetaSchema } from "./envelope.js";
import { notificationKindReaches } from "./notifications.js";

const app = { contractVersion: 5, minServerContractVersion: 3 };

describe("계약 호환 범위", () => {
  it("계약 버전은 12다(MIN-262 스웜 팀 런 끝남 알림 종류)", () => {
    expect(CONTRACT_VERSION).toBe(12);
  });

  it.each([
    ["서버가 앱의 최소 계약과 같다", 3, 1, "compatible"],
    ["서버가 앱의 최소 계약보다 하나 낮다", 2, 1, "update-server"],
    ["서버의 최소 앱 계약이 앱과 같다", 9, 5, "compatible"],
    ["서버의 최소 앱 계약이 앱보다 하나 높다", 9, 6, "update-app"],
    ["서버가 더하기만 해 앱보다 앞선다", 9, 1, "compatible"],
  ] as const)("%s", (_name, contractVersion, minClientContractVersion, fit) => {
    expect(contractFit({ contractVersion, minClientContractVersion }, app)).toBe(fit);
  });

  it("범위 규칙 전의 서버 응답은 최소 앱 계약을 1로 읽는다", () => {
    expect(v1MetaSchema.parse({ serverVersion: "0.4.0", contractVersion: 1 })).toEqual({
      serverVersion: "0.4.0",
      contractVersion: 1,
      minClientContractVersion: 1,
    });
  });
});

describe("클라이언트 계약 버전", () => {
  it("앱은 자기 계약 버전을 헤더로 보낸다", () => {
    expect(clientContractHeaders()).toEqual({ [CLIENT_CONTRACT_HEADER]: "12" });
  });

  it.each([
    [null, null],
    ["11", 11],
    [" 9 ", 9],
    ["0", null],
    ["-1", null],
    ["11.5", null],
    ["abc", null],
    ["", null],
  ] as const)("헤더 %j는 %j로 읽는다", (value, expected) => {
    expect(parseClientContractVersion(value)).toBe(expected);
  });

  it("늦은 신호 알림은 계약 11 이상 클라이언트에만 닿고 다른 종류는 모두에게 닿는다", () => {
    expect(notificationKindReaches("late-signal", null)).toBe(false);
    expect(notificationKindReaches("late-signal", 10)).toBe(false);
    expect(notificationKindReaches("late-signal", 11)).toBe(true);
    expect(notificationKindReaches("failed", null)).toBe(true);
  });
});
