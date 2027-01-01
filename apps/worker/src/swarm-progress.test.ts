import {
  TEAM_READ_INTERVAL_MS,
  TEAM_STOP_CONFIRM_MS,
  DISCONNECT_AFTER_MS,
  toDeliveryId,
  toLabelId,
  toPullRequestId,
  toRepoRef,
  toTicketKey,
  toTrackerStateId,
} from "@ganger/core";
import type { FakeTeam, FakeTeamRunner } from "@ganger/core/testing";
import type {
  PullRequestSnapshot,
  RunnerId,
  TeamReport,
  TeamState,
  TeamStatus,
} from "@ganger/core";
import {
  getRunWithRecords,
  listOpenNotificationEvents,
  listRunPullRequests,
  listRuns,
  recordTrackerEvent,
  requestRunCancel,
  saveSwarmLabel,
  saveWorkspaceTrackerProject,
} from "@ganger/db";
import { loadHomePage } from "@ganger/app/home/load";
import { keptWorktreeOf } from "@ganger/app/run-detail/load";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Harness, connection, projectA, trackerProject, workspaceId } from "./test-fixtures.js";
import type { Worker } from "./worker.js";

const swarm = toLabelId("label-swarm");
const done = toTrackerStateId("done");
const repo = toRepoRef("acme/app");

let h: Harness;
let runner: RunnerId;
let worker: Worker;

beforeEach(async () => {
  h = new Harness();
  runner = h.addRunner({ id: "runner-a", capacity: 5, projects: [projectA], teamRunner: true });
  saveSwarmLabel(h.db, { workspaceId, connection, labelId: swarm });
  saveWorkspaceTrackerProject(h.db, {
    workspaceId,
    connection,
    projectId: trackerProject,
    name: "Web",
    inProgressStateId: null,
    mergedStateId: done,
  });
  h.tracker.addTicket({
    key: toTicketKey("ENG-1"),
    title: "Ticket ENG-1",
    body: "Do the thing.",
    url: "https://tracker.example.com/ENG-1",
    labels: [{ id: swarm, name: "swarm" }],
    project: { id: trackerProject, name: "Web" },
    state: { id: toTrackerStateId("todo"), name: "Todo", category: "unstarted" },
    updatedAt: h.now,
  });
  recordTrackerEvent(h.db, connection, {
    deliveryId: toDeliveryId("swarm-progress"),
    kind: "ticket.updated",
    ticketKey: toTicketKey("ENG-1"),
    projectId: trackerProject,
    labelIds: [swarm],
    previousLabelIds: [],
    receivedAt: h.now,
  });
  worker = h.worker();
  await worker.tick();
});
afterEach(() => h.cleanup());

function theRun() {
  const [run] = listRuns(h.db);
  if (run === undefined) throw new Error("no run");
  return run;
}

const records = () => getRunWithRecords(h.db, theRun().id)?.records;

function team(): FakeTeam {
  const [found] = h.teamRunner(runner).teams.values();
  if (found === undefined) throw new Error("no team");
  return found;
}

function setStatus(status: Partial<TeamStatus>): void {
  const found = team();
  found.status = { ...found.status, ...status };
}

async function nextRead(): Promise<void> {
  h.advance(TEAM_READ_INTERVAL_MS);
  await worker.tick();
}

function report(statuses: string[], pullRequestUrls: string[] = []): TeamReport {
  return {
    summary: "Built the page.",
    items: statuses.map((status, index) => ({ spec: `Item ${index + 1}`, status, note: null })),
    deviations: [],
    pullRequestUrls,
  };
}

const urlOf = (number: number) => `https://code.example.com/acme/app/pull/${number}`;

function putPr(number: number, state: PullRequestSnapshot["state"]): void {
  h.codeHost.putPullRequest(repo, {
    id: toPullRequestId(String(number)),
    displayId: `#${number}`,
    url: urlOf(number),
    title: `ENG-1 part ${number}`,
    body: "",
    state,
    createdAt: h.now,
    mergedAt: state === "merged" ? h.now : null,
    headBranch: `swarm/part-${number}`,
    sourceRepo: repo,
    headCommit: `head-${number}`,
    baseBranch: "main",
    ci: "success",
    signals: null,
  });
}

