import {
  DEFAULT_SWARM_LIMITS,
  MAX_START_RETRIES,
  toDeliveryId,
  toLabelId,
  toTicketKey,
  toTrackerStateId,
} from "@ganger/core";
import type { LabelId, RunnerErrorDetail, RunnerId } from "@ganger/core";
import {
  getRunWithRecords,
  listRunners,
  listRuns,
  recordTrackerEvent,
  requestRunCancel,
  saveAutoAssignLabel,
  saveSwarmLabel,
  saveWorkspaceBrief,
  saveWorkspaceSwarmLimits,
} from "@ganger/db";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POLL_CORRECTION_INTERVAL_MS, SWARM_LABEL_RETRY_INTERVAL_MS } from "./auto-assign.js";
import { TEAM_START_SETTLE_MS } from "./worker.js";
import {
  Harness,
  connection,
  fakeTeamKind,
  projectA,
  trackerProject,
  workspaceId,
} from "./test-fixtures.js";

const ganger = toLabelId("label-ganger");
const swarm = toLabelId("label-swarm");
const other = toLabelId("label-other");
const names = new Map([
  [ganger, "ganger"],
  [swarm, "swarm"],
  [other, "team"],
]);

let h: Harness;
let runner: RunnerId;
let deliveries = 0;

beforeEach(() => {
  h = new Harness();
  runner = h.addRunner({ id: "runner-a", capacity: 5, projects: [projectA], teamRunner: true });
  saveAutoAssignLabel(h.db, { workspaceId, connection, labelId: ganger });
});
afterEach(() => h.cleanup());

function trackerLabels(...ids: LabelId[]): void {
  vi.spyOn(h.tracker, "listLabels").mockResolvedValue(
    ids.map((id) => ({ id, name: names.get(id) ?? id })),
  );
}

function putTicket(key: string, labels: LabelId[]): void {
  h.tracker.addTicket({
    key: toTicketKey(key),
    title: `Ticket ${key}`,
    body: "Do the thing.",
    url: `https://tracker.example.com/${key}`,
    labels: labels.map((id) => ({ id, name: names.get(id) ?? id })),
    project: { id: trackerProject, name: "Web" },
    state: { id: toTrackerStateId("todo"), name: "Todo", category: "unstarted" },
    updatedAt: h.now,
  });
}

function attach(key: string, labelIds: LabelId[], previousLabelIds: LabelId[] = []): void {
  putTicket(key, labelIds);
  deliveries += 1;
  recordTrackerEvent(h.db, connection, {
    deliveryId: toDeliveryId(`swarm-${deliveries}`),
    kind: "ticket.updated",
    ticketKey: toTicketKey(key),
    projectId: trackerProject,
    labelIds,
    previousLabelIds,
    receivedAt: h.now,
  });
}

const runsOf = (key: string) => listRuns(h.db, { ticket: { connection, key: toTicketKey(key) } });
const onlyRun = (key: string) => {
  const [run, ...rest] = runsOf(key);
  if (run === undefined || rest.length > 0) throw new Error(`expected one run of ${key}`);
  return run;
};

