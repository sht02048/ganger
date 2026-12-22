// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useNow } from "./use-now";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const NOW = Date.parse("2026-12-22T01:00:00Z");

function Clock({ ticking }: { ticking: boolean }) {
  const now = useNow(ticking, 1_000);
  return <p>{now === null ? "unknown" : String(now)}</p>;
}

let container: HTMLDivElement;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
  vi.setSystemTime(NOW);
  container = document.createElement("div");
  document.body.append(container);
});

afterEach(() => {
  container.remove();
  vi.useRealTimers();
});

describe("useNow(C25)", () => {
  it("서버 렌더에서는 시간을 그리지 않아 하이드레이션과 첫 그림이 같다", () => {
    const html = renderToString(<Clock ticking />);
    expect(html).toContain("unknown");
    container.innerHTML = html;
    const errors: unknown[] = [];
    act(() => {
      hydrateRoot(container, <Clock ticking />, {
        onRecoverableError: (error) => errors.push(error),
      });
    });
    expect(errors).toEqual([]);
    expect(container.textContent).toBe(String(NOW));
  });

  it("마운트한 뒤 effect 에서 지금 시각을 채우고, 도는 동안만 간격마다 바꾼다", () => {
    const root = createRoot(container);
    act(() => {
      root.render(<Clock ticking={false} />);
    });
    expect(container.textContent).toBe(String(NOW));

    act(() => {
      vi.advanceTimersByTime(3_000);
    });
    expect(container.textContent).toBe(String(NOW));

    act(() => {
      root.render(<Clock ticking />);
    });
    expect(container.textContent).toBe(String(NOW + 3_000));
    act(() => {
      vi.advanceTimersByTime(1_000);
    });
    expect(container.textContent).toBe(String(NOW + 4_000));
    act(() => {
      root.unmount();
    });
  });
});