const stateChanges = () => h.tracker.stateChanges.map(({ stateId }) => stateId);

describe("스웜 팀 상태 읽기", () => {
  it("15초마다 한 번만 읽는다", async () => {
    const reads = () => h.teamRunner(runner).statusReads.length;
    const before = reads();
    for (let second = 5; second <= 60; second += 5) {
      h.advance(5_000);
      await worker.tick();
    }
    expect(reads() - before).toBe(4);
  });

  it.each(["starting", "working", "idle"])("%s 팀은 실행 중으로 둔다", async (state) => {
    setStatus({ state });
    await nextRead();
    expect(theRun().state).toBe("running");
  });

  it("supervisor가 사라지면 연결 끊김이고, 다시 보이면 실행 중으로 돌아온다", async () => {
    setStatus({ supervisor: "missing" });
    await nextRead();
    expect(theRun().state).toBe("disconnected");
    setStatus({ supervisor: "running" });
    await nextRead();
    expect(theRun().state).toBe("running");
  });

  it("러너에 5분 넘게 닿지 않으면 연결 끊김이고, 다시 닿으면 돌아온다", async () => {
    h.teamRunner(runner).statusError = { kind: "unreachable", detail: "connection refused" };
    await nextRead();
    expect(theRun().state).toBe("running");
    h.advance(DISCONNECT_AFTER_MS);
    await worker.tick();
    expect(theRun().state).toBe("disconnected");
    h.teamRunner(runner).statusError = null;
    await nextRead();
    expect(theRun().state).toBe("running");
    expect(records()?.unreachableSince).toBeNull();
  });

  it("마지막 상태 요약을 런에 남긴다", async () => {
    setStatus({ runningAgents: 3, totalAgents: 5, lastSeq: 42 });
    await nextRead();
    expect(records()?.team).toMatchObject({
      status: { state: "working", runningAgents: 3, totalAgents: 5, lastSeq: 42 },
      readAt: h.now,
    });
    expect(records()?.team?.status?.agents[0]).toMatchObject({ name: "lead", state: "working" });
  });
});

describe("스웜 팀 런의 결과", () => {
  it.each([
    ["항목을 다 끝내면 성공", ["done", "done"], "reported-success"],
    ["하나라도 partial이면 확인 필요", ["done", "partial"], "reported-partial"],
    ["하나라도 not_done이면 확인 필요", ["done", "not_done"], "reported-partial"],
  ])("%s", async (_name, items, agentResult) => {
    const finished = report(items);
    setStatus({ state: "finished", supervisor: "none", report: finished });
    await nextRead();
    expect(theRun()).toMatchObject({ state: "ended", agentResult, prState: "none" });
    expect(records()?.team?.report).toEqual(finished);
    expect(records()?.reportBody).toBe("Built the page.");
  });

  it("멈춘 팀은 실패(운영자가 멈춤)로 끝난다", async () => {
    setStatus({ state: "stopped", supervisor: "none" });
    await nextRead();
    expect(theRun()).toMatchObject({ state: "ended", agentResult: "team-stopped" });
  });

  it("실패한 팀은 사유를 남기고 실패로 끝난다", async () => {
    setStatus({ state: "failed", supervisor: "none", failure: "hit the time limit" });
    await nextRead();
    expect(theRun()).toMatchObject({ state: "ended", agentResult: "team-failed" });
    expect(records()?.reportBody).toBe("hit the time limit");
    expect(records()?.team?.status?.failure).toBe("hit the time limit");
  });
});

