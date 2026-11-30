import {
  AdapterRegistry,
  toCodeHostKind,
  toTrackerConnectionId,
  toTrackerKind,
} from "@ganger/core";
import { FakeCodeHost, FakeTracker } from "@ganger/core/testing";
import type { TrackerConnectionCheck } from "@ganger/core";
import {
  SecretBox,
  getTrackerConnection,
  listCodeHostConnections,
  listTrackerConnections,
  migrate,
  openDatabase,
} from "@ganger/db";
import { describe, expect, it } from "vitest";
import {
  checkTrackerConnection,
  checkTrackerKey,
  saveGitHubToken,
  saveTrackerConnectionSetting,
} from "./actions.js";
import { pastedGitHubTokenHint, trackerConnectionView } from "./load.js";
import type { SettingsContext } from "./load.js";

const KEY = "lin_api_exampleKey7f2c";
const SAVED_AT = new Date("2026-11-20T09:00:00.000Z");
const CHECKED_AT = new Date("2026-11-30T09:00:00.000Z");

function contextWith(answer: { current: TrackerConnectionCheck }): SettingsContext {
  const db = openDatabase(":memory:");
  migrate(db);
  const kind = toTrackerKind("linear");
  const registry = new AdapterRegistry()
    .registerTracker({
      kind,
      create: () => {
        const tracker = new FakeTracker(kind);
        tracker.connection = answer.current;
        return tracker;
      },
    })
    .registerCodeHost({
      kind: toCodeHostKind("github"),
      create: () => new FakeCodeHost(toCodeHostKind("github"), ""),
    });
  return { db, secretBox: new SecretBox(new Uint8Array(32).fill(7)), registry };
}

const connected: TrackerConnectionCheck = {
  ok: true,
  organizationName: "Acme",
  userName: "Kim",
};

