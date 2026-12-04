// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { Linking } from "react-native";
import { afterEach, describe, expect, it, vi } from "vitest";

import { CameraQrScanner } from "./camera-qr-scanner";

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);

const camera = vi.hoisted(() => ({
  permission: null as { granted: boolean; canAskAgain: boolean } | null,
  requests: 0,
}));

vi.mock("expo-camera", () => ({
  CameraView: () => null,
  useCameraPermissions: () => [
    camera.permission,
    () => {
      camera.requests += 1;
      return Promise.resolve(camera.permission);
    },
  ],
}));

const cleanups: Array<() => void> = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
  camera.requests = 0;
  Reflect.deleteProperty(Linking, "openSettings");
});

function mount(onPaste: () => void = () => undefined) {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  act(() => root.render(<CameraQrScanner onRead={() => undefined} onPaste={onPaste} />));
  cleanups.push(() => {
    act(() => root.unmount());
    host.remove();
  });
  return host;
}

const byLabel = (host: HTMLElement, label: string) =>
  host.querySelector<HTMLElement>(`[aria-label="${label}"]`);

async function press(element: HTMLElement | null) {
  if (element === null) throw new Error("element not found");
  await act(async () => {
    element.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await Promise.resolve();
  });
}

describe("카메라 QR 스캐너(GAN-12)", () => {
  it("카메라를 거부하면 짧게 알리고 설정 열기와 QR 내용 붙여 넣기를 둔다", async () => {
    camera.permission = { granted: false, canAskAgain: false };
    const openSettings = vi.fn<() => Promise<void>>(() => Promise.resolve());
    Reflect.set(Linking, "openSettings", openSettings);
    const onPaste = vi.fn<() => void>();
    const host = mount(onPaste);
    expect(host.querySelector('[role="alert"]')?.textContent).toBe(
      "카메라를 쓸 수 없어요. QR 내용을 붙여 넣어 연결해 주세요.",
    );
    expect(host.textContent).not.toContain("QR을 화면에 맞춰 주세요");
    await press(byLabel(host, "설정 열기"));
    expect(openSettings).toHaveBeenCalledOnce();
    await press(byLabel(host, "QR 내용 붙여 넣어 연결"));
    expect(onPaste).toHaveBeenCalledOnce();
    expect(camera.requests).toBe(0);
  });

  it("아직 묻지 않았으면 안내 없이 카메라 권한을 묻고 카메라 틀 자리를 잡아 둔다", () => {
    camera.permission = { granted: false, canAskAgain: true };
    const host = mount();
    expect(host.querySelector('[role="alert"]')).toBeNull();
    expect(host.textContent).not.toContain("QR을 화면에 맞춰 주세요");
    expect(host.querySelector('[data-testid="camera-frame"]')).not.toBeNull();
    expect(camera.requests).toBe(1);
  });

  it("권한을 읽기 전에도 카메라 틀 자리를 잡아 둔다", () => {
    camera.permission = null;
    const host = mount();
    expect(host.querySelector('[data-testid="camera-frame"]')).not.toBeNull();
    expect(host.textContent).toBe("");
  });

  it("허용됐을 때만 QR을 화면에 맞추라고 안내한다", () => {
    camera.permission = { granted: true, canAskAgain: true };
    const host = mount();
    expect(host.textContent).toContain("QR을 화면에 맞춰 주세요");
    expect(host.querySelector('[data-testid="camera-frame"]')).not.toBeNull();
  });
});