describe("스웜 팀 런의 PR 여러 개", () => {
  it("열린 PR과 보고한 PR을 합쳐 겹치지 않게 저장하고 PR마다 상태를 읽는다", async () => {
    putPr(1, "open");
    putPr(2, "merged");
    setStatus({ openPullRequestUrls: [urlOf(1)] });
    await nextRead();
    setStatus({
      state: "finished",
      supervisor: "none",
      openPullRequestUrls: [urlOf(1)],
      report: report(["done"], [urlOf(2), urlOf(1)]),
    });
    await nextRead();
    expect(listRunPullRequests(h.db, theRun().id).map((pr) => [pr.url, pr.read?.state])).toEqual([
      [urlOf(1), "open"],
      [urlOf(2), "merged"],
    ]);
    const [shown] = loadHomePage(h.db, undefined, h.now, "UTC").endedRecently;
    expect(shown?.teamPullRequests?.map((pr) => pr.pullRequest?.state)).toEqual(["open", "merged"]);
  });

  it("둘 중 하나만 머지되면 Done으로 옮기지 않고, 둘 다 머지되면 옮긴다", async () => {
    putPr(1, "merged");
    putPr(2, "open");
    setStatus({
      state: "finished",
      supervisor: "none",
      report: report(["done"], [urlOf(1), urlOf(2)]),
    });
    await nextRead();
    h.advance(60_000);
    await worker.tick();
    expect(theRun()).toMatchObject({ state: "ended", prState: "open" });
    expect(stateChanges()).toEqual([]);

    putPr(2, "merged");
    h.advance(60_000);
    await worker.tick();
    expect(stateChanges()).toEqual([done]);
    h.advance(60_000);
    await worker.tick();
    expect(stateChanges()).toEqual([done]);
  });

  it("PR 하나를 읽지 못하면 나머지가 다 머지돼도 Done으로 옮기지 않는다", async () => {
    putPr(1, "merged");
    setStatus({
      state: "finished",
      supervisor: "none",
      report: report(["done"], [urlOf(1), urlOf(2)]),
    });
    await nextRead();
    expect(theRun()).toMatchObject({ state: "ended", prState: "unknown" });
    expect(stateChanges()).toEqual([]);
    putPr(2, "merged");
    h.advance(60_000);
    await worker.tick();
    expect(stateChanges()).toEqual([done]);
  });

  it("PR 없이 다 끝내면 결과만으로 Done으로 옮긴다", async () => {
    setStatus({ state: "finished", supervisor: "none", report: report(["done"]) });
    await nextRead();
    expect(theRun().state).toBe("ended");
    expect(stateChanges()).toEqual([done]);
  });

  it("PR 없이 성공한 런에는 남긴 워크트리를 처리하라고 하지 않는다", async () => {
    setStatus({ state: "finished", supervisor: "none", report: report(["done"]) });
    await nextRead();
    const run = theRun();
    const stored = records();
    if (run.state !== "ended" || stored === undefined) throw new Error("run did not end");
    expect(keptWorktreeOf(run, stored, "operator-decides")).toBeNull();
  });

  it("Done으로 옮기지 못한 채 서버가 다시 켜져도 이어서 옮긴다", async () => {
    const setState = h.tracker.setState.bind(h.tracker);
    h.tracker.setState = () => Promise.reject(new Error("tracker down"));
    setStatus({ state: "finished", supervisor: "none", report: report(["done"]) });
    await nextRead();
    expect(theRun().state).toBe("ended");
    expect(stateChanges()).toEqual([]);
    h.tracker.setState = setState;
    worker = h.worker();
    await nextRead();
    expect(stateChanges()).toEqual([done]);
  });

  it("PR 없이 확인 필요로 끝나면 Done으로 옮기지 않는다", async () => {
    setStatus({ state: "finished", supervisor: "none", report: report(["partial"]) });
    await nextRead();
    expect(stateChanges()).toEqual([]);
  });
});

describe("스웜 팀 런의 알림", () => {
  const kinds = () => listOpenNotificationEvents(h.db).map(({ kind }) => kind);

  it.each([
    ["성공", { state: "finished", report: report(["done"]) }, "finished"],
    ["확인 필요", { state: "finished", report: report(["partial"]) }, "finished"],
    ["팀 실패", { state: "failed", failure: "crashed" }, "failed"],
    ["멈춤", { state: "stopped" }, "failed"],
  ])("%s(으)로 끝나면 한 번 알린다", async (_name, status, kind) => {
    expect(kinds()).toEqual([]);
    setStatus({ ...status, supervisor: "none" });
    await nextRead();
    await nextRead();
    expect(kinds()).toEqual([kind]);
  });

  it("에이전트가 죽거나 나가거나 연결이 끊겨도 알리지 않는다", async () => {
    const [lead] = team().status.agents;
    if (lead === undefined) throw new Error("no lead");
    setStatus({
      agents: [
        { ...lead, state: "dead" },
        { ...lead, name: "helper", state: "left" },
      ],
    });
    await nextRead();
    setStatus({ supervisor: "missing" });
    await nextRead();
    expect(theRun().state).toBe("disconnected");
    expect(kinds()).toEqual([]);
  });
});

