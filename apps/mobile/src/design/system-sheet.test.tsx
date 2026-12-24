// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { onIos, systemSheet } from "../testing/system-sheet";
import { Button, Sheet } from "./components";

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);

const cleanups: Array<() => void> = [];

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
  vi.useRealTimers();
});

function Draft() {
  const [draft, setDraft] = useState("");
  return <Button label={`쓴 글: ${draft}`} onPress={() => setDraft("쓰던 답")} />;
}

function mountSheet({ refusesClose = false }: { refusesClose?: boolean } = {}) {
  const onClose = vi.fn<() => void>();
  const onDismiss = vi.fn<() => void>();
  let choose: (run: string | null) => void = () => undefined;
  function Parent() {
    const [run, setRun] = useState<string | null>("첫 런");
    choose = setRun;
    return (
      <Sheet
        visible={run !== null}
        title="런"
        closeLabel="닫기"
        onClose={() => {
          onClose();
          if (!refusesClose) setRun(null);
        }}
        onDismiss={onDismiss}
      >
        {run}
        <Draft />
      </Sheet>
    );
  }
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  cleanups.push(() => {
    act(() => root.unmount());
    host.remove();
  });
  act(() => {
    root.render(
      <SafeAreaProvider
        initialMetrics={{
          frame: { x: 0, y: 0, width: 390, height: 844 },
          insets: { top: 0, left: 0, right: 0, bottom: 0 },
        }}
      >
        <Parent />
      </SafeAreaProvider>,
    );
  });
  return { onClose, onDismiss, choose: (run: string | null) => act(() => choose(run)) };
}

const shownText = () =>
  systemSheet().presented
    ? (document.body.querySelector('[data-testid="sheet"]')?.textContent ?? null)
    : null;
const waitLong = () =>
  act(() => {
    vi.advanceTimersByTime(60_000);
  });

describe("시스템이 닫은 시트(GAN-169)", () => {
  onIos();

  it.each(["첫 런", "다른 런"])(
    "onDismiss가 오지 않아도 닫힘을 한 번 알리고, 부모가 「%s」을 열면 내용이 보인다",
    (next) => {
      const { onClose, choose } = mountSheet();
      act(() => systemSheet().startSystemClose());
      expect(onClose).not.toHaveBeenCalled();
      waitLong();
      expect(onClose).toHaveBeenCalledOnce();
      choose(next);
      expect(shownText()).toContain(next);
    },
  );

  it("기다리다 닫은 뒤 늦게 온 onDismiss는 닫힘을 다시 알리지 않는다", () => {
    const { onClose, choose } = mountSheet();
    act(() => systemSheet().startSystemClose());
    waitLong();
    choose("다른 런");
    act(() => systemSheet().finishDismiss());
    expect(onClose).toHaveBeenCalledOnce();
    expect(shownText()).toContain("다른 런");
  });

  it("두 이벤트가 한 묶음에 와도 닫힘을 한 번 알리고 다시 연다", () => {
    const { onClose, onDismiss, choose } = mountSheet();
    act(() => {
      const sheet = systemSheet();
      sheet.startSystemClose();
      sheet.finishDismiss();
    });
    expect(onClose).toHaveBeenCalledOnce();
    expect(onDismiss).toHaveBeenCalledOnce();
    expect(shownText()).toBeNull();
    waitLong();
    expect(onClose).toHaveBeenCalledOnce();
    choose("첫 런");
    expect(shownText()).toContain("첫 런");
  });

  it("두 이벤트가 한 묶음에 왔는데 부모가 닫기를 거절하면 시트를 다시 띄운다", () => {
    const { onClose } = mountSheet({ refusesClose: true });
    act(() => {
      const sheet = systemSheet();
      sheet.startSystemClose();
      sheet.finishDismiss();
    });
    expect(onClose).toHaveBeenCalledOnce();
    expect(shownText()).toContain("첫 런");
  });

  it("두 이벤트가 차례로 오면 다 내려간 뒤 닫힘을 한 번 알리고 다시 연다", () => {
    const { onClose, onDismiss, choose } = mountSheet();
    act(() => systemSheet().startSystemClose());
    expect(onClose).not.toHaveBeenCalled();
    act(() => systemSheet().finishDismiss());
    waitLong();
    expect(onClose).toHaveBeenCalledOnce();
    expect(onDismiss).toHaveBeenCalledOnce();
    choose("첫 런");
    expect(shownText()).toContain("첫 런");
  });

  it("닫기를 거절당한 시트는 쓰던 내용을 지닌 채 다시 뜬다", () => {
    const { onClose } = mountSheet({ refusesClose: true });
    act(() => {
      document.body
        .querySelector('[data-testid="sheet"] [role="button"]')
        ?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(shownText()).toContain("쓴 글: 쓰던 답");
    act(() => systemSheet().startSystemClose());
    expect(document.body.textContent).toContain("쓴 글: 쓰던 답");
    act(() => systemSheet().finishDismiss());
    expect(onClose).toHaveBeenCalledOnce();
    expect(shownText()).toContain("쓴 글: 쓰던 답");
  });

  it("앱이 닫으면 onDismiss만 부르고 닫힘은 알리지 않는다", () => {
    const { onClose, onDismiss, choose } = mountSheet();
    choose(null);
    expect(shownText()).toBeNull();
    act(() => systemSheet().finishDismiss());
    waitLong();
    expect(onClose).not.toHaveBeenCalled();
    expect(onDismiss).toHaveBeenCalledOnce();
  });

  it("시스템이 닫는 중에 앱도 닫으면 닫힘을 알리지 않고 다음 시트를 연다", () => {
    const { onClose, choose } = mountSheet();
    act(() => systemSheet().startSystemClose());
    choose(null);
    choose("다른 런");
    act(() => systemSheet().finishDismiss());
    waitLong();
    expect(onClose).not.toHaveBeenCalled();
    expect(shownText()).toContain("다른 런");
  });
});
