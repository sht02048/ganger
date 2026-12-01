// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { Linking } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { afterEach, describe, expect, it, vi } from "vitest";

import { privacyPolicyUrlOf } from "./privacy-policy";
import { INITIAL_NOTIFICATION_PREFERENCES, SettingsScreen } from "./settings-screen";
import type { SettingsConnection } from "./settings-screen";

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);

const POLICY = "https://example.com/acme/ganger/privacy";
const mounted: Array<() => void> = [];

afterEach(() => {
  for (const unmount of mounted.splice(0)) unmount();
  vi.restoreAllMocks();
});

const connection: SettingsConnection = {
  server: "https://ganger.example.com",
  status: "연결됨",
  serverVersion: null,
  deviceName: null,
  disconnectFailed: false,
  disconnecting: false,
  forgetFailed: false,
  onDisconnect: () => undefined,
  onForgetLocal: () => undefined,
};

const demo = {
  emptyPreview: false,
  onEmptyPreviewChange: () => undefined,
  preferences: INITIAL_NOTIFICATION_PREFERENCES,
  onPreferencesChange: () => undefined,
};

function mount(props: { mode: "live" | "demo"; privacyPolicyUrl: string | null }): HTMLElement {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  act(() => {
    root.render(
      <SafeAreaProvider
        initialMetrics={{
          frame: { x: 0, y: 0, width: 390, height: 844 },
          insets: { top: 0, left: 0, right: 0, bottom: 0 },
        }}
      >
        <SettingsScreen
          {...(props.mode === "live" ? { connection } : { demo })}
          privacyPolicyUrl={props.privacyPolicyUrl}
          onBack={() => undefined}
        />
      </SafeAreaProvider>,
    );
  });
  mounted.push(() => {
    act(() => root.unmount());
    host.remove();
  });
  return host;
}

const policyLink = (host: HTMLElement) => host.querySelector('[aria-label="개인정보 처리방침"]');

async function press(element: Element | null) {
  if (element === null) throw new Error("element not found");
  await act(async () => {
    element.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

describe("앱 안 개인정보 처리방침 링크(GAN-11)", () => {
  it.each(["live", "demo"] as const)(
    "%s 설정에 처리방침 링크를 두고 누르면 주소를 연다",
    async (mode) => {
      const openURL = vi.spyOn(Linking, "openURL").mockResolvedValue(undefined);
      const host = mount({ mode, privacyPolicyUrl: POLICY });
      expect(policyLink(host)?.getAttribute("role")).toBe("link");
      await press(policyLink(host));
      expect(openURL).toHaveBeenCalledExactlyOnceWith(POLICY);
    },
  );

  it.each(["live", "demo"] as const)("빌드에 주소가 없으면 %s 설정에서 줄을 숨긴다", (mode) => {
    const host = mount({ mode, privacyPolicyUrl: null });
    expect(policyLink(host)).toBeNull();
    expect(host.textContent).not.toContain("개인정보 처리방침");
  });

  it("열지 못하면 설정 화면에서 알린다", async () => {
    vi.spyOn(Linking, "openURL").mockRejectedValue(new Error("no handler"));
    const host = mount({ mode: "demo", privacyPolicyUrl: POLICY });
    await press(policyLink(host));
    expect(host.textContent).toContain("처리방침을 열지 못했어요");
  });
});

describe("빌드 설정의 처리방침 주소 읽기(GAN-11)", () => {
  it("extra 의 https 주소를 읽는다", () => {
    expect(privacyPolicyUrlOf({ privacyPolicyUrl: POLICY, eas: {} })).toBe(POLICY);
  });

  it.each([
    undefined,
    null,
    {},
    { privacyPolicyUrl: "" },
    { privacyPolicyUrl: "http://example.com/privacy" },
    { privacyPolicyUrl: "javascript:alert(1)" },
    { privacyPolicyUrl: 42 },
  ])("extra 가 %j 이면 주소가 없다고 본다", (extra) => {
    expect(privacyPolicyUrlOf(extra)).toBeNull();
  });
});