describe("스웜 팀 런 멈추기", () => {
  function keepsWorkingAfterStop(
    reply: () => Promise<TeamState> = () => Promise.resolve("working"),
  ): FakeTeamRunner {
    const fake = h.teamRunner(runner);
    fake.stopTeam = (name) => {
      fake.stopCalls.push(name);
      return reply();
    };
    return fake;
  }

  it("멈추기를 한 번만 보내고, 팀이 멈추면 실패(운영자가 멈춤)로 끝낸다", async () => {
    requestRunCancel(h.db, theRun().id, h.now);
    for (let i = 0; i < 4; i += 1) await nextRead();
    expect(h.teamRunner(runner).stopCalls).toHaveLength(1);
    expect(theRun()).toMatchObject({ state: "ended", agentResult: "team-stopped" });
  });

  it("서버를 다시 켜도 이미 보낸 멈추기를 다시 보내지 않는다", async () => {
    keepsWorkingAfterStop();
    requestRunCancel(h.db, theRun().id, h.now);
    await nextRead();
    await nextRead();
    expect(h.teamRunner(runner).stopCalls).toHaveLength(1);
    worker = h.worker();
    await worker.tick();
    await nextRead();
    expect(h.teamRunner(runner).stopCalls).toHaveLength(1);
    expect(theRun().state).toBe("running");
  });

  it("멈추기를 보낸 바로 뒤 상태를 읽기 전에 서버가 다시 켜져도 다시 보내지 않는다", async () => {
    const fake = keepsWorkingAfterStop();
    requestRunCancel(h.db, theRun().id, h.now);
    h.advance(1000);
    await worker.tick();
    expect(fake.stopCalls).toHaveLength(1);
    worker = h.worker();
    for (let i = 0; i < 50; i += 1) await nextRead();
    expect(fake.stopCalls).toHaveLength(1);
  });

  it("멈추기를 보내는 사이 서버가 다시 켜지면 10분 동안 상태만 읽고, 그래도 일하면 다시 보낸다", async () => {
    const fake = keepsWorkingAfterStop(() => new Promise(() => undefined));
    requestRunCancel(h.db, theRun().id, h.now);
    await nextRead();
    worker = h.worker();
    for (let i = 0; i < 4; i += 1) await nextRead();
    expect(fake.stopCalls).toHaveLength(1);
    h.advance(TEAM_STOP_CONFIRM_MS);
    await worker.tick();
    expect(fake.stopCalls).toHaveLength(2);
  });

  it.each([
    { kind: "malformed-output", raw: "" },
    { kind: "unreachable", detail: "timed out", mayHaveRun: true },
  ] as const)("닿았는지 모르는 멈추기($kind)는 바로 다시 보내지 않는다", async (stopError) => {
    const fake = h.teamRunner(runner);
    fake.stopError = stopError;
    requestRunCancel(h.db, theRun().id, h.now);
    for (let i = 0; i < 8; i += 1) await nextRead();
    expect(fake.stopCalls).toHaveLength(1);
    setStatus({ state: "stopped", supervisor: "none" });
    await nextRead();
    expect(theRun()).toMatchObject({ state: "ended", agentResult: "team-stopped" });
  });

  it("러너에 닿지 않아 보내지 못한 멈추기는 다시 닿을 때 보낸다", async () => {
    const down = { kind: "unreachable", detail: "connection refused" } as const;
    h.teamRunner(runner).stopError = down;
    h.teamRunner(runner).statusError = down;
    requestRunCancel(h.db, theRun().id, h.now);
    await nextRead();
    await nextRead();
    expect(theRun().state).toBe("running");
    h.teamRunner(runner).stopError = null;
    h.teamRunner(runner).statusError = null;
    for (let i = 0; i < 3; i += 1) await nextRead();
    expect(theRun()).toMatchObject({ state: "ended", agentResult: "team-stopped" });
  });
});
