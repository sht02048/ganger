// @vitest-environment jsdom
import { describe, expect, it } from "vitest";

import messages from "../../messages/ko.json";
import { kindLabel, kindPill } from "./notifications-panel";

const { unknown, ...known } = messages.notifications.kind;

describe("알림 종류", () => {
  it.each(Object.entries(known))("%s 알림을 아는 이름으로 보인다", (kind, label) => {
    expect(kindLabel(kind)).toBe(label);
    expect(kindPill(kind)).not.toBe("unknown");
  });

  it("모르는 종류는 모른다고 보인다", () => {
    expect(kindLabel("future-kind")).toBe(unknown);
    expect(kindPill("future-kind")).toBe("unknown");
  });
});
