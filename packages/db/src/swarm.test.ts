import {
  DEFAULT_SWARM_LIMITS,
  toAgentId,
  toAgentRef,
  toLabelId,
  toTicketKey,
  toWorktreeRef,
} from "@ganger/core";
import type { TeamRunnerCheck } from "@ganger/core";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import type { Database } from "./database.js";
import { assignRun, continueRunBlock, changeRunState, listRunPlacements } from "./runs.js";
import { runners } from "./schema.js";
import {
  getAutoAssignLabel,
  getSwarmLabel,
  getWorkspaceSwarmLimits,
  listRunnerSnapshots,
  listRunners,
  recordTeamRunnerCheck,
  saveSwarmLabel,
  saveWorkspaceSwarmLimits,
} from "./settings.js";
import {
  addRunner,
  connection,
  repoA,
  seededDatabase,
  trackerProject,
  workspaceId,
} from "./test-fixtures.js";

let db: Database;
beforeEach(() => {
  db = seededDatabase();
});

const readyRunner = (id: string, capacity: number) => {
  const runnerId = addRunner(db, { id, capacity, online: true, projects: [repoA] });
  recordTeamRunnerCheck(db, {
    runnerId,
    checkedAt: new Date(1000),
    check: { kind: "ready", version: "0.3.1", path: "/opt/bin/swarmpost" },
  });
  return runnerId;
};

const assignTeam = (key: string, swarmLimits = DEFAULT_SWARM_LIMITS) => {
  const result = assignRun(db, {
    ticket: { connection, key: toTicketKey(key) },
    trackerProject,
    runnerProject: repoA,
    agent: toAgentId("swarmpost"),
    swarmLimits,
    now: new Date(2000),
  });
  if (!result.ok) throw new Error(result.reason);
  return result.run;
};

describe("스웜 팀 런 저장", () => {
  it("팀 이름과 적용한 한도를 저장하고 워크트리 이름에 팀 이름을 쓴다", () => {
    const runnerId = readyRunner("runner-a", 5);
    const run = assignTeam("ENG-1", { ...DEFAULT_SWARM_LIMITS, hours: null });
    const teamName = `eng-1-${run.id.slice(0, 8)}`;
    expect(run).toMatchObject({
      state: "queued",
      runnerId,
      agent: "swarmpost",
      model: null,
      worktreeName: teamName,
      swarm: { teamName, limits: { maxAgents: 4, maxTotal: 8, hours: null, idleMinutes: 30 } },
    });
    expect(listRunPlacements(db)).toEqual([{ runnerId, state: "queued", slots: 5 }]);
  });

  it("에이전트 런은 자리 하나를 쓰고 팀 정보가 없다", () => {
    const result = assignRun(db, {
      ticket: { connection, key: toTicketKey("ENG-1") },
      trackerProject,
      runnerProject: repoA,
      agent: toAgentId("claude"),
    });
    expect(result).toMatchObject({ ok: true, run: { swarm: null } });
    expect(listRunPlacements(db)).toMatchObject([{ slots: 1 }]);
  });

  it("자리가 모자라거나 swarmpost가 없는 러너에는 배정하지 않는다", () => {
    readyRunner("small", 4);
    addRunner(db, { id: "without", capacity: 9, online: true, projects: [repoA] });
    expect(assignTeam("ENG-1").runnerId).toBeNull();
  });

  it("끝난 스웜 팀 런은 이어서 하지 않는다", () => {
    readyRunner("runner-a", 5);
    const run = assignTeam("ENG-1");
    changeRunState(db, run.id, {
      to: "running",
      started: { worktree: toWorktreeRef("team"), branch: "b", agentRef: toAgentRef("team") },
    });
    changeRunState(db, run.id, { to: "ended", agentResult: "reported-failure", prState: "none" });
    expect(continueRunBlock(db, run.id)).toBe("worktree-settled");
  });
});

describe("Workspace 스웜 설정", () => {
  it("기본값은 4·8·4시간·30분이고 바꾼 값을 저장한다", () => {
    expect(getWorkspaceSwarmLimits(db, workspaceId)).toEqual(DEFAULT_SWARM_LIMITS);
    const limits = { maxAgents: 2, maxTotal: 3, hours: null, idleMinutes: 10 };
    expect(saveWorkspaceSwarmLimits(db, { id: workspaceId, limits })).toEqual({ ok: true });
    expect(getWorkspaceSwarmLimits(db, workspaceId)).toEqual(limits);
  });

  it("0 이하이거나 동시가 총보다 크면 저장하지 않는다", () => {
    for (const change of [{ maxAgents: 0 }, { hours: -1 }, { maxAgents: 9 }]) {
      const limits = { ...DEFAULT_SWARM_LIMITS, ...change };
      expect(saveWorkspaceSwarmLimits(db, { id: workspaceId, limits }).ok).toBe(false);
    }
    expect(getWorkspaceSwarmLimits(db, workspaceId)).toEqual(DEFAULT_SWARM_LIMITS);
  });

  it("스웜 라벨을 Auto-assign Label과 따로 저장한다", () => {
    expect(getSwarmLabel(db, workspaceId, connection)).toBeNull();
    saveSwarmLabel(db, { workspaceId, connection, labelId: toLabelId("label-swarm") });
    expect(getSwarmLabel(db, workspaceId, connection)).toBe("label-swarm");
    expect(getAutoAssignLabel(db, workspaceId, connection)).toBeNull();
  });
});

describe("러너의 swarmpost 점검", () => {
  it("점검 결과를 저장하고 배정이 그 결과를 본다", () => {
    const runnerId = readyRunner("runner-a", 5);
    expect(listRunners(db)[0]?.teamRunner).toEqual({
      checkedAt: new Date(1000),
      check: { kind: "ready", version: "0.3.1", path: "/opt/bin/swarmpost" },
    });
    expect(listRunnerSnapshots(db)[0]?.teamRunnerReady).toBe(true);
    recordTeamRunnerCheck(db, {
      runnerId,
      checkedAt: new Date(2000),
      check: { kind: "not-installed", homebrew: true },
    });
    expect(listRunnerSnapshots(db)[0]?.teamRunnerReady).toBe(false);
    const needsNode: TeamRunnerCheck = {
      kind: "needs-node",
      minimumMajor: 24,
      found: "v22.1.0",
      path: "/opt/bin/swarmpost",
    };
    recordTeamRunnerCheck(db, { runnerId, checkedAt: new Date(3000), check: needsNode });
    expect(listRunners(db)[0]?.teamRunner?.check).toEqual(needsNode);
    expect(listRunnerSnapshots(db)[0]?.teamRunnerReady).toBe(false);
  });

  it("경로를 적기 전 버전이 남긴 점검 결과도 읽는다", () => {
    const runnerId = readyRunner("runner-a", 5);
    const stored = (teamRunner: string) => {
      db.update(runners).set({ teamRunner }).where(eq(runners.id, runnerId)).run();
      return listRunners(db)[0]?.teamRunner?.check;
    };
    expect(stored('{"kind":"ready","version":"0.1.0"}')).toEqual({
      kind: "ready",
      version: "0.1.0",
      path: null,
    });
    expect(stored('{"kind":"not-installed"}')).toEqual({ kind: "not-installed", homebrew: false });
  });
});
