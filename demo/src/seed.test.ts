import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  DEFAULT_SWARM_LIMITS,
  highestUsage,
  summarizeRunOutcome,
  toAgentId,
  toTicketKey,
} from "@ganger/core";
import type { RunnerId } from "@ganger/core";
import {
  SecretBox,
  answerRunQuestion,
  assignRun,
  getAutoAssignLabel,
  getInstallSettings,
  getMapping,
  getRun,
  getRunWithRecords,
  listCodeHostConnections,
  listTrackerConnections,
  listWorkspaceTrackerProjects,
  listWorkspaces,
  listRunPermissionWaits,
  listRunQuestions,
  listRunnerSnapshots,
  listRunners,
  listRunPlacements,
  listRuns,
  listRunsWithRecords,
  migrate,
  openDatabase,
  requestRunControl,
  saveRunnerCapacity,
} from "@ganger/db";
import type { Database } from "@ganger/db";
import { ASK_GUIDE } from "@ganger/runner-orca/agent-brief";
import { createWorker } from "@ganger/worker";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { RUNNER_PROJECTS } from "./fixtures.js";
import { hydrateWorld } from "./hydrate.js";
import { loadV1Runners } from "@ganger/app/devices/runners";
import { loadHomePage } from "@ganger/app/home/load";
import { readQuestion } from "@ganger/app/question";
import { DemoLife, DEMO_AGENT_QUESTIONS } from "./life.js";
import { DEMO_STRUCTURED_QUESTION, HISTORY_DAYS, seedDemo } from "./seed.js";
import { DEMO_WORKSPACE_BRIEF } from "./values.js";
import { DemoWorld } from "./world.js";

const now = new Date();
const SIMULATED_STEP_MS = 5_000;
const SIMULATED_STEPS = 120;
const box = new SecretBox(new Uint8Array(32).fill(5));

let dir: string;
let dbPath: string;
let db: Database;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "ganger-dev-seed-"));
  dbPath = join(dir, "ganger.db");
  db = openDatabase(dbPath);
  migrate(db);
});

