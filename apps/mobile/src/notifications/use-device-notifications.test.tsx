// @vitest-environment jsdom
import type { AppDashboard, V1DeviceNotifications, V1SaveDeviceNotifications } from "@ganger/api";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { V1PushClient } from "../connection/client";
import { busySnapshot } from "../demo/data";
import { fakePushDevice } from "../testing/fake-push-device";
import { useAppBadge } from "./app-badge";
import { EMPTY_PUSH_MEMORY } from "./push-port";
import type { PresentedPush, PushDevicePort, PushMemoryValue, PushPermission } from "./push-port";
import { PUSH_CHECK_INTERVAL_MS, useDeviceNotifications } from "./use-device-notifications";
import type { DeviceNotificationsState } from "./use-device-notifications";

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);

const GROUPS = {
  question: true,
  permission: true,
  humanCheckRequest: true,
  failedDisconnected: true,
  runnerIssue: true,
};
const OFF: V1DeviceNotifications = { enabled: false, groups: GROUPS, hasPushAddress: false };
const NEW_ADDRESS = "ExponentPushToken[renewed]";
const THIS_DEVICE = "device-1";
const TODO_THREE: AppDashboard = (() => {
  const dashboard = busySnapshot(new Date("2026-11-23T03:00:00.000Z")).dashboardFor("all");
  dashboard.summary.todo = { check: 1, answer: 1, stopped: 1 };
  return dashboard;
})();
const PRESENTED: PresentedPush[] = [
  { identifier: "resolved", data: { device: THIS_DEVICE, eventId: 123 } },
  { identifier: "open", data: { device: THIS_DEVICE, eventId: 7 } },
  { identifier: "other-device", data: { device: "device-2", eventId: 123 } },
];

function setup(options: {
  server?: V1DeviceNotifications;
  memory?: PushMemoryValue;
  permission?: PushPermission;
  address?: string | null;
  presented?: PresentedPush[];
}) {
  let server = options.server ?? OFF;
  let stored = options.memory ?? EMPTY_PUSH_MEMORY;
  const saves: V1SaveDeviceNotifications[] = [];
  const counts = { settingsReads: 0, addressReads: 0 };
  let readsFail = false;
  const client: V1PushClient = {
    deviceNotifications: () => {
      counts.settingsReads += 1;
      return Promise.resolve(
        readsFail
          ? { ok: false, failure: { kind: "unreachable" } }
          : { ok: true, data: server, serverVersion: "0.4.0" },
      );
    },
    saveDeviceNotifications: (request) => {
      saves.push(request);
      server = {
        enabled: request.enabled,
        groups: request.groups,
        hasPushAddress: server.hasPushAddress || request.expoPushToken !== undefined,
      };
      return Promise.resolve({ ok: true, data: server, serverVersion: "0.4.0" });
    },
    notificationEvent: () => Promise.resolve({ ok: false, failure: { kind: "unreachable" } }),
    openNotificationEvents: () =>
      Promise.resolve({ ok: true, data: { open: [7] }, serverVersion: "0.4.0" }),
  };
  const { device: fakeDevice, state: deviceState } = fakePushDevice({
    presented: options.presented ?? [],
    badge: 1,
  });
  const device: PushDevicePort = {
    ...fakeDevice,
    supported: true,
    permission: () => Promise.resolve(options.permission ?? "granted"),
    requestPermission: () => Promise.resolve(options.permission ?? "granted"),
    pushAddress: () => {
      counts.addressReads += 1;
      return Promise.resolve(options.address === undefined ? NEW_ADDRESS : options.address);
    },
    subscribeResponses: () => () => undefined,
  };
  const memory = {
    load: () => Promise.resolve(stored),
    save: (value: PushMemoryValue) => {
      stored = value;
      return Promise.resolve();
    },
    clear: () => Promise.resolve(),
  };
  const current: { state: DeviceNotificationsState | null } = { state: null };
  function Probe({ foreground = true }: { foreground?: boolean }) {
    current.state = useDeviceNotifications({ client, device, memory, foreground });
    useAppBadge({
      device,
      client,
      deviceId: THIS_DEVICE,
      pushEnabled: current.state.preferences?.enabled ?? null,
      allWorkspaces: TODO_THREE,
      foreground,
    });
    return null;
  }
  const failReads = (fail: boolean) => {
    readsFail = fail;
  };
  return {
    Probe,
    current,
    saves,
    device,
    deviceState,
    counts,
    failReads,
    stored: () => stored,
  };
}

const cleanups: Array<() => void> = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
  vi.useRealTimers();
});

