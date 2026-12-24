import {
  toLabelId,
  toTicketKey,
  toTrackerConnectionId,
  toTrackerKind,
  toTrackerProjectId,
  toTrackerStateId,
} from "@ganger/core";
import type {
  Page,
  Paged,
  ProjectTicketsScope,
  TrackerListedTicket,
  TrackerProjectId,
} from "@ganger/core";
import { FakeTracker } from "@ganger/core/testing";
import {
  SecretBox,
  markTrackerChanged,
  migrate,
  openDatabase,
  saveTrackerConnection,
} from "@ganger/db";
import { describe, expect, it } from "vitest";
import { TRACKER_READ_FRESH_MS, TRACKER_READ_MAX_AGE_MS, TrackerReads } from "./tracker-reads.js";
import type { TrackerReadOptions } from "./tracker-reads.js";

const connection = toTrackerConnectionId("conn-acme");
const project = toTrackerProjectId("tp-web");

class CountingTracker extends FakeTracker {
  ticketReads = 0;
  failure: Error | null = null;
  #held: Promise<void> | null = null;
  #release: () => void = () => undefined;

  hold(): void {
    this.#held = new Promise((resolve) => {
      this.#release = resolve;
    });
  }

  release(): void {
    this.#release();
    this.#held = null;
  }

  override async listProjectTickets(
    projectId: TrackerProjectId,
    scope: ProjectTicketsScope,
    page?: Page,
  ): Promise<Paged<TrackerListedTicket>> {
    this.ticketReads += 1;
    if (this.failure !== null) throw this.failure;
    if (this.#held !== null) await this.#held;
    return super.listProjectTickets(projectId, scope, page);
  }
}

function setState(tracker: FakeTracker, state: string): void {
  tracker.addTicket({
    key: toTicketKey("ACME-1"),
    title: "ACME-1",
    body: "",
    url: "https://tracker.example.com/ACME-1",
    labels: [],
    project: { id: project, name: "Web" },
    state: { id: toTrackerStateId(`st-${state}`), name: state, category: "unstarted" },
    updatedAt: new Date(0),
  });
}

