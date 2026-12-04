// @vitest-environment jsdom
import { CONTRACT_VERSION, V1_PATHS, connectionQrText } from "@ganger/api";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AccessibilityInfo } from "react-native";

import type { FetchLike } from "./client";
import { ConnectScreen } from "./connect-screen";
import type { MessageKey } from "../i18n";
import type { StoredConnection } from "./stored-connection";

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);

const scanner = vi.hoisted(() => ({
  camera: false,
  permission: { granted: false, canAskAgain: false },
}));

vi.mock("expo-camera", () => ({
  CameraView: () => null,
  useCameraPermissions: () => [scanner.permission, () => Promise.resolve(scanner.permission)],
}));

vi.mock("./qr-scanner", async (importOriginal) => {
  const web = await importOriginal<typeof import("./qr-scanner")>();
  const native = await import("./camera-qr-scanner");
  return {
    get QrScanner() {
      return scanner.camera ? native.CameraQrScanner : web.QrScanner;
    },
    get CAN_SCAN_QR() {
      return scanner.camera;
    },
  };
});

const cleanups: Array<() => void> = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
  scanner.camera = false;
  vi.restoreAllMocks();
});

const unusedFetch: FetchLike = () => Promise.reject(new Error("no request expected"));

const SERVER = "https://ganger.example.com";

const connectingFetch: FetchLike = (url) => {
  if (new URL(url).pathname !== V1_PATHS.connect) {
    return Promise.reject(new Error(`unexpected request: ${url}`));
  }
  return Promise.resolve(
    Response.json({
      meta: { serverVersion: "0.4.0", contractVersion: CONTRACT_VERSION },
      data: { deviceId: "new", token: "new-token" },
    }),
  );
};

function mount({
  notice = null,
  onDemo = () => undefined,
  fetcher = unusedFetch,
  onConnected = () => Promise.resolve(),
}: {
  notice?: MessageKey | null;
  onDemo?: () => void;
  fetcher?: FetchLike;
  onConnected?: (connection: StoredConnection) => Promise<void>;
} = {}) {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  act(() =>
    root.render(
      <ConnectScreen
        fetcher={fetcher}
        deviceName="Acme iPhone"
        notice={notice}
        onConnected={onConnected}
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
    const paste = byLabel(host, "QR 내용 붙여 넣어 연결");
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
    scanner.camera = true;
    scanner.permission = { granted: true, canAskAgain: true };
    const host = mount();
    await press(host, "QR 읽기");
    expect(host.textContent).toContain("QR을 화면에 맞춰 주세요");
    expect(byLabel(host, "QR 읽기")).toBeNull();
    await press(host, "그만 읽기");
    expect(byLabel(host, "QR 읽기")).not.toBeNull();
  });

  it("코드 붙여 넣어 연결을 누르면 입력칸을 연다", async () => {
    const host = mount();
    await press(host, "QR 내용 붙여 넣어 연결");
    expect(host.querySelector('input[aria-label="QR 내용 붙여 넣기"]')).not.toBeNull();
    expect(byLabel(host, "붙여 넣은 내용으로 연결")).not.toBeNull();
    expect(byLabel(host, "QR 내용 붙여 넣어 연결")).toBeNull();
  });

  it("붙여 넣기 칸은 바로 포커스를 받고 URL 키보드에 맞춤법을 끄며 Return으로 연결한다", async () => {
    const connected = vi.fn<(connection: StoredConnection) => Promise<void>>(() =>
      Promise.resolve(),
    );
    const host = mount({ fetcher: connectingFetch, onConnected: connected });
    await press(host, "QR 내용 붙여 넣어 연결");
    const input = host.querySelector<HTMLInputElement>('input[aria-label="QR 내용 붙여 넣기"]');
    if (input === null) throw new Error("no paste field");
    expect(document.activeElement).toBe(input);
    expect(input.getAttribute("inputmode") ?? input.getAttribute("type")).toBe("url");
    expect(input.getAttribute("spellcheck")).toBe("false");
    expect(input.getAttribute("enterkeyhint")).toBe("go");
    await typePaste(host, connectionQrText({ server: SERVER, code: "code-1" }));
    await act(async () => {
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(connected).toHaveBeenCalledExactlyOnceWith({
      server: SERVER,
      token: "new-token",
      deviceId: "new",
    });
  });

  it("연결에 성공해도 저장이 끝날 때까지 연결하는 중을 보이고 버튼을 꺼 둔다", async () => {
    const announce = vi.spyOn(AccessibilityInfo, "announceForAccessibility");
    let finishSaving = () => undefined as void;
    const saving = new Promise<void>((resolve) => {
      finishSaving = resolve;
    });
    const host = mount({ fetcher: connectingFetch, onConnected: () => saving });
    await press(host, "QR 내용 붙여 넣어 연결");
    await typePaste(host, connectionQrText({ server: SERVER, code: "code-1" }));
    await act(async () => {
      byLabel(host, "붙여 넣은 내용으로 연결")?.dispatchEvent(
        new MouseEvent("click", { bubbles: true }),
      );
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(announce).toHaveBeenCalledWith("연결하는 중이에요");
    expect(host.querySelector('[data-testid="busy-text"]')?.textContent).toBe("연결하는 중이에요");
    expect(byLabel(host, "붙여 넣은 내용으로 연결")?.getAttribute("aria-disabled")).toBe("true");
    expect(byLabel(host, "QR 읽기")?.getAttribute("aria-disabled")).toBe("true");
    await act(async () => {
      finishSaving();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(host.querySelector('[data-testid="busy-text"]')).toBeNull();
    expect(byLabel(host, "붙여 넣은 내용으로 연결")?.getAttribute("aria-disabled")).not.toBe(
      "true",
    );
  });

  it("카메라를 거부하면 설정 열기와 QR 내용 붙여 넣기를 두고, 붙여 넣기를 누르면 칸을 연다", async () => {
    scanner.camera = true;
    scanner.permission = { granted: false, canAskAgain: false };
    const host = mount();
    await press(host, "QR 읽기");
    expect(byLabel(host, "설정 열기")).not.toBeNull();
    expect(host.textContent).not.toContain("QR을 화면에 맞춰 주세요");
    expect(host.querySelectorAll('[aria-label="QR 내용 붙여 넣어 연결"]')).toHaveLength(1);
    await press(host, "QR 내용 붙여 넣어 연결");
    expect(host.querySelector('input[aria-label="QR 내용 붙여 넣기"]')).not.toBeNull();
    expect(byLabel(host, "설정 열기")).toBeNull();
  });

  it("카메라가 없는 웹 빌드에서는 QR 읽기가 붙여 넣기 칸을 바로 연다", async () => {
    const host = mount();
    await press(host, "QR 읽기");
    expect(host.querySelector('[role="alert"]')).toBeNull();
    expect(host.querySelector('input[aria-label="QR 내용 붙여 넣기"]')).not.toBeNull();
  });

  it("서버 없이 둘러보기를 누르면 데모로 간다", async () => {
    const onDemo = vi.fn<() => void>();
    const host = mount({ onDemo });
    await press(host, "서버 없이 둘러보기");
    expect(onDemo).toHaveBeenCalledOnce();
  });

  it("오류 문구는 주 버튼 바로 위에 보인다", async () => {
    const host = mount();
    await press(host, "QR 내용 붙여 넣어 연결");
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
