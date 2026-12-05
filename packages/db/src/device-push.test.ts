import { toRunnerId, toRunnerKind } from "@ganger/core";
import { describe, expect, it } from "vitest";
import { openDatabase } from "./database.js";
import {
  forgetInvalidPushAddress,
  forgetPushReceipts,
  forgetPushReceiptsSentBefore,
  getDevicePushSettings,
  listDuePushReceipts,
  listPushDeliveries,
  listPushDevices,
  recordPushBadge,
  recordPushReceipts,
  recordPushSent,
  saveDevicePushSettings,
} from "./device-push.js";
import { addDevice, listDevices, removeDevice } from "./devices.js";
import { migrate } from "./migrate.js";
import { syncNotificationEvents } from "./notification-events.js";
import type { NotificationCause } from "./notification-events.js";
import { saveRunner } from "./settings.js";

const at = new Date("2026-11-23T00:00:00.000Z");
const TOKEN = "ExponentPushToken[device-a]";
const GROUPS = {
  question: true,
  permission: true,
  humanCheckRequest: true,
  failedDisconnected: true,
  runnerIssue: true,
};
const runnerId = toRunnerId("runner-a");
const cause: NotificationCause = {
  kind: "runner-offline",
  cause: "runner-offline:a",
  target: { kind: "runner", runnerId },
  subject: "a",
  detail: null,
};

function database() {
  const db = openDatabase(":memory:");
  migrate(db);
  saveRunner(db, {
    id: runnerId,
    kind: toRunnerKind("fake"),
    name: "a",
    config: {},
    capacity: 1,
  });
  return db;
}

describe("기기 푸시 설정과 보낸 기록", () => {
  it("주소 없이는 알림을 켜지 못하고 응답에는 주소 대신 있는지만 싣는다", () => {
    const db = database();
    const { id } = addDevice(db, { name: "폰", kind: "phone", tokenHash: "h" }, at);
    expect(saveDevicePushSettings(db, id, { enabled: true, groups: GROUPS })).toBe(
      "no-push-address",
    );
    expect(
      saveDevicePushSettings(db, id, { enabled: true, groups: GROUPS, expoPushToken: TOKEN }),
    ).toBe("saved");
    const settings = getDevicePushSettings(db, id);
    expect(settings).toMatchObject({ enabled: true, hasPushAddress: true });
    expect(JSON.stringify(settings)).not.toContain(TOKEN);
  });

  it("같은 주소를 다른 기기가 넘기면 앞 기기에서 주소를 뗀다", () => {
    const db = database();
    const first = addDevice(db, { name: "앞", kind: "phone", tokenHash: "h1" }, at);
    const second = addDevice(db, { name: "뒤", kind: "phone", tokenHash: "h2" }, at);
    saveDevicePushSettings(db, first.id, { enabled: true, groups: GROUPS, expoPushToken: TOKEN });
    saveDevicePushSettings(db, second.id, { enabled: true, groups: GROUPS, expoPushToken: TOKEN });
    expect(listPushDevices(db).map((device) => device.id)).toEqual([second.id]);
  });

  it("무효 주소를 지우면 알림을 끄고 기기 연결은 남긴다", () => {
    const db = database();
    const { id } = addDevice(db, { name: "폰", kind: "phone", tokenHash: "h" }, at);
    saveDevicePushSettings(db, id, { enabled: true, groups: GROUPS, expoPushToken: TOKEN });
    expect(forgetInvalidPushAddress(db, id, "ExponentPushToken[other]")).toBe(false);
    expect(forgetInvalidPushAddress(db, id, TOKEN)).toBe(true);
    expect(getDevicePushSettings(db, id)).toMatchObject({ enabled: false, hasPushAddress: false });
    expect(listDevices(db).map((device) => device.id)).toEqual([id]);
  });

  it("켜는 순간 열려 있던 사건은 보내지 않음으로 적는다", () => {
    const db = database();
    syncNotificationEvents(db, [cause], at);
    const { id } = addDevice(db, { name: "폰", kind: "phone", tokenHash: "h" }, at);
    saveDevicePushSettings(db, id, { enabled: true, groups: GROUPS, expoPushToken: TOKEN });
    expect(listPushDeliveries(db)).toMatchObject([{ deviceId: id, firstSentAt: null }]);
  });

  it("기기를 지우면 보낸 기록도 함께 지운다", () => {
    const db = database();
    const { id } = addDevice(db, { name: "폰", kind: "phone", tokenHash: "h" }, at);
    saveDevicePushSettings(db, id, { enabled: true, groups: GROUPS, expoPushToken: TOKEN });
    syncNotificationEvents(db, [cause], at);
    recordPushSent(db, id, [1], null, at);
    expect(listPushDeliveries(db)).toHaveLength(1);
    removeDevice(db, id, at);
    expect(listPushDeliveries(db)).toEqual([]);
  });
});

describe("기기의 마지막 배지와 발송 결과 대기", () => {
  const pushDevice = (db: ReturnType<typeof database>, token = TOKEN) => {
    const { id } = addDevice(db, { name: "폰", kind: "phone", tokenHash: `h-${token}` }, at);
    saveDevicePushSettings(db, id, { enabled: true, groups: GROUPS, expoPushToken: token });
    return id;
  };

  it("새 주소를 받으면 마지막 배지를 0 으로 두고, 보낸 숫자는 같은 주소일 때만 적는다", () => {
    const db = database();
    const id = pushDevice(db);
    expect(listPushDevices(db)).toMatchObject([{ id, badge: 0 }]);

    recordPushBadge(db, id, TOKEN, 4);
    recordPushBadge(db, id, "ExponentPushToken[old]", 9);
    expect(listPushDevices(db)).toMatchObject([{ id, badge: 4 }]);

    saveDevicePushSettings(db, id, { enabled: false, groups: GROUPS });
    expect(listPushDevices(db)).toMatchObject([{ id, badge: 4 }]);
    saveDevicePushSettings(db, id, {
      enabled: true,
      groups: GROUPS,
      expoPushToken: "ExponentPushToken[renewed]",
    });
    expect(listPushDevices(db)).toMatchObject([{ id, badge: 0 }]);
  });

  it("발송 결과 대기는 한도까지만 쌓고, 기한이 된 것을 오래된 순으로 꺼낸다", () => {
    const db = database();
    const id = pushDevice(db);
    const receipt = (n: number) => ({
      ticketId: `ticket-${n}`,
      deviceId: id,
      token: TOKEN,
      sentAt: new Date(at.getTime() + n),
    });
    recordPushReceipts(db, [receipt(3), receipt(1)], 3);
    recordPushReceipts(db, [receipt(2), receipt(4)], 3);

    expect(listDuePushReceipts(db, new Date(at.getTime() + 10), 10)).toEqual([
      receipt(1),
      receipt(2),
      receipt(3),
    ]);
    expect(listDuePushReceipts(db, new Date(at.getTime() + 2), 1)).toEqual([receipt(1)]);

    forgetPushReceipts(db, ["ticket-1"]);
    forgetPushReceiptsSentBefore(db, new Date(at.getTime() + 3));
    expect(listDuePushReceipts(db, new Date(at.getTime() + 10), 10)).toEqual([receipt(3)]);

    removeDevice(db, id, at);
    expect(listDuePushReceipts(db, new Date(at.getTime() + 10), 10)).toEqual([]);
  });
});