describe("연결 키 끝 4자리와 마지막 확인", () => {
  it("새 키를 저장하면 끝 4자리·넣은 날짜와 확인 결과를 보이고, 이름만 바꾸면 날짜를 그대로 둔다", async () => {
    const answer: { current: TrackerConnectionCheck } = { current: connected };
    const context = contextWith(answer);

    const saved = await saveTrackerConnectionSetting(
      context,
      { apiKey: KEY, webhookSecret: "" },
      SAVED_AT,
    );
    const [stored] = listTrackerConnections(context.db, context.secretBox);
    expect(saved).toEqual({ ok: true, id: stored?.id });
    if (stored === undefined) throw new Error("연결이 없다");
    await saveTrackerConnectionSetting(
      context,
      { id: stored.id, name: "회사", apiKey: "", webhookSecret: "" },
      CHECKED_AT,
    );

    const view = trackerConnectionView(
      context.db,
      getTrackerConnection(context.db, context.secretBox, stored.id) ?? stored,
      CHECKED_AT,
    );
    expect(view.name).toBe("회사");
    expect(view.apiKey).toEqual({ last4: "7f2c", savedAt: SAVED_AT.toISOString() });
    expect(view.lastCheck).toEqual({
      result: "ok",
      at: SAVED_AT.toISOString(),
      agoMs: CHECKED_AT.getTime() - SAVED_AT.getTime(),
    });
  });

  it("다시 확인하면 실패한 결과와 시각을 config 에 남기고 secrets 와 다른 config 값은 그대로 둔다", async () => {
    const answer: { current: TrackerConnectionCheck } = { current: connected };
    const context = contextWith(answer);
    await saveTrackerConnectionSetting(context, { apiKey: KEY, webhookSecret: "" }, SAVED_AT);
    const [stored] = listTrackerConnections(context.db, context.secretBox);
    if (stored === undefined) throw new Error("연결이 없다");

    answer.current = { ok: false, error: { kind: "unauthorized" } };
    await expect(checkTrackerConnection(context, { id: stored.id }, CHECKED_AT)).resolves.toEqual({
      ok: false,
      reason: "unauthorized",
    });

    const after = getTrackerConnection(context.db, context.secretBox, stored.id);
    expect(after?.secrets).toEqual(stored.secrets);
    expect(after?.config).toEqual({
      lastCheck: { result: "unauthorized", at: CHECKED_AT.toISOString() },
    });
    if (after === null) throw new Error("연결이 없다");
    expect(trackerConnectionView(context.db, after, CHECKED_AT).lastCheck).toEqual({
      result: "unauthorized",
      at: CHECKED_AT.toISOString(),
      agoMs: 0,
    });
  });

  it("다시 확인하는 동안 키를 바꿔 저장하면 옛 키의 확인 결과로 새 config 를 덮지 않는다", async () => {
    const answer: { current: TrackerConnectionCheck } = { current: connected };
    const context = contextWith(answer);
    await saveTrackerConnectionSetting(context, { apiKey: KEY, webhookSecret: "" }, SAVED_AT);
    const [stored] = listTrackerConnections(context.db, context.secretBox);
    if (stored === undefined) throw new Error("연결이 없다");
    let release: (value: TrackerConnectionCheck) => void = () => {};
    const slow = new Promise<TrackerConnectionCheck>((resolve) => {
      release = resolve;
    });
    const slowContext: SettingsContext = {
      ...context,
      registry: new AdapterRegistry().registerTracker({
        kind: toTrackerKind("linear"),
        create: () => {
          const tracker = new FakeTracker(toTrackerKind("linear"));
          tracker.checkConnection = () => slow;
          return tracker;
        },
      }),
    };
    const checking = checkTrackerConnection(slowContext, { id: stored.id }, CHECKED_AT);
    await saveTrackerConnectionSetting(
      context,
      { id: stored.id, apiKey: "lin_api_newKey0000", webhookSecret: "" },
      CHECKED_AT,
    );
    release({ ok: false, error: { kind: "unauthorized" } });
    await checking;
    const after = getTrackerConnection(context.db, context.secretBox, stored.id);
    expect(after?.config).toEqual({ lastCheck: { result: "ok", at: CHECKED_AT.toISOString() } });
  });

  it("예전 연결처럼 날짜와 확인 결과가 없거나 config 가 깨져 있으면 끝 4자리만 보인다", () => {
    const context = contextWith({ current: connected });
    const view = trackerConnectionView(
      context.db,
      {
        id: toTrackerConnectionId("conn-old"),
        kind: toTrackerKind("linear"),
        name: "Acme",
        config: { lastCheck: { result: "모름", at: "어제" }, webhookSettingsUrl: 3 },
        secrets: { apiKey: KEY, webhookSecret: null },
      },
      CHECKED_AT,
    );
    expect(view.apiKey).toEqual({ last4: "7f2c", savedAt: null });
    expect(view.lastCheck).toBeNull();
    expect(view.webhookSettingsUrl).toBeNull();
  });

  it("저장하지 않고 키만 확인하면 워크스페이스와 계정 이름을 돌려주고 연결을 만들지 않는다", async () => {
    const answer: { current: TrackerConnectionCheck } = { current: connected };
    const context = contextWith(answer);
    await expect(checkTrackerKey(context, { apiKey: KEY })).resolves.toEqual({
      ok: true,
      check: { organizationName: "Acme", userName: "Kim" },
    });
    answer.current = { ok: false, error: { kind: "unauthorized" } };
    await expect(checkTrackerKey(context, { apiKey: KEY })).resolves.toEqual({
      ok: false,
      reason: "unauthorized",
    });
    expect(listTrackerConnections(context.db, context.secretBox)).toEqual([]);
  });

  it("붙여 넣은 GitHub 토큰은 끝 4자리와 넣은 날짜를 보인다", async () => {
    const context = contextWith({ current: connected });
    await expect(
      saveGitHubToken(context, { token: "github_pat_example9a1d" }, SAVED_AT),
    ).resolves.toEqual({ ok: true });
    expect(pastedGitHubTokenHint(listCodeHostConnections(context.db, context.secretBox))).toEqual({
      last4: "9a1d",
      savedAt: SAVED_AT.toISOString(),
    });
    expect(pastedGitHubTokenHint([{ secrets: { token: "gh_old" } }])).toEqual({
      last4: "_old",
      savedAt: null,
    });
    expect(pastedGitHubTokenHint([{ secrets: { token: "abcd" } }])).toEqual({
      last4: "",
      savedAt: null,
    });
  });
});
