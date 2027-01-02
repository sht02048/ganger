import {
  AdapterRegistry,
  DEFAULT_SWARM_LIMITS,
  teamStatusSummary,
  toAgentId,
  toAgentRef,
  toRunId,
  toRunnerId,
  toRunnerKind,
  toRunnerProjectId,
  toTeamRunnerKind,
  toTicketKey,
  toTrackerConnectionId,
  toTrackerKind,
  toTrackerProjectId,
  toWorktreeRef,
} from "@ganger/core";
import { FakeTeamRunner, fakeTeamSituation } from "@ganger/core/testing";
import {
  addRunPullRequests,
  SecretBox,
  assignRun,
  changeRunState,
  getRun,
  migrate,
  openDatabase,
  recordTeamStatus,
  saveMapping,
  saveRunner,
  saveTrackerConnection,
  saveWorkspace,
  saveWorkspaceTrackerProject,
  setQueuedRunRunner,
  toWorkspaceId,
} from "@ganger/db";
import { describe, expect, it } from "vitest";
import { loadRunDetail } from "../run-detail/load.js";
import { loadRunTeam, readRunTeamBoard } from "./load.js";

const now = new Date("2026-12-01T03:00:00.000Z");
const teamKind = toTeamRunnerKind("fake-team");

function world({ started = true }: { started?: boolean } = {}) {
  const db = openDatabase(":memory:");
  migrate(db);
  const connection = toTrackerConnectionId("conn");
  const trackerProject = toTrackerProjectId("tp");
  const runnerProject = toRunnerProjectId("fake:acme/web");
  const workspaceId = toWorkspaceId("ws");
  const runnerId = toRunnerId("runner-a");
  const agent = toAgentId(teamKind);
  const ticketKey = toTicketKey("ACME-1");
  saveTrackerConnection(db, new SecretBox(new Uint8Array(32).fill(7)), {
    id: connection,
    kind: toTrackerKind("fake"),
    name: "Acme",
    config: {},
    secrets: {},
  });
  saveWorkspace(db, { id: workspaceId, name: "Acme" });
  saveWorkspaceTrackerProject(db, {
    workspaceId,
    connection,
    projectId: trackerProject,
    name: "Web",
    inProgressStateId: null,
  });
  saveMapping(db, { connection, trackerProject, runnerProject, agent });
  saveRunner(db, {
    id: runnerId,
    kind: toRunnerKind("fake"),
    name: "runner-a",
    config: {},
    capacity: 8,
  });
  const assigned = assignRun(db, {
    ticket: { connection, key: ticketKey },
    trackerProject,
    runnerProject,
    agent,
    swarmLimits: DEFAULT_SWARM_LIMITS,
    now,
  });
  if (!assigned.ok) throw new Error(assigned.reason);
  const runId = assigned.run.id;
  const team = getRun(db, runId)?.swarm?.teamName;
  if (team === undefined) throw new Error("no team");
  setQueuedRunRunner(db, runId, runnerId);
  if (started) {
    const changed = changeRunState(
      db,
      runId,
      {
        to: "running",
        started: {
          worktree: toWorktreeRef("wt"),
          branch: "acme/wt",
          agentRef: toAgentRef("team"),
        },
      },
      now,
    );
    if (!changed.ok) throw new Error("could not start");
  }
  const teamRunner = new FakeTeamRunner(teamKind);
  teamRunner.now = () => now;
  teamRunner.putTeam(
    { team, project: runnerProject, ticketKey, spec: "", limits: DEFAULT_SWARM_LIMITS },
    "working",
  );
  const registry = new AdapterRegistry().registerTeamRunner({
    kind: teamKind,
    create: () => teamRunner,
  });
  const read = (after: number) => readRunTeamBoard({ db, registry }, { runId, after }, () => now);
  return { db, runId, team, teamRunner, read };
}

describe("스웜 팀 게시판 읽기(MIN-263)", () => {
  it("받은 번호 다음 글과 방 목록을 팀 러너에서 읽는다", async () => {
    const { read, team, teamRunner } = world();
    const { board } = fakeTeamSituation("working", now);
    const result = await read(6);
    expect(teamRunner.boardReads).toEqual([{ team, after: 6 }]);
    expect(result).toEqual({
      kind: "read",
      posts: board.posts
        .slice(6)
        .map((post) => ({ ...post, createdAt: post.createdAt.toISOString() })),
      rooms: board.rooms,
      readAt: now.toISOString(),
    });
  });

  it("러너에 닿지 않으면 읽지 못했다고 알린다", async () => {
    const { read, teamRunner } = world();
    teamRunner.boardError = { kind: "unreachable", detail: "offline" };
    expect(await read(0)).toEqual({ kind: "unreadable" });
  });

  it("아직 시작하지 않았거나 없는 런이면 러너에 묻지 않는다", async () => {
    const { db, read, teamRunner } = world({ started: false });
    expect(await read(0)).toEqual({ kind: "none" });
    const registry = new AdapterRegistry();
    expect(
      await readRunTeamBoard({ db, registry }, { runId: toRunId("missing"), after: 0 }, () => now),
    ).toEqual({ kind: "none" });
    expect(teamRunner.boardReads).toEqual([]);
  });
});

describe("스웜 팀 상태(MIN-263)", () => {
  it("아직 읽은 팀 상태가 없으면 null이다", () => {
    const { db, runId } = world();
    expect(loadRunTeam(db, runId, now)).toBeNull();
  });

  it("모두 쉬는 시간은 가장 늦은 활동부터 센다", () => {
    const { db, runId } = world();
    const { status } = fakeTeamSituation("idle", now);
    recordTeamStatus(db, runId, { status: teamStatusSummary(status), report: null, readAt: now });
    const later = new Date(now.getTime() + 2 * 60_000);
    expect(loadRunTeam(db, runId, later)?.idleMs).toBe(20 * 60_000);
  });
});

describe("스웜 런 상세의 팀 정보(MIN-264)", () => {
  it("팀 이름·저장소·한도와 팀이 만든 PR을 싣고, 아직 모르는 기본 브랜치는 비운다", () => {
    const { db, runId, team } = world();
    addRunPullRequests(db, runId, ["https://github.com/acme/web/pull/3", "not a url"]);
    const page = loadRunDetail(db, runId, now);
    if (page.kind !== "found") throw new Error("no run");
    expect(page.run.team).toEqual({
      name: team,
      repo: "fake:acme/web",
      baseBranch: null,
      limits: DEFAULT_SWARM_LIMITS,
      pullRequests: [{ url: "https://github.com/acme/web/pull/3", displayId: "#3" }],
    });
  });
});
