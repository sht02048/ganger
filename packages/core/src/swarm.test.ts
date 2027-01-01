import { describe, expect, it } from "vitest";
import { pickTeamRunner, remainingCapacity, startLabelOf } from "./assignment.js";
import type { RunnerSnapshot } from "./assignment.js";
import {
  toAgentId,
  toLabelId,
  toRunId,
  toRunnerId,
  toRunnerProjectId,
  toTicketKey,
} from "./ids.js";
import { planQueue } from "./queue.js";
import type { QueuedRun } from "./queue.js";
import {
  DEFAULT_SWARM_LIMITS,
  checkSwarmLimits,
  composeSwarmSpec,
  swarmLabelIn,
  swarmSlots,
  swarmTeamName,
} from "./swarm.js";

const app = toRunnerProjectId("github:acme/app");
const r1 = toRunnerId("r1");
const r2 = toRunnerId("r2");
const slots = swarmSlots(DEFAULT_SWARM_LIMITS);

function runner(overrides: Partial<RunnerSnapshot> = {}): RunnerSnapshot {
  return {
    id: r1,
    online: true,
    assignmentBlocked: false,
    capacity: 5,
    projects: [app],
    usageLimits: [],
    teamRunnerReady: true,
    ...overrides,
  };
}

let minute = 0;
function queued(id: string, overrides: Partial<QueuedRun> = {}): QueuedRun {
  minute += 1;
  return {
    id: toRunId(id),
    project: app,
    agent: toAgentId("claude"),
    runnerId: null,
    unstartable: false,
    assignedAt: new Date(minute * 60_000),
    ...overrides,
  };
}

describe("스웜 팀 런의 자리", () => {
  it("동시 에이전트 4명 팀은 자리 5개를 차지해 자리 5인 러너에 남은 자리가 없다", () => {
    const placed = [{ runnerId: r1, state: "running" as const, slots }];
    expect(slots).toBe(5);
    expect(remainingCapacity(runner(), placed)).toBe(0);
    expect(remainingCapacity(runner({ capacity: 6 }), placed)).toBe(1);
  });

  it("자리 4인 러너에는 배정하지 않고, 그 러너로 가는 다른 런도 막지 않는다", () => {
    const team = queued("team", { teamSlots: slots });
    const agent = queued("agent");
    const plan = planQueue({
      queued: [team, agent],
      runners: [runner({ capacity: 4 })],
      runs: [],
    });
    expect(plan.unplaced).toEqual([{ runId: team.id, reason: "team-capacity-short" }]);
    expect(plan.start).toEqual([{ runId: agent.id, runnerId: r1 }]);
  });

  it("남은 자리가 모자라면 배정하지 않고, 뒤에 온 런이 그 러너의 자리를 먼저 가져가지 않는다", () => {
    const team = queued("team", { teamSlots: slots });
    const agent = queued("agent");
    const plan = planQueue({
      queued: [team, agent],
      runners: [runner()],
      runs: [{ runnerId: r1, state: "running" }],
    });
    expect(plan.unplaced).toEqual([{ runId: team.id, reason: "team-slots-short" }]);
    expect(plan.assigned.map((choice) => choice.runId)).toEqual([agent.id]);
    expect(plan.start).toEqual([]);
  });

  it("자리가 충분한 러너에 배정하고 시작한다", () => {
    const team = queued("team", { teamSlots: slots });
    const plan = planQueue({
      queued: [team],
      runners: [runner(), runner({ id: r2, capacity: 8 })],
      runs: [{ runnerId: r1, state: "running" }],
    });
    expect(plan.assigned).toEqual([{ runId: team.id, runnerId: r2 }]);
    expect(plan.start).toEqual([{ runId: team.id, runnerId: r2 }]);
  });
});

describe("팀 러너가 없는 러너", () => {
  it("스웜 팀 런은 가지 않고 에이전트 런은 간다", () => {
    const team = queued("team", { teamSlots: slots });
    const agent = queued("agent");
    const plan = planQueue({
      queued: [team, agent],
      runners: [runner({ teamRunnerReady: false })],
      runs: [],
    });
    expect(plan.unplaced).toEqual([{ runId: team.id, reason: "team-runner-missing" }]);
    expect(plan.start).toEqual([{ runId: agent.id, runnerId: r1 }]);
  });

  it("아직 확인하지 않은 러너도 고르지 않는다", () => {
    const { teamRunnerReady: _, ...unchecked } = runner();
    expect(pickTeamRunner({ project: app, slots, runners: [unchecked], runs: [] })).toBeNull();
  });
});

describe("시작 라벨", () => {
  const auto = toLabelId("label-auto");
  const swarm = toLabelId("label-swarm");

  it("스웜 라벨이 Auto-assign Label보다 먼저다", () => {
    const labels = { autoAssignLabelId: auto, swarmLabelId: swarm };
    expect(startLabelOf({ labelIds: [auto, swarm], ...labels })).toEqual({
      kind: "swarm",
      labelId: swarm,
    });
    expect(startLabelOf({ labelIds: [auto], ...labels })?.kind).toBe("agent");
    expect(startLabelOf({ labelIds: [], ...labels })).toBeNull();
    expect(
      startLabelOf({ labelIds: [swarm], autoAssignLabelId: auto, swarmLabelId: null }),
    ).toBeNull();
  });

  it("라벨 목록에서 이름이 swarm인 라벨을 찾는다", () => {
    expect(
      swarmLabelIn([
        { id: auto, name: "ganger" },
        { id: swarm, name: "Swarm" },
      ]),
    ).toBe(swarm);
    expect(swarmLabelIn([{ id: auto, name: "ganger" }])).toBeNull();
  });
});

describe("팀 한도", () => {
  it.each([
    [{}, null],
    [{ hours: null }, null],
    [{ maxAgents: 8 }, null],
    [{ maxAgents: 0 }, "max-agents-invalid"],
    [{ maxTotal: -1 }, "max-total-invalid"],
    [{ hours: 0 }, "hours-invalid"],
    [{ idleMinutes: 0 }, "idle-minutes-invalid"],
    [{ maxAgents: 9 }, "max-agents-over-total"],
  ])("%o → %s", (change, problem) => {
    expect(checkSwarmLimits({ ...DEFAULT_SWARM_LIMITS, ...change })).toBe(problem);
  });
});

describe("팀 이름", () => {
  const runId = toRunId("0A1b2c3d-1111-2222-3333-444455556666");

  it("티켓 키 소문자와 런 id 앞 8자로 만든다", () => {
    expect(swarmTeamName(toTicketKey("ENG-12"), runId)).toBe("eng-12-0a1b2c3d");
  });

  it("긴 키와 쓸 수 없는 글자도 64자 안의 소문자·숫자·-로 만든다", () => {
    expect(swarmTeamName(toTicketKey(`A_b ${"x".repeat(100)}`), runId)).toMatch(
      /^a-b-x+-0a1b2c3d$/u,
    );
    expect(swarmTeamName(toTicketKey("X".repeat(100)), runId)).toHaveLength(64);
  });
});

describe("팀 스펙", () => {
  it("앞 지시, 제목, 본문만 담는다", () => {
    expect(
      composeSwarmSpec({ before: "Read the rules.", ticket: { title: "Fix it", body: "Details" } }),
    ).toBe("Read the rules.\n\nFix it\n\nDetails\n");
  });
});