describe("스웜 라벨로 자동 할당", () => {
  it("고른 스웜 라벨을 붙이면 스웜 팀 런을 만들고 러너에서 팀을 시작한다", async () => {
    saveSwarmLabel(h.db, { workspaceId, connection, labelId: other });
    attach("ENG-1", [other]);

    await h.worker().tick();

    const run = onlyRun("ENG-1");
    const teamName = `eng-1-${run.id.slice(0, 8)}`;
    expect(run).toMatchObject({
      state: "running",
      runnerId: runner,
      agent: fakeTeamKind,
      swarm: { teamName, limits: DEFAULT_SWARM_LIMITS },
      branch: `swarm/${teamName}`,
    });
    expect(h.teamRunner(runner).startCalls).toEqual([
      {
        team: teamName,
        project: projectA,
        ticketKey: "ENG-1",
        spec: "Ticket ENG-1\n\nDo the thing.\n",
        limits: DEFAULT_SWARM_LIMITS,
      },
    ]);
    expect(h.runner(runner).startCalls).toEqual([]);
  });

  it("ganger 라벨과 스웜 라벨이 둘 다 있으면 스웜 팀 런 하나만 만든다", async () => {
    trackerLabels(ganger, swarm);
    attach("ENG-1", [ganger, swarm]);
    attach("ENG-2", [ganger]);
    attach("ENG-2", [ganger, swarm], [ganger]);
    const worker = h.worker();
    await worker.tick();
    h.advance(POLL_CORRECTION_INTERVAL_MS);
    await worker.tick();

    expect(onlyRun("ENG-1").swarm).not.toBeNull();
    expect(onlyRun("ENG-2").swarm).not.toBeNull();
  });

  it("라벨을 고르지 않았으면 이름이 swarm인 라벨을 쓴다", async () => {
    trackerLabels(ganger, swarm);
    attach("ENG-1", [swarm]);
    await h.worker().tick();
    expect(onlyRun("ENG-1")).toMatchObject({ state: "running", agent: fakeTeamKind });
  });

  it("이름이 swarm인 라벨을 바로 할당 라벨로 쓰고 있으면 에이전트 런을 만든다", async () => {
    saveAutoAssignLabel(h.db, { workspaceId, connection, labelId: swarm });
    trackerLabels(swarm);
    attach("ENG-1", [swarm]);
    await h.worker().tick();
    expect(onlyRun("ENG-1").swarm).toBeNull();
  });

  it("라벨 목록을 읽지 못하면 5분을 기다리지 않고 곧 다시 읽는다", async () => {
    const read = vi.spyOn(h.tracker, "listLabels").mockRejectedValueOnce(new Error("offline"));
    const worker = h.worker();
    await worker.tick();
    trackerLabels(swarm);
    h.advance(SWARM_LABEL_RETRY_INTERVAL_MS);
    attach("ENG-1", [swarm]);
    await worker.tick();
    expect(read).toHaveBeenCalled();
    expect(onlyRun("ENG-1").swarm).not.toBeNull();
  });

  it("놓친 이벤트는 폴링으로 찾아 만든다", async () => {
    trackerLabels(swarm);
    putTicket("ENG-1", [swarm]);
    await h.worker().tick();
    expect(onlyRun("ENG-1").swarm).not.toBeNull();
  });

  it("swarm 라벨이 없으면 할당하지 않고, ganger 라벨은 에이전트 런을 만든다", async () => {
    trackerLabels(ganger);
    attach("ENG-1", [swarm]);
    attach("ENG-2", [ganger]);
    await h.worker().tick();
    expect(runsOf("ENG-1")).toEqual([]);
    expect(onlyRun("ENG-2")).toMatchObject({ agent: "claude", swarm: null });
  });

  it("라벨 목록을 읽지 못해도 에이전트 런 자동 할당은 그대로 돈다", async () => {
    vi.spyOn(h.tracker, "listLabels").mockRejectedValue(new Error("tracker hiccup"));
    attach("ENG-1", [ganger]);
    await h.worker().tick();
    expect(onlyRun("ENG-1")).toMatchObject({ state: "running", swarm: null });
  });

  it("Workspace의 한도와 앞 지시를 쓰고 뒤 지시는 팀 스펙에 넣지 않는다", async () => {
    trackerLabels(swarm);
    const limits = { maxAgents: 2, maxTotal: 3, hours: null, idleMinutes: 10 };
    saveWorkspaceSwarmLimits(h.db, { id: workspaceId, limits });
    saveWorkspaceBrief(h.db, {
      id: workspaceId,
      brief: { before: "Read the rules.", after: "Open a PR." },
    });
    attach("ENG-1", [swarm]);
    await h.worker().tick();
    expect(h.teamRunner(runner).startCalls[0]).toMatchObject({
      limits,
      spec: "Read the rules.\n\nTicket ENG-1\n\nDo the thing.\n",
    });
  });
});

describe("스웜 팀 런의 배정", () => {
  beforeEach(() => {
    saveSwarmLabel(h.db, { workspaceId, connection, labelId: swarm });
  });

  it("자리 5인 러너에 팀 하나가 돌면 다른 런은 기다린다", async () => {
    attach("ENG-1", [swarm]);
    const worker = h.worker();
    await worker.tick();
    attach("ENG-2", [ganger]);
    await worker.tick();
    expect(onlyRun("ENG-1").state).toBe("running");
    expect(onlyRun("ENG-2").state).toBe("queued");
  });

  it("swarmpost가 없는 러너에는 가지 않고 에이전트 런은 간다", async () => {
    h.teamRunner(runner).checkResult = { kind: "not-installed", homebrew: false };
    h.advance(10 * 60_000);
    attach("ENG-1", [swarm]);
    attach("ENG-2", [ganger]);
    await h.worker().tick();
    expect(onlyRun("ENG-1")).toMatchObject({ state: "queued", runnerId: null });
    expect(onlyRun("ENG-2")).toMatchObject({ state: "running", runnerId: runner });
  });
});

