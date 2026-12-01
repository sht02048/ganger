// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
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
});

function mount() {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  act(() => root.render(<CameraQrScanner onRead={() => undefined} />));
  cleanups.push(() => {
    act(() => root.unmount());
    host.remove();
  });
  return host;
}

describe("카메라 QR 스캐너(GAN-12)", () => {
  it("카메라를 거부하면 서버 맥에서 QR 내용을 복사해 붙여 넣는 길을 알려 준다", () => {
    camera.permission = { granted: false, canAskAgain: false };
    const host = mount();
    const alert = host.querySelector('[role="alert"]');
    expect(alert?.textContent).toContain(
      "서버 맥의 Settings › 모바일에서 QR 내용 복사를 누른 뒤 아래에서 코드를 붙여 넣으면 연결할 수 있어요.",
    );
    expect(camera.requests).toBe(0);
  });

  it("아직 묻지 않았으면 안내 없이 카메라 권한을 묻는다", () => {
    camera.permission = { granted: false, canAskAgain: true };
    const host = mount();
    expect(host.querySelector('[role="alert"]')).toBeNull();
    expect(camera.requests).toBe(1);
  });
});