function setup() {
  const db = openDatabase(":memory:");
  migrate(db);
  saveTrackerConnection(
    db,
    new SecretBox(new Uint8Array(32).fill(7)),
    { id: connection, kind: toTrackerKind("fake"), name: "Acme", config: {}, secrets: {} },
    new Date(0),
  );
  const tracker = new CountingTracker();
  setState(tracker, "Todo");
  let clock = 0;
  const reads = new TrackerReads({ now: () => clock });
  const cached = reads.wrap(db, connection, tracker);
  const read = async (options: TrackerReadOptions = {}) => {
    const { value, ...facts } = await reads.projectTickets(
      db,
      { connection, projectId: project },
      async () => ({
        tickets: (await tracker.listProjectTickets(project, "open-or-recent")).items,
        more: false,
      }),
      options,
    );
    return { ...facts, state: value.tickets[0]?.state.name ?? null };
  };
  const stateName = async () => (await read()).state;
  return {
    db,
    tracker,
    reads,
    cached,
    read,
    stateName,
    advance: (ms: number) => {
      clock += ms;
    },
  };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("트래커 읽기 담아 두기(0122)", () => {
  it("새것인 동안은 트래커를 다시 부르지 않는다", async () => {
    const { tracker, stateName, advance } = setup();
    expect(await stateName()).toBe("Todo");
    setState(tracker, "Done");
    advance(TRACKER_READ_FRESH_MS - 1);

    expect(await stateName()).toBe("Todo");
    expect(tracker.ticketReads).toBe(1);
  });

  it("새것 시간이 지나면 담아 둔 값을 바로 주고 뒤에서 새로 읽어, 다음 읽기에 새 값을 준다", async () => {
    const { tracker, stateName, advance } = setup();
    await stateName();
    setState(tracker, "Done");
    advance(TRACKER_READ_FRESH_MS);

    expect(await stateName()).toBe("Todo");
    await settle();
    expect(tracker.ticketReads).toBe(2);
    expect(await stateName()).toBe("Done");
  });

  it("최대 나이가 지난 값도 트래커를 기다리지 않고 바로 주고 트래커를 한 번 불러, 다음 읽기에 새 값을 준다(GAN-171 A1)", async () => {
    const { tracker, read, advance } = setup();
    await read();
    setState(tracker, "Done");
    advance(TRACKER_READ_MAX_AGE_MS * 12);
    tracker.hold();

    const past = await read();
    expect(past).toEqual({
      state: "Todo",
      readAt: new Date(0),
      refreshing: true,
      failure: null,
    });
    expect((await read()).refreshing).toBe(true);
    expect(tracker.ticketReads).toBe(2);

    tracker.release();
    await settle();
    expect(await read()).toEqual({
      state: "Done",
      readAt: new Date(TRACKER_READ_MAX_AGE_MS * 12),
      refreshing: false,
      failure: null,
    });
    expect(tracker.ticketReads).toBe(2);
  });

  it("세대가 바뀐 값은 새것이어도 지난 값으로 바로 주고 트래커를 한 번 부른다(GAN-171 A2)", async () => {
    const { db, tracker, read } = setup();
    await read();
    setState(tracker, "Done");
    markTrackerChanged(db, connection);

    expect(await read()).toMatchObject({ state: "Todo", refreshing: true });
    expect(tracker.ticketReads).toBe(2);
    await settle();
    expect(await read()).toMatchObject({ state: "Done", refreshing: false });
  });

  it("새것 시간보다 오래 걸린 읽기도 끝난 때부터 새것이라 다음 읽기가 다시 부르지 않는다(GAN-171)", async () => {
    const { tracker, read, advance } = setup();
    tracker.hold();
    const reading = read();
    advance(TRACKER_READ_FRESH_MS * 2);
    tracker.release();
    await reading;

    expect(await read()).toMatchObject({ readAt: new Date(0), refreshing: false });
    expect(tracker.ticketReads).toBe(1);
  });

  it("새 값이 필요한 읽기는 세대가 바뀐 값을 쓰지 않고 트래커를 기다린다(GAN-171 A3)", async () => {
    const { db, tracker, read } = setup();
    await read();
    setState(tracker, "Done");
    markTrackerChanged(db, connection);

    expect(await read({ needNew: true })).toMatchObject({ state: "Done", refreshing: false });
    expect(tracker.ticketReads).toBe(2);
  });

  it("뒤 읽기가 실패해도 담아 둔 값을 지우지 않고 실패를 함께 주며, 곧바로 다시 부르지 않는다(GAN-171 A4)", async () => {
    const { db, tracker, read, advance } = setup();
    await read();
    markTrackerChanged(db, connection);
    const error = new Error("network");
    tracker.failure = error;
    await read();
    await settle();

    expect(await read()).toEqual({
      state: "Todo",
      readAt: new Date(0),
      refreshing: false,
      failure: { error },
    });
    expect(tracker.ticketReads).toBe(2);

    tracker.failure = null;
    setState(tracker, "Done");
    advance(TRACKER_READ_FRESH_MS);
    expect(await read()).toMatchObject({ state: "Todo", refreshing: true });
    await settle();
    expect(await read()).toMatchObject({ state: "Done", refreshing: false, failure: null });
  });

  it("새 값이 필요한 읽기가 실패하면 담아 둔 값과 실패를 주고, 담아 둔 값이 없으면 실패한다", async () => {
    const { db, tracker, read } = setup();
    const error = new Error("network");
    tracker.failure = error;
    await expect(read({ needNew: true })).rejects.toBe(error);

    tracker.failure = null;
    await read();
    markTrackerChanged(db, connection);
    tracker.failure = error;
    expect(await read({ needNew: true })).toMatchObject({ state: "Todo", failure: { error } });
  });

  it("뒤에서 읽는 동안 세대가 또 바뀌면 트래커를 겹쳐 부르지 않고, 끝난 뒤 다음 읽기가 다시 부른다", async () => {
    const { db, tracker, read } = setup();
    await read();
    markTrackerChanged(db, connection);
    tracker.hold();
    await read();
    markTrackerChanged(db, connection);
    expect((await read()).refreshing).toBe(true);
    expect(tracker.ticketReads).toBe(2);

    tracker.release();
    await settle();
    setState(tracker, "Done");
    expect(await read()).toMatchObject({ state: "Todo", refreshing: true });
    await settle();
    expect(await read()).toMatchObject({ state: "Done", refreshing: false });
    expect(tracker.ticketReads).toBe(3);
  });

  it("나이를 보이지 않는 Settings 읽기는 최대 나이가 지났거나 세대가 바뀐 값을 쓰지 않고 트래커를 기다린다", async () => {
    const { db, tracker, cached, advance } = setup();
    const labelNames = async () => (await cached.listLabels(project)).map((label) => label.name);
    expect(await labelNames()).toEqual([]);

    tracker.labels.set(project, [{ id: toLabelId("l-1"), name: "one" }]);
    markTrackerChanged(db, connection);
    expect(await labelNames()).toEqual(["one"]);

    tracker.labels.set(project, [{ id: toLabelId("l-2"), name: "two" }]);
    advance(TRACKER_READ_MAX_AGE_MS);
    expect(await labelNames()).toEqual(["two"]);
  });

  it("같은 읽기가 겹치면 트래커를 한 번만 부르고, 실패는 담아 두지 않는다", async () => {
    const { tracker, stateName } = setup();
    const both = Promise.all([stateName(), stateName()]);
    expect(await both).toEqual(["Todo", "Todo"]);
    expect(tracker.ticketReads).toBe(1);

    const failing = setup();
    let fail = true;
    const original = failing.tracker.listStates.bind(failing.tracker);
    failing.tracker.listStates = (projectId) =>
      fail ? Promise.reject(new Error("network")) : original(projectId);
    const reads = new TrackerReads();
    const cached = reads.wrap(failing.db, connection, failing.tracker);
    await expect(cached.listStates(project)).rejects.toThrow("network");
    fail = false;
    await expect(cached.listStates(project)).resolves.toEqual([]);
  });

  it("세대가 바뀌고 시간이 지나 다시 읽어도 트래커 프로젝트마다 값 하나만 담는다", async () => {
    const { db, reads, read, advance } = setup();
    for (let round = 0; round < 3; round += 1) {
      await read();
      await settle();
      markTrackerChanged(db, connection);
      advance(TRACKER_READ_MAX_AGE_MS);
    }
    expect(reads.entryCount()).toBe(1);
  });
});
