// @vitest-environment jsdom
import type { HomePage } from "@ganger/app/home/model";
import { toRunId, toTicketKey } from "@ganger/core";
import { act } from "react";
import { createRoot } from "react-dom/client";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TIME_TEXT_TICK_MS, useAgedHomePage } from "./aged-page";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const MINUTE = 60_000;

let root: Root;
let shown: number[];

function Probe({ page, frozen }: { page: HomePage; frozen: boolean }) {
  const aged = useAgedHomePage(page, () => {}, frozen);
  shown.push(aged.doneToday.recent[0]?.endedAgoMs ?? Number.NaN);
  return null;
}

function advance(ms: number): void {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  shown = [];
  root = createRoot(document.createElement("div"));
});

afterEach(() => {
  act(() => root.unmount());
  vi.useRealTimers();
});

describe("띠가 있는 동안 카드 시간 멈추기(GAN-6 C4)", () => {
  it("멈춘 동안은 시간이 늘지 않고, 풀리면 실제로 지난 시간부터 다시 는다", () => {
    const received = 5 * MINUTE;
    const workspace = { id: "ws-commerce", name: "Commerce" };
    const page: HomePage = {
      workspace: { kind: "all" },
      attention: [],
      running: [],
      queued: [],
      endedRecently: [],
      runners: { list: [] },
      doneToday: {
        total: 1,
        recent: [
          {
            id: toRunId("run-1"),
            ticketKey: toTicketKey("ACME-1"),
            ticketTitle: null,
            workspace,
            summary: "succeeded",
            endedAt: "2026-11-30T02:55:00Z",
            endedAgoMs: received,
          },
        ],
      },
    };
    const draw = (frozen: boolean) => act(() => root.render(<Probe page={page} frozen={frozen} />));

    draw(false);
    advance(4 * TIME_TEXT_TICK_MS);
    expect(shown.at(-1)).toBe(received + MINUTE);

    draw(true);
    advance(3 * MINUTE);
    expect(shown.at(-1)).toBe(received + MINUTE);

    draw(false);
    expect(shown.at(-1)).toBe(received + 4 * MINUTE);
    advance(TIME_TEXT_TICK_MS);
    expect(shown.at(-1)).toBe(received + 4 * MINUTE + TIME_TEXT_TICK_MS);
  });
});
