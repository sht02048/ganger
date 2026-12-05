// @vitest-environment jsdom
import type { AppDashboard } from "@ganger/api";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";

import { busySnapshot, emptySnapshot } from "../demo/data";
import { fakePushDevice } from "../testing/fake-push-device";
import { appBadgeCount, todoCountOf, useAppBadge } from "./app-badge";
import type { OpenNotificationsReader } from "./app-badge";
import type { BadgeSync, PushDevicePort } from "./push-port";

const NOW = new Date("2026-11-23T03:00:00.000Z");
const busy: AppDashboard = busySnapshot(NOW).dashboardFor("all");

describe("앱 아이콘 배지 수", () => {
  it("Dashboard 머리의 처리할 일 수(확인·답·멈춤)를 더한다", () => {
    const { check, answer, stopped } = busy.summary.todo;
    expect(todoCountOf(busy)).toBe(check + answer + stopped);
    expect(todoCountOf(busy)).toBeGreaterThan(0);
  });

  it("세그먼트의 처리할 일 수 합과 같다", () => {
    const { running, done } = busy.columns;
    expect(todoCountOf(busy)).toBe(running.todo.length + done.todo.length);
  });

  it("알림을 끈 기기는 0으로 지운다", () => {
    expect(appBadgeCount({ pushEnabled: false, allWorkspaces: busy })).toBe(0);
    expect(appBadgeCount({ pushEnabled: false, allWorkspaces: null })).toBe(0);
  });

  it("알림 설정이나 전체 Dashboard를 아직 모르면 배지를 건드리지 않는다", () => {
    expect(appBadgeCount({ pushEnabled: null, allWorkspaces: busy })).toBeNull();
    expect(appBadgeCount({ pushEnabled: true, allWorkspaces: null })).toBeNull();
  });

  it("서버가 알림 모아보기를 주면 그 todoCount를 쓴다(GAN-52)", () => {
    const overview = { ...busySnapshot(NOW).notifications, todoCount: 9 };
    expect(appBadgeCount({ pushEnabled: true, allWorkspaces: busy, notifications: overview })).toBe(
      9,
    );
    expect(appBadgeCount({ pushEnabled: true, allWorkspaces: null, notifications: overview })).toBe(
      9,
    );
  });

  it("예전 서버(알림 모아보기 없음)면 전체 Dashboard의 처리할 일 수로 맞춘다", () => {
    expect(
      appBadgeCount({
        pushEnabled: true,
        allWorkspaces: busy,
        notifications: { supported: false },
      }),
    ).toBe(todoCountOf(busy));
  });

  it("처리할 일이 없으면 0이다", () => {
    const empty = emptySnapshot().dashboardFor("all");
    expect(appBadgeCount({ pushEnabled: true, allWorkspaces: empty })).toBe(0);
  });
});

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);

const THIS_DEVICE = "device-1";

function withTodo(count: number): AppDashboard {
  const dashboard = structuredClone(busy);
  dashboard.summary.todo = { check: count, answer: 0, stopped: 0 };
  return dashboard;
}

function feed(open: number[]) {
  const reads = { count: 0 };
  const client: OpenNotificationsReader = {
    openNotificationEvents: () => {
      reads.count += 1;
      return Promise.resolve({ ok: true, data: { open }, serverVersion: "0.9.0" });
    },
  };
  return { client, reads };
}

const PRESENTED = [
  { identifier: "resolved", data: { device: THIS_DEVICE, eventId: 123 } },
  { identifier: "open", data: { device: THIS_DEVICE, eventId: 7 } },
  { identifier: "resolved-bundle", data: { device: THIS_DEVICE, bundleId: "bundle-40" } },
  { identifier: "open-bundle", data: { device: THIS_DEVICE, bundleId: "bundle-5" } },
  { identifier: "other-device", data: { device: "device-2", eventId: 123 } },
  { identifier: "not-ganger", data: { from: "elsewhere" } },
];

interface ProbeProps {
  dashboard?: AppDashboard;
  pushEnabled?: boolean | null;
  foreground?: boolean;
}

