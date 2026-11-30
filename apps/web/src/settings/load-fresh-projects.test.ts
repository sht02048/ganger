import { AdapterError, AdapterRegistry, toTrackerConnectionId, toTrackerKind } from "@ganger/core";
import { toTrackerProjectId } from "@ganger/core";
import type { TrackerProject } from "@ganger/core";
import { FakeTracker } from "@ganger/core/testing";
import { SecretBox, migrate, openDatabase, saveTrackerConnection } from "@ganger/db";
import { describe, expect, it } from "vitest";
import { loadTrackerProjectLists } from "@ganger/app/settings/load";
import { TrackerReads } from "@ganger/app/tracker-reads";

const secretBox = new SecretBox(new Uint8Array(32).fill(7));
const acme = toTrackerConnectionId("conn-acme");
const labs = toTrackerConnectionId("conn-labs");
const NO_WAIT = [0, 0];

class FlakyTracker extends FakeTracker {
  reads = 0;
  failures: Error[] = [];

  override listProjects(): Promise<ReadonlyArray<TrackerProject>> {
    this.reads += 1;
    const failure = this.failures.shift();
    return failure === undefined ? Promise.resolve([...this.projects]) : Promise.reject(failure);
  }
}

function setUp() {
  const db = openDatabase(":memory:");
  migrate(db);
  const trackers = new Map<string, FlakyTracker>();
  let registry = new AdapterRegistry();
  for (const [id, name] of [
    [acme, "Acme"],
    [labs, "Labs"],
  ] as const) {
    const tracker = new FlakyTracker(toTrackerKind(`fake-${id}`));
    tracker.projects.push({
      id: toTrackerProjectId(`tp-${id}`),
      name: `${name} Web`,
      url: "https://tracker.example.com/web",
      teams: [{ id: "team-eng", name: "Engineering", key: "ENG" }],
    });
    trackers.set(id, tracker);
    saveTrackerConnection(db, secretBox, {
      id,
      kind: tracker.kind,
      name,
      config: {},
      secrets: { apiKey: "lin_api_example" },
    });
    registry = registry.registerTracker({ kind: tracker.kind, create: () => tracker });
  }
  const trackerReads = new TrackerReads({ now: () => 0 });
  const tracker = (id: string): FlakyTracker => {
    const found = trackers.get(id);
    if (found === undefined) throw new Error(`no tracker ${id}`);
    return found;
  };
  return { tracker, context: { db, secretBox, registry, trackerReads } };
}

describe("넣기 목록의 트래커 프로젝트 읽기(0239)", () => {
  it("팀을 함께 담아 돌려준다", async () => {
    const { context } = setUp();
    const [list] = await loadTrackerProjectLists(context, { fresh: true, connection: acme });
    expect(list).toEqual({
      connection: acme,
      attempts: 1,
      projects: {
        ok: true,
        items: [
          {
            id: `tp-${acme}`,
            name: "Acme Web",
            teams: [{ id: "team-eng", name: "Engineering", key: "ENG" }],
          },
        ],
      },
    });
  });

  it("고른 연결만 읽는다", async () => {
    const { tracker, context } = setUp();
    const lists = await loadTrackerProjectLists(context, { fresh: true, connection: labs });
    expect(lists.map((list) => list.connection)).toEqual([labs]);
    expect(tracker(acme).reads).toBe(0);
  });

  it("아직 새것인 저장해 둔 목록이 있어도 새로 읽고, 그 결과로 저장해 둔 목록을 바꾼다", async () => {
    const { tracker, context } = setUp();
    await loadTrackerProjectLists(context);
    tracker(acme).projects.push({
      id: toTrackerProjectId("tp-new"),
      name: "New",
      url: "https://tracker.example.com/new",
    });

    const [cached] = await loadTrackerProjectLists(context, { connection: acme });
    expect(cached?.projects.ok && cached.projects.items.map((item) => item.name)).toEqual([
      "Acme Web",
    ]);

    const [fresh] = await loadTrackerProjectLists(context, {
      fresh: true,
      connection: acme,
      retryDelaysMs: NO_WAIT,
    });
    expect(fresh?.projects.ok && fresh.projects.items.map((item) => item.name)).toEqual([
      "Acme Web",
      "New",
    ]);

    const [after] = await loadTrackerProjectLists(context, { connection: acme });
    expect(after?.projects.ok && after.projects.items.map((item) => item.name)).toEqual([
      "Acme Web",
      "New",
    ]);
  });

  it("닿지 못하면 두 번 더 시도하고, 그래도 안 되면 실패와 시도 수를 돌려준다", async () => {
    const { tracker, context } = setUp();
    tracker(acme).failures.push(new Error("down"), new Error("down"), new Error("down"));
    const [list] = await loadTrackerProjectLists(context, {
      fresh: true,
      connection: acme,
      retryDelaysMs: NO_WAIT,
    });
    expect(list).toEqual({
      connection: acme,
      attempts: 3,
      projects: { ok: false, error: "network" },
    });
    expect(tracker(acme).reads).toBe(3);
  });

  it("다시 시도해 읽으면 성공으로 돌려준다", async () => {
    const { tracker, context } = setUp();
    tracker(acme).failures.push(new Error("down"));
    const [list] = await loadTrackerProjectLists(context, {
      fresh: true,
      connection: acme,
      retryDelaysMs: NO_WAIT,
    });
    expect(list?.attempts).toBe(2);
    expect(list?.projects.ok).toBe(true);
  });

  it("키가 맞지 않으면 다시 시도하지 않는다", async () => {
    const { tracker, context } = setUp();
    tracker(acme).failures.push(new AdapterError({ kind: "unauthorized" }));
    const [list] = await loadTrackerProjectLists(context, {
      fresh: true,
      connection: acme,
      retryDelaysMs: NO_WAIT,
    });
    expect(list).toMatchObject({ attempts: 1, projects: { ok: false, error: "unauthorized" } });
    expect(tracker(acme).reads).toBe(1);
  });

  it("넣기 목록 밖의 읽기는 다시 시도하지 않는다", async () => {
    const { tracker, context } = setUp();
    tracker(acme).failures.push(new Error("down"));
    const [list] = await loadTrackerProjectLists(context, { connection: acme });
    expect(list).toMatchObject({ attempts: 1, projects: { ok: false, error: "network" } });
  });
});
