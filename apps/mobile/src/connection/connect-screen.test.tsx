// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { FetchLike } from "./client";
import { ConnectScreen } from "./connect-screen";
import type { MessageKey } from "../i18n";

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);

const cleanups: Array<() => void> = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
});

const unusedFetch: FetchLike = () => Promise.reject(new Error("no request expected"));

function mount({
  notice = null,
  onDemo = () => undefined,
}: { notice?: MessageKey | null; onDemo?: () => void } = {}) {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  act(() =>
    root.render(
      <ConnectScreen
        fetcher={unusedFetch}
        deviceName="Acme iPhone"
        notice={notice}
        onConnected={() => undefined}
        onDemo={onDemo}
      />,
    ),
  );
  cleanups.push(() => {
    act(() => root.unmount());
    host.remove();
  });
  return host;
}

const byLabel = (host: HTMLElement, label: string) =>
  host.querySelector<HTMLElement>(`[aria-label="${label}"]`);

async function press(host: HTMLElement, label: string) {
  const element = byLabel(host, label);
  if (element === null) throw new Error(`no element: ${label}`);
  await act(async () => {
    element.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await Promise.resolve();
  });
}

async function typePaste(host: HTMLElement, text: string) {
  const input = host.querySelector<HTMLInputElement>('input[aria-label="QR 내용 붙여 넣기"]');
  if (input === null) throw new Error("no paste field");
  await act(async () => {
    Reflect.set(HTMLInputElement.prototype, "value", text, input);
    input.dispatchEvent(new Event("input", { bubbles: true }));
    await Promise.resolve();
  });
}

function isAbove(upper: Element, lower: Element): boolean {
  return (upper.compareDocumentPosition(lower) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
}

describe("연결 화면 세 단계 안내(GAN-13)", () => {
  it("브랜드 줄, 제목, 세 단계 목록을 보이고 마스코트는 화면 읽기에서 숨긴다", () => {
    const host = mount();
    expect(host.querySelector('[data-testid="mascot-default"]')?.getAttribute("aria-hidden")).toBe(
      "true",
    );
    expect(byLabel(host, "Ganger")).not.toBeNull();
    const heading = host.querySelector('[role="heading"]');
    expect(heading?.textContent).toBe("맥의 Ganger와\n연결해요");
    expect(host.textContent).toContain("맥에 뜬 QR 하나만 읽으면 끝나요.");
    const list = host.querySelector('[data-testid="step-list"]');
    if (list === null) throw new Error("no step list");
    expect(list.getAttribute("role") ?? list.tagName.toLowerCase()).toMatch(/^(list|ul)$/);
    const items = [...list.children].map((item) => item.textContent);
    expect(items).toEqual([
      "1맥에서 Ganger를 열어요",
      "2Settings › 모바일로 가요",
      "3휴대폰에서 열기를 켜면 QR이 보여요",
    ]);
  });

  it("주 버튼은 QR 읽기 하나이고, 붙여 넣기 버튼과 서버 없이 둘러보기 링크가 아래에 있다", () => {
    const host = mount();
    const primaries = host.querySelectorAll('[data-testid="button-primary"]');
    expect([...primaries].map((button) => button.getAttribute("aria-label"))).toEqual(["QR 읽기"]);
    const paste = byLabel(host, "코드 붙여 넣어 연결");
    const demo = byLabel(host, "서버 없이 둘러보기");
    if (paste === null || demo === null) throw new Error("missing action");
    expect(demo.getAttribute("data-testid")).toBe("text-button-underline");
    const primary = primaries[0];
    if (primary === undefined) throw new Error("no primary");
    expect(isAbove(primary, paste)).toBe(true);
    expect(isAbove(paste, demo)).toBe(true);
    expect(host.querySelector('input[aria-label="QR 내용 붙여 넣기"]')).toBeNull();
  });

  it("QR 읽기를 누르면 스캔을 시작하고 그만 읽기로 멈춘다", async () => {
    const host = mount();
    await press(host, "QR 읽기");
    expect(host.textContent).toContain("QR을 화면에 맞춰 주세요");
    expect(byLabel(host, "QR 읽기")).toBeNull();
    await press(host, "그만 읽기");
    expect(byLabel(host, "QR 읽기")).not.toBeNull();
  });

  it("코드 붙여 넣어 연결을 누르면 입력칸을 연다", async () => {
    const host = mount();
    await press(host, "코드 붙여 넣어 연결");
    expect(host.querySelector('input[aria-label="QR 내용 붙여 넣기"]')).not.toBeNull();
    expect(byLabel(host, "붙여 넣은 내용으로 연결")).not.toBeNull();
    expect(byLabel(host, "코드 붙여 넣어 연결")).toBeNull();
  });

  it("서버 없이 둘러보기를 누르면 데모로 간다", async () => {
    const onDemo = vi.fn<() => void>();
    const host = mount({ onDemo });
    await press(host, "서버 없이 둘러보기");
    expect(onDemo).toHaveBeenCalledOnce();
  });

  it("오류 문구는 주 버튼 바로 위에 보인다", async () => {
    const host = mount();
    await press(host, "코드 붙여 넣어 연결");
    await typePaste(host, "https://example.com");
    await press(host, "붙여 넣은 내용으로 연결");
    const alert = host.querySelector('[role="alert"]');
    const primary = byLabel(host, "QR 읽기");
    if (alert === null || primary === null) throw new Error("missing alert or primary");
    expect(alert.textContent).toBe("Ganger 기기 연결 QR이 아니에요.");
    expect(isAbove(alert, primary)).toBe(true);
    expect(alert.nextElementSibling).toBe(primary);
    const list = host.querySelector('[data-testid="step-list"]');
    if (list === null) throw new Error("no step list");
    expect(isAbove(list, alert)).toBe(true);
  });

  it("알림 문구도 주 버튼 위에 보인다", () => {
    const host = mount({ notice: "connection.disconnected" });
    const alert = host.querySelector('[role="alert"]');
    const primary = byLabel(host, "QR 읽기");
    if (alert === null || primary === null) throw new Error("missing alert or primary");
    expect(alert.textContent).toBe("이 기기 연결을 끊었어요.");
    expect(isAbove(alert, primary)).toBe(true);
  });
});