const cleanups: Array<() => void> = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
});

async function settle() {
  for (let round = 0; round < 5; round += 1) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

function mountBadge(device: PushDevicePort, client: OpenNotificationsReader) {
  const current: { sync: BadgeSync | null } = { sync: null };
  function Probe({ dashboard = busy, pushEnabled = true, foreground = true }: ProbeProps) {
    current.sync = useAppBadge({
      device,
      client,
      deviceId: THIS_DEVICE,
      pushEnabled,
      allWorkspaces: dashboard,
      foreground,
    });
    return null;
  }
  const root = createRoot(document.createElement("div"));
  cleanups.push(() => act(() => root.unmount()));
  const render = async (props: ProbeProps = {}) => {
    await act(async () => {
      root.render(<Probe {...props} />);
      await settle();
    });
  };
  return { render, current };
}

describe("앱이 앞으로 올 때 알림 정리와 아이콘 숫자(GAN-49)", () => {
  it("해결된 알림은 지우고 열린 알림과 다른 기기 대상 알림은 남긴다", async () => {
    const { device, state } = fakePushDevice({ presented: PRESENTED });
    const { render } = mountBadge(device, feed([7]).client);
    await render();
    expect(state.presented.map(({ identifier }) => identifier)).toEqual([
      "open",
      "open-bundle",
      "other-device",
      "not-ganger",
    ]);
  });

  it("묶음의 첫 이벤트만 해결되고 뒤 이벤트가 열려 있으면 묶음 알림을 남긴다", async () => {
    const { device, state } = fakePushDevice({
      presented: [
        { identifier: "partly-open", data: { device: THIS_DEVICE, bundleId: "bundle-5" } },
        { identifier: "all-resolved", data: { device: THIS_DEVICE, bundleId: "bundle-9" } },
      ],
    });
    const { render } = mountBadge(device, feed([6]).client);
    await render();
    expect(state.presented.map(({ identifier }) => identifier)).toEqual(["partly-open"]);
  });

  it("결과가 같으면 기기에 다시 쓰지 않는다", async () => {
    const writes: BadgeSync[] = [];
    const { device } = fakePushDevice({
      overrides: {
        rememberBadgeSync: (sync) => {
          writes.push(sync);
          return Promise.resolve();
        },
      },
    });
    const { render } = mountBadge(device, feed([]).client);
    await render({ dashboard: withTodo(2) });
    await render({ dashboard: withTodo(2) });
    expect(writes).toHaveLength(1);
    await render({ dashboard: withTodo(3) });
    expect(writes).toHaveLength(2);
  });

  it("알림을 지운 뒤에 숫자를 맞춘다", async () => {
    const { device, state } = fakePushDevice({ presented: PRESENTED });
    const { render } = mountBadge(device, feed([7]).client);
    await render({ dashboard: withTodo(3) });
    expect(state.calls).toEqual([
      { kind: "dismiss", identifiers: ["resolved", "resolved-bundle"] },
      { kind: "badge", count: 3 },
    ]);
  });

  it("서버 처리할 일이 0이면 숫자 0, 3이면 3으로 맞춘다", async () => {
    const { device, state } = fakePushDevice({ badge: 1 });
    const { render } = mountBadge(device, feed([]).client);
    await render({ dashboard: withTodo(0) });
    expect(state.badge).toBe(0);
    await render({ dashboard: withTodo(3) });
    expect(state.badge).toBe(3);
  });

  it("알림을 꺼 두었으면 Ganger 알림을 모두 지우고 숫자를 0으로 둔다", async () => {
    const { device, state } = fakePushDevice({ presented: PRESENTED, badge: 2 });
    const { client, reads } = feed([7]);
    const { render } = mountBadge(device, client);
    await render({ pushEnabled: false });
    expect(state.presented.map(({ identifier }) => identifier)).toEqual(["not-ganger"]);
    expect(state.calls.at(-1)).toEqual({ kind: "badge", count: 0 });
    expect(state.badge).toBe(0);
    expect(reads.count).toBe(0);
  });

  it("콜드 스타트 첫 렌더에서 정리가 한 번 돈다", async () => {
    const { device, state } = fakePushDevice({ presented: PRESENTED });
    const { client, reads } = feed([7]);
    const { render } = mountBadge(device, client);
    await render();
    expect(reads.count).toBe(1);
    expect(state.calls.filter(({ kind }) => kind === "dismiss")).toHaveLength(1);
    expect(state.calls.filter(({ kind }) => kind === "badge")).toHaveLength(1);
  });

  it("처리할 일 데이터가 새로 오거나 앱이 앞으로 오면 다시 맞추고, 뒤에 있는 동안에는 건드리지 않는다", async () => {
    const { device, state } = fakePushDevice();
    const { render } = mountBadge(device, feed([]).client);
    const badges = () => state.calls.filter(({ kind }) => kind === "badge").length;
    await render({ dashboard: busy });
    await render({ dashboard: structuredClone(busy) });
    expect(badges()).toBe(2);
    await render({ dashboard: busy, foreground: false });
    expect(badges()).toBe(2);
    await render({ dashboard: busy });
    expect(badges()).toBe(3);
  });

  it("알림 설정을 아직 모르면 아무것도 건드리지 않는다", async () => {
    const { device, state } = fakePushDevice({ presented: PRESENTED });
    const { render } = mountBadge(device, feed([]).client);
    await render({ pushEnabled: null });
    expect(state.calls).toEqual([]);
  });

  it("열린 알림 목록을 읽지 못하면 알림은 지우지 않고 숫자만 맞춘다", async () => {
    const { device, state } = fakePushDevice({ presented: PRESENTED });
    const client: OpenNotificationsReader = {
      openNotificationEvents: () =>
        Promise.resolve({ ok: false, failure: { kind: "unreachable" } }),
    };
    const { render } = mountBadge(device, client);
    await render({ dashboard: withTodo(2) });
    expect(state.calls).toEqual([{ kind: "badge", count: 2 }]);
  });

  it("맞춘 결과를 기기에 남기고 돌려준다", async () => {
    const { device, state } = fakePushDevice({ badge: 1 });
    const { render, current } = mountBadge(device, feed([]).client);
    await render({ dashboard: withTodo(0) });
    expect(current.sync).toMatchObject({ before: 1, target: 0, ok: true, after: 0, failure: null });
    expect(state.stored).toEqual(current.sync);
  });

  it("숫자 맞추기가 false를 돌려주면 실패와 이유(배지 권한 꺼짐)를 남긴다", async () => {
    const { device, state } = fakePushDevice({ badge: 1, applies: false, badgeAllowed: false });
    const { render, current } = mountBadge(device, feed([]).client);
    await render({ dashboard: withTodo(0) });
    expect(current.sync).toMatchObject({
      before: 1,
      target: 0,
      ok: false,
      after: 1,
      failure: "badge-off",
    });
    expect(state.stored).toEqual(current.sync);
  });

  it("바꾼 뒤 다시 읽은 숫자가 다르면 실패로 남긴다", async () => {
    const { device } = fakePushDevice({
      badge: 1,
      overrides: { badgeCount: () => Promise.resolve(1) },
    });
    const { render, current } = mountBadge(device, feed([]).client);
    await render({ dashboard: withTodo(0) });
    expect(current.sync).toMatchObject({ ok: false, after: 1, failure: "not-applied" });
  });

  it("앱을 다시 켜면 기기에 남긴 마지막 결과를 먼저 보인다", async () => {
    const stored: BadgeSync = {
      before: 2,
      target: 4,
      ok: true,
      after: 4,
      at: "2026-11-23T02:00:00.000Z",
      failure: null,
    };
    const { device } = fakePushDevice({ stored });
    const { render, current } = mountBadge(device, feed([]).client);
    await render({ pushEnabled: null });
    expect(current.sync).toEqual(stored);
  });
});