async function mount(Probe: (props: { foreground?: boolean }) => null) {
  const host = document.createElement("div");
  const root = createRoot(host);
  await act(async () => {
    root.render(<Probe />);
    await Promise.resolve();
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  cleanups.push(() => act(() => root.unmount()));
}

async function mountSwitchable(Probe: (props: { foreground?: boolean }) => null) {
  const root = createRoot(document.createElement("div"));
  cleanups.push(() => act(() => root.unmount()));
  return async (foreground: boolean) => {
    await act(async () => {
      root.render(<Probe foreground={foreground} />);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  };
}

async function press(work: () => void) {
  await act(async () => {
    work();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

describe("앱의 알림 설정(M11, M40, 결정 1)", () => {
  it("처음 연결하면 알림을 받을지 묻고, 허용하면 주소를 넘긴다", async () => {
    const view = setup({});
    await mount(view.Probe);
    expect(view.current.state?.asking).toBe(true);

    await press(() => view.current.state?.accept());

    expect(view.saves).toMatchObject([{ enabled: true, expoPushToken: NEW_ADDRESS }]);
    expect(view.saves[0]?.requestId.length).toBeGreaterThanOrEqual(16);
    expect(view.current.state?.preferences?.enabled).toBe(true);
    expect(view.stored()).toEqual({ asked: true, registered: true, address: NEW_ADDRESS });
  });

  it("시스템 창에서 거절하면 다시 묻지 않고 권한 안내를 보인다", async () => {
    const view = setup({ permission: "denied" });
    await mount(view.Probe);
    expect(view.current.state?.asking).toBe(true);

    await press(() => view.current.state?.accept());

    expect(view.current.state?.asking).toBe(false);
    expect(view.current.state?.notice).toBe("permission-denied");
    expect(view.stored().asked).toBe(true);
    expect(view.saves).toEqual([]);
  });

  it("서버가 무효 주소로 지웠으면 다시 켜라는 안내를 보이고, 켜면 새 주소를 넘긴다", async () => {
    const view = setup({
      memory: { asked: true, registered: true, address: "ExponentPushToken[old]" },
    });
    await mount(view.Probe);
    expect(view.current.state?.notice).toBe("address-lost");
    expect(view.current.state?.asking).toBe(false);

    const preferences = view.current.state?.preferences;
    if (!preferences) throw new Error("설정을 읽지 못했다");
    await press(() => view.current.state?.change({ ...preferences, enabled: true }));

    expect(view.saves).toMatchObject([{ enabled: true, expoPushToken: NEW_ADDRESS }]);
    expect(view.current.state?.notice).toBeNull();
  });

  it("직접 끈 기기에는 무효 주소 안내를 보이지 않는다", async () => {
    const view = setup({
      server: { ...OFF, hasPushAddress: true },
      memory: { asked: true, registered: true, address: NEW_ADDRESS },
    });
    await mount(view.Probe);
    expect(view.current.state?.notice).toBeNull();
  });

  it("시스템 권한을 거절하면 서버에 보내지 않고 안내한다", async () => {
    const view = setup({ permission: "denied" });
    await mount(view.Probe);
    await press(() => view.current.state?.accept());
    expect(view.saves).toEqual([]);
    expect(view.current.state?.notice).toBe("permission-denied");
  });

  it("주소를 받지 못하면 켜지 않고 안내한다", async () => {
    const view = setup({ address: null });
    await mount(view.Probe);
    await press(() => view.current.state?.accept());
    expect(view.saves).toEqual([]);
    expect(view.current.state?.notice).toBe("address-failed");
  });

  it("종류를 끄면 주소 없이 설정만 저장한다", async () => {
    const view = setup({
      server: { enabled: true, groups: GROUPS, hasPushAddress: true },
      memory: { asked: true, registered: true, address: NEW_ADDRESS },
    });
    await mount(view.Probe);
    const preferences = view.current.state?.preferences;
    if (!preferences) throw new Error("설정을 읽지 못했다");
    await press(() =>
      view.current.state?.change({
        ...preferences,
        kinds: { ...preferences.kinds, question: false },
      }),
    );
    expect(view.saves).toHaveLength(1);
    expect(view.saves[0]?.groups.question).toBe(false);
    expect(view.saves[0]).not.toHaveProperty("expoPushToken");
  });

  it("주소를 읽는 사이 알림을 끄면 지난 켜짐으로 되돌리지 않는다", async () => {
    let giveAddress: (address: string) => void = () => undefined;
    const view = setup({
      server: { enabled: true, groups: GROUPS, hasPushAddress: true },
      memory: { asked: true, registered: true, address: "ExponentPushToken[old]" },
    });
    view.device.pushAddress = () =>
      new Promise((resolve) => {
        giveAddress = resolve;
      });
    await mount(view.Probe);
    const preferences = view.current.state?.preferences;
    if (!preferences) throw new Error("설정을 읽지 못했다");
    await press(() => view.current.state?.change({ ...preferences, enabled: false }));
    await press(() => giveAddress(NEW_ADDRESS));
    expect(view.saves.map((save) => save.enabled)).toEqual([false]);
  });

  it("앱을 열 때 주소가 바뀌었으면 새 주소를 넘긴다", async () => {
    const view = setup({
      server: { enabled: true, groups: GROUPS, hasPushAddress: true },
      memory: { asked: true, registered: true, address: "ExponentPushToken[old]" },
    });
    await mount(view.Probe);
    expect(view.saves).toMatchObject([{ enabled: true, expoPushToken: NEW_ADDRESS }]);
    expect(view.stored().address).toBe(NEW_ADDRESS);
  });
});

describe("전면 복귀 때 알림 설정·푸시 주소 확인 간격(티켓 0224)", () => {
  it("하루 안에 다시 앞으로 오면 설정과 푸시 주소를 다시 읽지 않고, 하루가 지나면 한 번 읽는다", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: Date.parse("2026-11-25T00:00:00.000Z") });
    const view = setup({
      server: { enabled: true, groups: GROUPS, hasPushAddress: true },
      memory: { asked: true, registered: true, address: NEW_ADDRESS },
    });
    const render = await mountSwitchable(view.Probe);

    await render(true);
    expect(view.counts).toEqual({ settingsReads: 1, addressReads: 1 });

    for (let round = 0; round < 3; round += 1) {
      await render(false);
      vi.setSystemTime(Date.now() + 60 * 60 * 1000);
      await render(true);
    }
    expect(view.counts).toEqual({ settingsReads: 1, addressReads: 1 });

    await render(false);
    vi.setSystemTime(Date.now() + PUSH_CHECK_INTERVAL_MS);
    await render(true);
    expect(view.counts).toEqual({ settingsReads: 2, addressReads: 2 });
  });

  it("설정을 읽지 못했으면 다음 전면 복귀 때 다시 읽는다", async () => {
    const view = setup({});
    view.failReads(true);
    const render = await mountSwitchable(view.Probe);
    await render(true);
    expect(view.current.state?.notice).toBe("load-failed");

    view.failReads(false);
    await render(false);
    await render(true);
    expect(view.counts.settingsReads).toBe(2);
    expect(view.current.state?.notice).toBeNull();
  });

  it("푸시 주소를 받지 못했거나 서버에 넘기지 못했으면 다음 전면 복귀 때 다시 시도한다", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: Date.parse("2026-11-25T00:00:00.000Z") });
    const view = setup({
      server: { enabled: true, groups: GROUPS, hasPushAddress: true },
      memory: { asked: true, registered: true, address: "ExponentPushToken[old]" },
    });
    let address: string | null = null;
    view.device.pushAddress = () => {
      view.counts.addressReads += 1;
      return Promise.resolve(address);
    };
    const render = await mountSwitchable(view.Probe);
    await render(true);
    expect(view.counts.addressReads).toBe(1);

    address = NEW_ADDRESS;
    await render(false);
    await render(true);
    expect(view.counts.addressReads).toBe(2);
    expect(view.saves).toMatchObject([{ expoPushToken: NEW_ADDRESS }]);
    expect(view.stored().address).toBe(NEW_ADDRESS);

    await render(false);
    await render(true);
    expect(view.counts.addressReads).toBe(2);
  });

  it("푸시 주소를 받는 사이 뒤로 가 확인을 마치지 못했으면 다음 전면 복귀 때 다시 한다", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: Date.parse("2026-11-25T00:00:00.000Z") });
    const view = setup({
      server: { enabled: true, groups: GROUPS, hasPushAddress: true },
      memory: { asked: true, registered: true, address: "ExponentPushToken[old]" },
    });
    let giveAddress: (address: string) => void = () => undefined;
    view.device.pushAddress = () => {
      view.counts.addressReads += 1;
      return new Promise((resolve) => {
        giveAddress = resolve;
      });
    };
    const render = await mountSwitchable(view.Probe);
    await render(true);
    await render(false);
    await act(async () => {
      giveAddress(NEW_ADDRESS);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(view.saves).toEqual([]);

    view.device.pushAddress = () => {
      view.counts.addressReads += 1;
      return Promise.resolve(NEW_ADDRESS);
    };
    await render(true);
    expect(view.counts.addressReads).toBe(2);
    expect(view.saves).toMatchObject([{ expoPushToken: NEW_ADDRESS }]);
  });
});

