import { describe, expect, it } from "vitest";
import { appNotificationRecordSchema } from "./app-schemas.js";
import { notificationEventResponseSchema, notificationRecordSchema } from "./notifications.js";

const meta = { serverVersion: "0.8.0", contractVersion: 5 };

const before = {
  id: 7,
  seq: 12,
  kind: "question",
  target: { kind: "run", runId: "run-1", workspaceId: "ws-1", ticketKey: "DEE-94" },
  subject: "DEE-94",
  detail: null,
  createdAt: "2026-11-30T06:00:00.000Z",
  resolvedAt: null,
} as const;

const withContent = {
  ...before,
  ticketTitle: "결제 재시도 고치기",
  body: "어느 브랜치에 올릴까요?\n1) main 2) develop",
};

describe("알림 사건 응답의 티켓 제목과 본문", () => {
  it("서버가 싣는 티켓 제목과 본문을 읽는다", () => {
    expect(notificationEventResponseSchema.parse({ meta, data: withContent }).data).toMatchObject({
      ticketTitle: "결제 재시도 고치기",
      body: "어느 브랜치에 올릴까요?\n1) main 2) develop",
    });
    expect(
      notificationRecordSchema.parse({ ...before, ticketTitle: null, body: null }),
    ).toMatchObject({ ticketTitle: null, body: null });
  });

  it("두 칸이 없는 옛 서버 응답도 읽는다", () => {
    const record = appNotificationRecordSchema.parse(before);
    expect(record.ticketTitle).toBeUndefined();
    expect(record.body).toBeUndefined();
  });

  it("두 칸을 모르는 옛 앱의 스키마도 새 응답을 읽고 그 칸을 버린다", () => {
    const oldAppSchema = appNotificationRecordSchema.omit({ ticketTitle: true, body: true });
    expect(oldAppSchema.parse(withContent)).toEqual(before);
  });
});