describe("팀 시작 실패", () => {
  beforeEach(() => {
    saveSwarmLabel(h.db, { workspaceId, connection, labelId: swarm });
    attach("ENG-1", [swarm]);
  });

  const failWith = (detail: RunnerErrorDetail) => {
    h.teamRunner(runner).startError = detail;
  };

  it("명령이 실패하면 이유를 적고 다시 시도하다가 한도를 넘으면 시작 못 함으로 끝낸다", async () => {
    failWith({ kind: "runner-error", code: "swarmpost_failed", message: "not logged in" });
    const worker = h.worker();
    await worker.tick();
    const first = onlyRun("ENG-1");
    expect(first.state).toBe("queued");
    expect(getRunWithRecords(h.db, first.id)?.records).toMatchObject({
      startFailures: 1,
      startRequestedAt: null,
    });
    for (let i = 0; i < MAX_START_RETRIES; i += 1) await worker.tick();
    expect(onlyRun("ENG-1")).toMatchObject({ state: "ended", agentResult: "could-not-start" });
    expect(getRunWithRecords(h.db, first.id)?.records.startError).toContain("not logged in");
  });

  it("시작했는지 모르면 팀을 찾아보고, 이미 시작한 팀을 다시 시작하지 않는다", async () => {
    failWith({ kind: "start-outcome-unknown", detail: "timed out" });
    h.teamRunner(runner).startsBeforeError = true;
    const worker = h.worker();
    await worker.tick();
    expect(onlyRun("ENG-1").state).toBe("queued");
    await worker.tick();
    expect(onlyRun("ENG-1").state).toBe("running");
    expect(h.teamRunner(runner).startCalls).toHaveLength(1);
  });

  it("시작했는지 모르는 팀이 안 보이면 다른 러너로 옮기지 않고, 늦게 뜬 팀을 찾는다", async () => {
    const spare = h.addRunner({
      id: "runner-b",
      capacity: 5,
      projects: [projectA],
      teamRunner: true,
    });
    failWith({ kind: "start-outcome-unknown", detail: "timed out" });
    h.teamRunner(spare).startError = { kind: "start-outcome-unknown", detail: "timed out" };
    const worker = h.worker();
    await worker.tick();
    const first = onlyRun("ENG-1").runnerId;
    if (first === null) throw new Error("run left its runner");
    h.advance(60_000);
    await worker.tick();
    expect(onlyRun("ENG-1")).toMatchObject({ state: "queued", runnerId: first });
    const [input] = h.teamRunner(first).startCalls;
    if (input === undefined) throw new Error("no start call");
    h.teamRunner(first).startError = null;
    await h.teamRunner(first).startTeam(input);
    await worker.tick();
    expect(onlyRun("ENG-1")).toMatchObject({ state: "running", runnerId: first });
    expect(h.teamRunner(first === runner ? spare : runner).startCalls).toEqual([]);
  });

  it("기다려도 팀이 없으면 같은 러너에서 다시 시작하고, 그 시작이 막혀도 러너를 바꾸지 않는다", async () => {
    failWith({ kind: "start-outcome-unknown", detail: "timed out" });
    const worker = h.worker();
    await worker.tick();
    const spare = h.addRunner({
      id: "runner-b",
      capacity: 9,
      projects: [projectA],
      teamRunner: true,
    });
    failWith({ kind: "unreachable", detail: "connection refused" });
    h.advance(TEAM_START_SETTLE_MS);
    await worker.tick();
    await worker.tick();
    expect(onlyRun("ENG-1")).toMatchObject({ state: "queued", runnerId: runner });
    h.teamRunner(runner).startError = null;
    h.advance(TEAM_START_SETTLE_MS);
    await worker.tick();
    await worker.tick();
    expect(onlyRun("ENG-1")).toMatchObject({ state: "running", runnerId: runner });
    expect(h.teamRunner(spare).startCalls).toEqual([]);
  });

  it("시작했는지 모르는 동안 취소하면, 팀이 없다고 확실해진 뒤에 끝낸다", async () => {
    failWith({ kind: "start-outcome-unknown", detail: "timed out" });
    const worker = h.worker();
    await worker.tick();
    requestRunCancel(h.db, onlyRun("ENG-1").id, h.now);
    await worker.tick();
    expect(onlyRun("ENG-1").state).toBe("queued");
    h.advance(TEAM_START_SETTLE_MS);
    await worker.tick();
    expect(onlyRun("ENG-1")).toMatchObject({ state: "ended", agentResult: "canceled" });
  });

  it("시작할 때 swarmpost가 없으면 러너에 적고 기다리며, 실패로 세지 않는다", async () => {
    failWith({ kind: "not-installed", detail: "missing" });
    await h.worker().tick();
    const run = onlyRun("ENG-1");
    expect(run).toMatchObject({ state: "queued", runnerId: null });
    expect(getRunWithRecords(h.db, run.id)?.records).toMatchObject({
      startFailures: 0,
      startRequestedAt: null,
    });
    expect(listRunners(h.db)[0]?.teamRunner?.check).toEqual({
      kind: "not-installed",
      homebrew: false,
    });
  });
});

describe("도는 스웜 팀 런", () => {
  it("Orca로 살피거나 에이전트 런의 최대 시간으로 끝내지 않는다", async () => {
    saveSwarmLabel(h.db, { workspaceId, connection, labelId: swarm });
    attach("ENG-1", [swarm]);
    const poll = vi.spyOn(h.runner(runner), "pollRun");
    const worker = h.worker();
    await worker.tick();
    h.advance(24 * 60 * 60_000);
    await worker.tick();
    expect(onlyRun("ENG-1").state).toBe("running");
    expect(poll).not.toHaveBeenCalled();
  });

  it("시작 전에 취소하면 팀을 시작하지 않고 끝낸다", async () => {
    saveSwarmLabel(h.db, { workspaceId, connection, labelId: swarm });
    h.setRunnerOnline(runner, false);
    attach("ENG-1", [swarm]);
    const worker = h.worker();
    await worker.tick();
    requestRunCancel(h.db, onlyRun("ENG-1").id, h.now);
    await worker.tick();
    expect(onlyRun("ENG-1")).toMatchObject({ state: "ended", agentResult: "canceled" });
    expect(h.teamRunner(runner).startCalls).toEqual([]);
  });
});