describe("알림 설정에 따라 앞으로 올 때 알림 정리(GAN-49)", () => {
  const ON: V1DeviceNotifications = { enabled: true, groups: GROUPS, hasPushAddress: true };

  it("알림을 켠 기기는 해결된 이 기기 알림만 지우고 처리할 일 수로 맞춘다", async () => {
    const { Probe, deviceState } = setup({
      server: ON,
      memory: { asked: true, registered: true, address: NEW_ADDRESS },
      presented: PRESENTED,
    });
    await mount(Probe);
    expect(deviceState.presented.map(({ identifier }) => identifier)).toEqual([
      "open",
      "other-device",
    ]);
    expect(deviceState.calls).toEqual([
      { kind: "dismiss", identifiers: ["resolved"] },
      { kind: "badge", count: 3 },
    ]);
  });

  it("알림을 꺼 둔 기기는 Ganger 알림을 모두 지우고 숫자를 0으로 둔다", async () => {
    const { Probe, deviceState } = setup({
      server: OFF,
      memory: { asked: true, registered: false, address: null },
      presented: PRESENTED,
    });
    await mount(Probe);
    expect(deviceState.presented).toEqual([]);
    expect(deviceState.calls.at(-1)).toEqual({ kind: "badge", count: 0 });
    expect(deviceState.badge).toBe(0);
  });
});
