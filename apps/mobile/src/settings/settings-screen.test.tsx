// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { Linking } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { BadgeSync } from "../notifications/push-port";
import { embeddedVersionOf } from "./app-version";
import type { AppVersionSource } from "./app-version";
import { privacyPolicyUrlOf } from "./privacy-policy";
import { INITIAL_NOTIFICATION_PREFERENCES, SettingsScreen } from "./settings-screen";
import type { SettingsConnection, SettingsNotifications } from "./settings-screen";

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
  forgetting: false,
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

function mount(props: {
  mode: "live" | "demo";
  privacyPolicyUrl: string | null;
  connection?: Partial<SettingsConnection>;
  notifications?: SettingsNotifications;
  appVersion?: AppVersionSource;
}): HTMLElement {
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
          {...(props.mode === "live"
            ? { connection: { ...connection, ...props.connection } }
            : { demo })}
          {...(props.notifications === undefined ? {} : { notifications: props.notifications })}
          privacyPolicyUrl={props.privacyPolicyUrl}
          {...(props.appVersion === undefined ? {} : { appVersion: props.appVersion })}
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

const byLabel = (label: string) =>
  document.body.querySelector<HTMLElement>(`[aria-label="${label}"]`);

describe("연결 끊기와 이 기기에서만 지우기 확인(GAN-40)", () => {
  it("연결 끊기를 누르면 확인 시트를 띄우고, 확인 전에는 끊지 않는다", async () => {
    const onDisconnect = vi.fn<() => void>();
    mount({ mode: "live", privacyPolicyUrl: null, connection: { onDisconnect } });
    await press(byLabel("이 기기 연결 끊기"));
    expect(document.body.textContent).toContain("이 기기 연결을 끊을까요?");
    expect(document.body.textContent).toContain("끊으면 Mac에서 QR을 다시 읽어야 해요");
    expect(onDisconnect).not.toHaveBeenCalled();
    await press(byLabel("연결 끊기"));
    expect(onDisconnect).toHaveBeenCalledOnce();
  });

  it("확인 시트에서 닫기를 누르면 끊지 않는다", async () => {
    const onDisconnect = vi.fn<() => void>();
    mount({ mode: "live", privacyPolicyUrl: null, connection: { onDisconnect } });
    await press(byLabel("이 기기 연결 끊기"));
    const close = [...document.body.querySelectorAll('[data-testid="sheet"] [aria-label="닫기"]')];
    await press(close.at(-1) ?? null);
    expect(onDisconnect).not.toHaveBeenCalled();
  });

  it("끊는 중에는 라벨을 「끊는 중이에요」로 바꾸고 다시 누르지 못하게 한다", () => {
    mount({ mode: "live", privacyPolicyUrl: null, connection: { disconnecting: true } });
    const button = byLabel("끊는 중이에요");
    expect(button?.getAttribute("aria-disabled")).toBe("true");
    expect(byLabel("이 기기 연결 끊기")).toBeNull();
  });

  it("이 기기에서만 지우기도 확인을 거치고, 지우는 중에는 「지우는 중이에요」로 바꾼다", async () => {
    const onForgetLocal = vi.fn<() => void>();
    mount({
      mode: "live",
      privacyPolicyUrl: null,
      connection: { disconnectFailed: true, onForgetLocal },
    });
    await press(byLabel("이 기기에서만 지우기"));
    expect(document.body.textContent).toContain("이 기기에서만 지울까요?");
    expect(onForgetLocal).not.toHaveBeenCalled();
    await press(byLabel("이 기기에서 지우기"));
    expect(onForgetLocal).toHaveBeenCalledOnce();
  });

  it("지우는 중에는 두 버튼을 다 끈다", () => {
    mount({
      mode: "live",
      privacyPolicyUrl: null,
      connection: { disconnectFailed: true, forgetting: true },
    });
    expect(byLabel("지우는 중이에요")?.getAttribute("aria-disabled")).toBe("true");
    expect(byLabel("이 기기 연결 끊기")?.getAttribute("aria-disabled")).toBe("true");
  });

  it("서버 주소는 고를 수 있다", () => {
    const host = mount({ mode: "live", privacyPolicyUrl: null });
    const server = [...host.querySelectorAll("[dir]")].find(
      (element) => element.textContent === "https://ganger.example.com",
    );
    if (server === undefined) throw new Error("no server value");
    expect(getComputedStyle(server).userSelect).not.toBe("none");
    expect(server.className).toContain("userSelect");
  });
});

describe("알림 설정 불러오기(GAN-40)", () => {
  it("읽는 동안 「불러오는 중이에요」를 보인다", () => {
    const host = mount({
      mode: "live",
      privacyPolicyUrl: null,
      notifications: {
        preferences: null,
        loading: true,
        disabled: true,
        message: null,
        onChange: () => undefined,
      },
    });
    expect(host.textContent).toContain("불러오는 중이에요");
    expect(host.querySelector('[role="switch"]')).toBeNull();
  });

  it("다 읽으면 불러오는 중 문구를 거둔다", () => {
    const host = mount({
      mode: "live",
      privacyPolicyUrl: null,
      notifications: {
        preferences: INITIAL_NOTIFICATION_PREFERENCES,
        loading: false,
        disabled: false,
        message: null,
        onChange: () => undefined,
      },
    });
    expect(host.textContent).not.toContain("불러오는 중이에요");
    expect(host.querySelector('[role="switch"]')).not.toBeNull();
  });
});

describe("아이콘 숫자 진단 줄(GAN-49)", () => {
  const at = new Date(2026, 11, 5, 9, 7).toISOString();

  function mountWith(badgeSync: BadgeSync | null) {
    return mount({
      mode: "live",
      privacyPolicyUrl: null,
      notifications: {
        preferences: INITIAL_NOTIFICATION_PREFERENCES,
        disabled: false,
        message: null,
        badgeSync,
        onChange: () => undefined,
      },
    });
  }

  const line = (host: HTMLElement) => host.querySelector('[data-testid="badge-sync"]');

  it("알림 구역 맨 아래에 마지막 맞춤 숫자와 시각을 보인다", () => {
    const host = mountWith({ before: 1, target: 3, ok: true, after: 3, at, failure: null });
    expect(line(host)?.textContent).toBe("아이콘 숫자: 마지막 맞춤 3 · 12월 5일 09:07");
    const text = host.textContent;
    expect(text.indexOf("Expo Push를 거쳐 와요")).toBeLessThan(text.indexOf("아이콘 숫자"));
    expect(text.indexOf("아이콘 숫자")).toBeLessThan(text.indexOf("받을 알림"));
  });

  it("맞추지 못했으면 실패와 이유를 보인다", () => {
    const host = mountWith({ before: 1, target: 0, ok: false, after: 1, at, failure: "badge-off" });
    expect(line(host)?.textContent).toBe(
      "아이콘 숫자: 마지막 맞춤 0 실패 · 12월 5일 09:07 · iPhone 설정에서 Ganger 배지가 꺼져 있어요",
    );
  });

  it("아직 맞춘 적이 없으면 줄을 두지 않는다", () => {
    expect(line(mountWith(null))).toBeNull();
  });
});

describe("앱 버전에 OTA 업데이트와 설치 빌드 구분(GAN-72)", () => {
  const versionRow = (host: HTMLElement) =>
    Array.from(host.querySelectorAll("div")).find(
      (row) => row.firstElementChild?.textContent === "앱 버전" && row.children.length === 2,
    )?.lastElementChild?.textContent;

  it("내장 번들로 실행하면 버전 하나만 보인다", () => {
    const host = mount({
      mode: "demo",
      privacyPolicyUrl: null,
      appVersion: { running: "0.9.0", installed: "0.9.0", embeddedLaunch: true },
    });
    expect(versionRow(host)).toBe("0.9.0");
    expect(host.textContent).not.toContain("설치 빌드");
  });

  it("OTA 업데이트로 실행하면 실행 중 버전과 설치 빌드 버전을 함께 보인다", () => {
    const host = mount({
      mode: "live",
      privacyPolicyUrl: null,
      appVersion: { running: "0.10.1", installed: "0.9.0", embeddedLaunch: false },
    });
    expect(versionRow(host)).toBe("0.10.1 (설치 빌드 0.9.0)");
  });

  it("OTA 업데이트라도 실행 중 버전과 설치 빌드 버전이 같으면 하나만 보인다", () => {
    const host = mount({
      mode: "live",
      privacyPolicyUrl: null,
      appVersion: { running: "0.9.0", installed: "0.9.0", embeddedLaunch: false },
    });
    expect(versionRow(host)).toBe("0.9.0");
  });

  it("설치 빌드 버전을 읽지 못하면 실행 중 버전만 보인다", () => {
    const host = mount({
      mode: "live",
      privacyPolicyUrl: null,
      appVersion: { running: "0.10.1", installed: null, embeddedLaunch: false },
    });
    expect(versionRow(host)).toBe("0.10.1");
  });
});

describe("내장 app.config 에서 설치 빌드 버전 읽기(GAN-72)", () => {
  it("iOS 가 넘기는 객체에서 version 을 읽는다", () => {
    expect(embeddedVersionOf({ name: "Ganger", version: "0.9.0" })).toBe("0.9.0");
  });

  it("Android 가 넘기는 JSON 글자에서 version 을 읽는다", () => {
    expect(embeddedVersionOf(JSON.stringify({ version: "0.9.0" }))).toBe("0.9.0");
  });

  it.each([undefined, null, {}, { version: 9 }, "{not json"])(
    "%j 이면 버전이 없다고 본다",
    (manifest) => {
      expect(embeddedVersionOf(manifest)).toBeNull();
    },
  );
});
