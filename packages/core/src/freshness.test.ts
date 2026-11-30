import { describe, expect, it } from "vitest";
import {
  CALM_IDLE,
  OUTAGE_REVEAL,
  REFRESH_REVEAL,
  calmRevealEnded,
  calmRevealNextChangeAt,
  calmRevealShown,
  calmRevealStarted,
  reconnectDelayMs,
} from "./freshness.js";
import type { CalmReveal } from "./freshness.js";

describe("다시 붙는 간격", () => {
  it("1s, 2s, 5s, 15s, 30s, 60s 로 늘고 그 뒤는 60s 에 머문다", () => {
    expect([0, 1, 2, 3, 4, 5, 6, 20].map(reconnectDelayMs)).toEqual([
      1_000, 2_000, 5_000, 15_000, 30_000, 60_000, 60_000, 60_000,
    ]);
  });

  it("음수 실패 수는 처음 간격으로 본다", () => {
    expect(reconnectDelayMs(-3)).toBe(1_000);
  });
});

function outage(steps: Array<[number, "start" | "end"]>): CalmReveal {
  return steps.reduce<CalmReveal>(
    (state, [at, step]) =>
      step === "start"
        ? calmRevealStarted(state, at, OUTAGE_REVEAL)
        : calmRevealEnded(state, at, OUTAGE_REVEAL),
    CALM_IDLE,
  );
}

describe("끊김 표시(calm reveal)", () => {
  it("끊긴 지 5초가 지나야 보인다", () => {
    const state = outage([[0, "start"]]);
    expect(calmRevealShown(state, 4_999, OUTAGE_REVEAL)).toBe(false);
    expect(calmRevealShown(state, 5_000, OUTAGE_REVEAL)).toBe(true);
    expect(calmRevealNextChangeAt(state, 1_000, OUTAGE_REVEAL)).toBe(5_000);
  });

  it("5초 안에 회복하면 끝까지 보이지 않는다", () => {
    const state = outage([
      [0, "start"],
      [3_000, "end"],
    ]);
    expect(state).toEqual(CALM_IDLE);
    expect(calmRevealShown(state, 5_000, OUTAGE_REVEAL)).toBe(false);
  });

  it("한 번 보이면 최소 2초는 보인다", () => {
    const state = outage([
      [0, "start"],
      [5_200, "end"],
    ]);
    expect(calmRevealShown(state, 6_999, OUTAGE_REVEAL)).toBe(true);
    expect(calmRevealShown(state, 7_000, OUTAGE_REVEAL)).toBe(false);
    expect(calmRevealNextChangeAt(state, 6_000, OUTAGE_REVEAL)).toBe(7_000);
  });

  it("회복 뒤 1초 더 보인다", () => {
    const state = outage([
      [0, "start"],
      [20_000, "end"],
    ]);
    expect(calmRevealShown(state, 20_999, OUTAGE_REVEAL)).toBe(true);
    expect(calmRevealShown(state, 21_000, OUTAGE_REVEAL)).toBe(false);
    expect(calmRevealNextChangeAt(state, 21_000, OUTAGE_REVEAL)).toBeNull();
  });

  it("회복 뒤 1초 안에 다시 끊기면 같은 끊김으로 보고 바로 보인다", () => {
    const state = outage([
      [0, "start"],
      [20_000, "end"],
      [20_500, "start"],
    ]);
    expect(state).toEqual({ kind: "active", since: 0 });
    expect(calmRevealShown(state, 20_500, OUTAGE_REVEAL)).toBe(true);
  });

  it("다 사라진 뒤 다시 끊기면 새 끊김이라 다시 5초를 기다린다", () => {
    const state = outage([
      [0, "start"],
      [20_000, "end"],
      [30_000, "start"],
    ]);
    expect(calmRevealShown(state, 34_999, OUTAGE_REVEAL)).toBe(false);
    expect(calmRevealShown(state, 35_000, OUTAGE_REVEAL)).toBe(true);
  });

  it("바로 보여야 하는 문제는 기다리지 않는다", () => {
    const state = calmRevealStarted(CALM_IDLE, 1_000, OUTAGE_REVEAL, true);
    expect(calmRevealShown(state, 1_000, OUTAGE_REVEAL)).toBe(true);
  });

  it("이미 기다리는 끊김에 바로 보일 문제가 겹치면 앞당긴다", () => {
    const waiting = calmRevealStarted(CALM_IDLE, 0, OUTAGE_REVEAL);
    const state = calmRevealStarted(waiting, 1_000, OUTAGE_REVEAL, true);
    expect(calmRevealShown(state, 1_000, OUTAGE_REVEAL)).toBe(true);
    expect(calmRevealStarted(state, 2_000, OUTAGE_REVEAL)).toBe(state);
  });
});

describe("다시 읽기 선(refresh reveal)", () => {
  it("0.4초 안에 끝나면 보이지 않는다", () => {
    const started = calmRevealStarted(CALM_IDLE, 0, REFRESH_REVEAL);
    expect(calmRevealEnded(started, 399, REFRESH_REVEAL)).toEqual(CALM_IDLE);
  });

  it("0.4초를 넘으면 보이고, 보이면 최소 0.4초 유지한다", () => {
    const started = calmRevealStarted(CALM_IDLE, 0, REFRESH_REVEAL);
    expect(calmRevealShown(started, 400, REFRESH_REVEAL)).toBe(true);
    const ended = calmRevealEnded(started, 500, REFRESH_REVEAL);
    expect(calmRevealShown(ended, 799, REFRESH_REVEAL)).toBe(true);
    expect(calmRevealShown(ended, 800, REFRESH_REVEAL)).toBe(false);
  });
});