afterEach(() => {
  db.$client.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("seedDemo", () => {
  it("온보딩을 마친 설치를 만든다", async () => {
    await seedDemo(db, box, new DemoWorld(() => now), now);
    expect(listTrackerConnections(db, box)).toHaveLength(2);
    expect(listCodeHostConnections(db, box)).toHaveLength(1);
    expect(listWorkspaces(db)).toHaveLength(2);
    expect(getInstallSettings(db)).toMatchObject({
      webAddress: "https://orchestrator.example.ts.net",
      webhookAddress: "https://hooks.example.com",
    });
    for (const project of listWorkspaceTrackerProjects(db)) {
      expect(getMapping(db, project.connection, project.projectId)).not.toBeNull();
      expect(project.inProgressStateId).not.toBeNull();
      expect(getAutoAssignLabel(db, project.workspaceId, project.connection)).not.toBeNull();
    }
  });

  it("첫 Workspace에 앞뒤 지시 예시를 두고, 시작한 런에는 받은 지시서를 남긴다 (0146)", async () => {
    await seedDemo(db, box, new DemoWorld(() => now), now);
    const [first, second] = listWorkspaces(db);
    expect(first?.brief).toEqual(DEMO_WORKSPACE_BRIEF);
    expect(second?.brief).toEqual({ before: "", after: "" });
    const withRecords = listRunsWithRecords(db);
    const started = withRecords.filter(({ run }) => run.state !== "queued");
    expect(started.length).toBeGreaterThan(0);
    for (const { records } of started) expect(records.agentBrief).toContain(ASK_GUIDE);
    const inFirst = started.filter(({ run }) => run.workspaceId === first?.id);
    expect(inFirst.length).toBeGreaterThan(0);
    expect(
      inFirst.every(({ records }) => records.agentBrief?.startsWith(DEMO_WORKSPACE_BRIEF.before)),
    ).toBe(true);
  });

  it("런의 모든 상태와 요약 결과 셋, 질문·권한 대기, 남긴 워크트리를 만든다", async () => {
    const seeded = await seedDemo(db, box, new DemoWorld(() => now), now);
    const runs = listRuns(db);
    expect(new Set(runs.map((run) => run.state))).toEqual(
      new Set(["queued", "running", "waiting-for-input", "paused", "disconnected", "ended"]),
    );
    const outcomes = new Set(
      runs.flatMap((run) => (run.state === "ended" ? [summarizeRunOutcome(run).outcome] : [])),
    );
    expect(outcomes).toEqual(new Set(["succeeded", "failed", "canceled"]));
    const kept = listRunsWithRecords(db, { states: ["ended"] }).filter(
      ({ run, records }) =>
        run.state === "ended" &&
        records.worktreeRemovedAt === null &&
        (records.worktreeKept !== null || summarizeRunOutcome(run).worktree === "operator-decides"),
    );
    expect(kept.map(({ records }) => records.worktreeKept)).toEqual(
      expect.arrayContaining(["unpushed-commits", null]),
    );
    expect(kept).toHaveLength(2);
    const asked = listRunQuestions(db, seeded.question).filter((q) => q.answer === null);
    expect(asked).toHaveLength(1);
    const [seededQuestion] = asked;
    expect(seededQuestion?.body).toBe(DEMO_STRUCTURED_QUESTION.body);
    const read = readQuestion(seededQuestion?.body ?? "", seededQuestion?.options ?? []);
    expect(read.structure?.headline).toBe("헬스 체크 캐시를 SQLite에 둘까요, 메모리에 둘까요?");
    expect(read.choices.find((choice) => choice.recommended === true)?.answer).toBe(
      "SQLite (추천)",
    );
    expect(listRunPermissionWaits(db, seeded.permission)).toHaveLength(1);
    const active = new Set(runs.filter((r) => r.state !== "ended").map((r) => r.ticket.key));
    expect(runs.filter((r) => r.state === "ended" && active.has(r.ticket.key))).toEqual([]);
  });

  it("예시 데이터가 앞뒤가 맞는다: 보고·PR·시각·제목, 자리를 넘긴 러너는 그대로(D27·D28·L30·L19)", async () => {
    await seedDemo(db, box, new DemoWorld(() => now), now);
    const seeded = listRunsWithRecords(db);

    const failedReports = seeded.flatMap(({ run, records }) =>
      run.state === "ended" && run.agentResult === "reported-failure" ? [records.reportBody] : [],
    );
    expect(failedReports.length).toBeGreaterThan(0);
    for (const body of failedReports) expect(body).toMatch(/^Failed\b/);

    const mentionsPr = /pull request|\bPR\b/i;
    const prMismatch = seeded.flatMap(({ run, records }) => {
      const texts = [records.reportBody ?? "", ...listRunQuestions(db, run.id).map((q) => q.body)];
      const pr = records.pullRequest;
      return texts.flatMap((text) => {
        if (pr === null) return mentionsPr.test(text) ? [`${run.ticket.key}: ${text}`] : [];
        return [...text.matchAll(/#\d+/g)]
          .filter(([mentioned]) => mentioned !== pr.displayId)
          .map(([mentioned]) => `${run.ticket.key}: ${mentioned}`);
      });
    });
    expect(prMismatch).toEqual([]);

    const nowMs = now.getTime();
    const inFuture = seeded.flatMap(({ run }) => {
      const times: Array<Date | null> = [run.assignedAt];
      if (run.state !== "queued") times.push(run.startedAt);
      if (run.state === "ended") times.push(run.endedAt);
      return times.some((at) => at !== null && at.getTime() > nowMs) ? [run.ticket.key] : [];
    });
    expect(inFuture).toEqual([]);

    const untitled = seeded.flatMap(({ run }) =>
      (run.ticketTitle?.trim() ?? "") === "" ? [run.ticket.key] : [],
    );
    expect(untitled).toEqual([]);

    const busy = (runnerId: RunnerId | undefined) =>
      seeded.filter(
        ({ run }) => run.state !== "ended" && run.state !== "queued" && run.runnerId === runnerId,
      ).length;
    const [runnerA] = listRunners(db);
    expect(runnerA?.name).toBe("runner-a");
    expect(busy(runnerA?.id)).toBeGreaterThan(runnerA?.capacity ?? Infinity);
  });

  it("지난 2주에 걸친 끝난 런을 만든다", async () => {
    await seedDemo(db, box, new DemoWorld(() => now), now);
    const ended = listRuns(db, { states: ["ended"] });
    expect(ended.length).toBeGreaterThan(40);
    const days = new Set(ended.map((run) => run.assignedAt.toISOString().slice(0, 10)));
    expect(days.size).toBeGreaterThanOrEqual(HISTORY_DAYS - 1);
    expect(ended.every((run) => run.assignedAt.getTime() <= now.getTime())).toBe(true);
  });

  it("러너 넷: Online, 저장소 하나의 push 실패, Offline, 스웜 팀이 도는 Online", async () => {
    await seedDemo(db, box, new DemoWorld(() => now), now);
    const runners = listRunners(db).map((r) => [r.name, r.online, r.assignmentBlocked]);
    expect(runners).toEqual([
      ["runner-a", true, false],
      ["runner-b", true, false],
      ["runner-c", false, false],
      ["runner-d", true, false],
    ]);
    const blocked = listRunnerSnapshots(db, now).map((r) => r.blockedProjects);
    expect(blocked).toEqual([[], [RUNNER_PROJECTS.at(-1)?.id], [], []]);
  });

  it("러너마다 공급자 사용량: 정상, 90% 이상과 100%, 로그인 안 함·쓰지 않음", async () => {
    await seedDemo(db, box, new DemoWorld(() => now), now);
    const highest = listRunners(db).map((r) => {
      const reading = r.providerUsage?.reading;
      if (reading?.kind !== "read") return [r.name, null, []];
      const top = highestUsage(reading.providers);
      return [
        r.name,
        top === null ? null : top.window.usedPercent,
        [...new Set(reading.providers.map((p) => p.status))],
      ];
    });
    expect(highest).toEqual([
      ["runner-a", 72, ["ok", "signed-out", "unavailable"]],
      ["runner-b", 100, ["ok", "signed-out", "unavailable"]],
      ["runner-c", 54, ["ok"]],
      ["runner-d", 72, ["ok", "signed-out", "unavailable"]],
    ]);
    const weekly = listRunners(db)[1]?.providerUsage?.reading;
    expect(
      weekly?.kind === "read" &&
        weekly.providers[0]?.windows.some((w) => w.kind === "weekly" && w.usedPercent >= 90),
    ).toBe(true);
  });

  it("가짜 세계를 DB 에서 되살리면 worker 한 바퀴 뒤에도 진행 중인 런이 그대로다", async () => {
    const world = new DemoWorld(() => now);
    await seedDemo(db, box, world, now);
    const before = listRuns(db)
      .filter((run) => run.state !== "ended" && run.state !== "queued")
      .map((run) => [run.ticket.key, run.state]);

    const fresh = new DemoWorld(() => now);
    hydrateWorld(db, fresh);
    const worker = createWorker({ dbPath, registry: fresh.registry(), secretBox: box });
    try {
      await worker.tick();
    } finally {
      await worker.close();
    }
    const after = listRuns(db)
      .filter((run) => before.some(([key]) => key === run.ticket.key) && run.state !== "ended")
      .map((run) => [run.ticket.key, run.state]);
    expect(after).toEqual(before);
  });
});

describe("데모 스웜 팀 런(MIN-261)", () => {
  const usedSlotsOnScreens = () => ({
    home: new Map(
      loadHomePage(db, undefined, now, "UTC").runners.list.map((runner) => [
        runner.id,
        runner.used,
      ]),
    ),
    runners: new Map(loadV1Runners(db, now).runners.map((runner) => [runner.id, runner.used])),
  });

  it("스웜 팀 네 상황을 모두 심어 데모에서 바로 보인다", async () => {
    const world = new DemoWorld(() => now);
    await seedDemo(db, box, world, now);
    hydrateWorld(db, world);
    const teams = listRuns(db).filter((run) => run.swarm !== null);
    expect(Object.fromEntries(teams.map((run) => [run.ticket.key, run.state]))).toEqual({
      "ACME-36": "running",
      "ACME-37": "running",
      "ACME-38": "running",
      "ACME-39": "ended",
    });
    const read = new Map(
      teams.map((run) => [run.ticket.key, getRunWithRecords(db, run.id)?.records.team?.status]),
    );
    expect(read.get(toTicketKey("ACME-36"))?.state).toBe("working");
    expect(read.get(toTicketKey("ACME-37"))?.state).toBe("idle");
    expect(read.get(toTicketKey("ACME-38"))?.agents.map(({ state }) => state)).toContain("dead");
    expect(read.get(toTicketKey("ACME-39"))?.state).toBe("finished");
  });

  it("스웜 런은 가짜 swarmpost 팀으로 시작하고, 개발 서버를 다시 켜도 팀이 남는다", async () => {
    const world = new DemoWorld(() => now);
    await seedDemo(db, box, world, now);
    hydrateWorld(db, world);
    for (const runner of listRunners(db)) saveRunnerCapacity(db, runner.id, 20);
    const source = listRuns(db).find((run) => run.state === "ended");
    if (source === undefined) throw new Error("no ended demo run");
    const assigned = assignRun(db, {
      ticket: source.ticket,
      ticketTitle: source.ticketTitle ?? "",
      trackerProject: source.trackerProject,
      runnerProject: source.runnerProject,
      agent: toAgentId("swarmpost"),
      swarmLimits: DEFAULT_SWARM_LIMITS,
      now,
    });
    if (!assigned.ok) throw new Error(assigned.reason);
    const before = usedSlotsOnScreens();
    const teamsIn = (from: DemoWorld) =>
      [...from.teamRunners.values()].flatMap((teamRunner) => [...teamRunner.teams.keys()]);
    const seeded = teamsIn(world);
    expect(seeded).toHaveLength(4);
    const worker = createWorker({ dbPath, registry: world.registry(), secretBox: box });
    try {
      await worker.tick();
      await worker.tick();
    } finally {
      await worker.close();
    }
    const run = getRun(db, assigned.run.id);
    expect(run?.state).toBe("running");
    const runnerId = run?.runnerId ?? "";
    const startedThere = listRunPlacements(db).filter(
      (placed) => placed.runnerId === runnerId && placed.state !== "queued",
    );
    const expected = startedThere.reduce((sum, placed) => sum + (placed.slots ?? 1), 0);
    const after = usedSlotsOnScreens();
    expect(after.home.get(runnerId)).toBe(expected);
    expect(after.runners.get(runnerId)).toBe(expected);
    expect(expected - (before.home.get(runnerId) ?? 0)).toBeGreaterThanOrEqual(5);
    const teamName = run?.swarm?.teamName;
    if (teamName === undefined) throw new Error("no team");
    expect(teamsIn(world)).toEqual(expect.arrayContaining([...seeded, teamName]));
    const restarted = new DemoWorld(() => now);
    hydrateWorld(db, restarted);
    expect(teamsIn(restarted)).toEqual(expect.arrayContaining([...seeded, teamName]));
  });
});

describe("데모 끝난 런의 앞뒤(GAN-140 M8)", () => {
  it("Failed 런은 PR이 합쳐졌다고 보이지 않는다", async () => {
    await seedDemo(db, box, new DemoWorld(() => now), now);
    const failedMerged = listRunsWithRecords(db, { states: ["ended"] }).flatMap(
      ({ run, records }) =>
        run.state === "ended" &&
        summarizeRunOutcome(run).outcome === "failed" &&
        (run.prState === "merged" || records.laterPrState?.state === "merged")
          ? [run.ticket.key]
          : [],
    );
    expect(failedMerged).toEqual([]);
  });

  it("보고 없이 멈춤 런의 터미널 끝부분은 실패 원인이 보이는 줄이다", async () => {
    await seedDemo(db, box, new DemoWorld(() => now), now);
    const tails = listRunsWithRecords(db, { states: ["ended"] }).flatMap(({ run, records }) =>
      run.state === "ended" && run.agentResult === "ended-without-report"
        ? [records.lastLog ?? []]
        : [],
    );
    expect(tails.length).toBeGreaterThan(0);
    for (const tail of tails) {
      expect(tail.at(-1)).toMatch(/error|exited|failed/i);
      expect(tail.filter((line) => /passed|^done$/i.test(line))).toEqual([]);
    }
  });

  it("시뮬레이터에서 답·확인·재개를 받은 런은 Succeeded로 끝나고 PR이 있다", async () => {
    let clock = now.getTime();
    const tick = () => new Date(clock);
    await seedDemo(db, box, new DemoWorld(tick), tick());
    const world = new DemoWorld(tick);
    hydrateWorld(db, world);
    const life = new DemoLife({ db, secretBox: box, world, now: tick });
    const runOf = (key: string) => {
      const run = listRuns(db).findLast((candidate) => candidate.ticket.key === key);
      if (run === undefined) throw new Error(`no run for ${key}`);
      return run;
    };
    const questionOf = (key: string) => {
      const question = listRunQuestions(db, runOf(key).id)[0];
      if (question === undefined) throw new Error(`no question for ${key}`);
      return question;
    };
    const answered = [
      answerRunQuestion(
        db,
        { runId: runOf("ACME-2").id, questionId: questionOf("ACME-2").id, answer: "SQLite (추천)" },
        tick(),
      ),
      answerRunQuestion(
        db,
        {
          runId: runOf("ACME-27").id,
          questionId: questionOf("ACME-27").id,
          answer: "확인했어요",
          kind: "human-check",
        },
        tick(),
      ),
      requestRunControl(db, runOf("ACME-24").id, "resume", tick()),
    ];
    expect(answered.map((result) => result.ok)).toEqual([true, true, true]);

    const worker = createWorker({ dbPath, registry: world.registry(), secretBox: box, now: tick });
    try {
      for (let step = 0; step < SIMULATED_STEPS; step += 1) {
        clock += SIMULATED_STEP_MS;
        await worker.tick();
        life.tick();
      }
    } finally {
      await worker.close();
    }

    const endings = ["ACME-2", "ACME-27", "ACME-24"].map((key) => {
      const run = runOf(key);
      return [
        key,
        run.state === "ended" ? summarizeRunOutcome(run).outcome : run.state,
        run.state === "ended" ? run.prState !== "none" : false,
      ];
    });
    expect(endings).toEqual([
      ["ACME-2", "succeeded", true],
      ["ACME-27", "succeeded", true],
      ["ACME-24", "succeeded", true],
    ]);
  }, 60_000);
});

describe("데모 가짜 에이전트 질문", () => {
  it("구조 질문(추천 포함)이 하나 이상 있고 readQuestion이 구조 질문으로 읽는다", () => {
    const structured = DEMO_AGENT_QUESTIONS.filter(
      (question) => readQuestion(question.body, question.options).structure !== undefined,
    );
    expect(structured.length).toBeGreaterThan(0);
    expect(
      structured.some((question) =>
        readQuestion(question.body, question.options).choices.some(
          (choice) => choice.recommended === true,
        ),
      ),
    ).toBe(true);
  });
});
