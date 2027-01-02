import {
  CPU_HIGH_AFTER_MS,
  DEFAULT_SWARM_LIMITS,
  EMPTY_WORKSPACE_BRIEF,
  composeAgentBrief,
  isAssignmentBlocked,
  ticketBriefText,
  summarizeRunOutcome,
  teamPullRequestUrls,
  teamStatusSummary,
  toAgentId,
  toAgentRef,
  toCommentId,
  toPermissionRequestId,
  toPullRequestId,
  toQuestionId,
  toTicketKey,
  toWorktreeRef,
} from "@ganger/core";
import type {
  AgentId,
  AgentResult,
  PrState,
  PullRequestCheck,
  PullRequestMergeInfo,
  PullRequestSignals,
  RunId,
  RunnerId,
  TicketKey,
  WorktreeKeptReason,
} from "@ganger/core";
import { fakeTeamSituation } from "@ganger/core/testing";
import type { FakeTeamSituation } from "@ganger/core/testing";
import {
  addRunPullRequests,
  assignRun,
  changeRunState,
  getRun,
  getWorkspaceBrief,
  inTransaction,
  recordPermissionWaits,
  recordProviderUsage,
  recordGhAccounts,
  recordRunnerLoad,
  recordRunQuestions,
  recordRunnerCheck,
  recordRunPullRequestRead,
  recordStartRequested,
  recordTeamRunnerCheck,
  recordTeamStatus,
  recordWebhookAccepted,
  recordWebhookBadSignature,
  saveAutoAssignLabel,
  saveCheckedWebhookAddress,
  saveCodeHostConnection,
  saveInstallAddresses,
  replaceMapping,
  saveMapping,
  saveRunner,
  saveTrackerConnection,
  saveWorkspace,
  saveWorkspaceBrief,
  saveWorkspaceTrackerProject,
  setQueuedRunRunner,
  toCodeHostConnectionId,
  updateRunRecords,
} from "@ganger/db";
import type { Database, SecretBox } from "@ganger/db";
import { ASK_GUIDE } from "@ganger/runner-orca/agent-brief";
import {
  RUNNER_PROJECTS,
  agent,
  apiRepoLabel,
  autoAssignLabel,
  demoTicketBody,
  inProgressState,
  providerUsageFor,
  ghAccountsFor,
  runnerLoadFor,
  runnerProjectId,
  seededConnections,
  seededRunners,
  trackerProjectId,
} from "./fixtures.js";
import {
  DEMO_VANISHED_LOG,
  DEMO_WEBHOOK_ADDRESS,
  DEMO_WEB_ADDRESS,
  DEMO_WORKSPACE_BRIEF,
  PREFILL,
} from "./values.js";
import { CODE_HOST_KIND, RUNNER_KIND, TRACKER_KIND } from "./world.js";
import type { DemoWorld } from "./world.js";

export const DEMO_STRUCTURED_QUESTION = {
  body: [
    "헬스 체크 캐시를 SQLite에 둘까요, 메모리에 둘까요?",
    "",
    "Why:",
    "- 헬스 체크가 틱마다 같은 조회를 3번 돌려요",
    "- 티켓은 캐시를 어디에 둘지 정하지 않았어요",
    "",
    "Effects:",
    "- SQLite: 다시 켜도 남아요 / 마이그레이션이 하나 늘어요",
    "- 메모리: 바로 끝나요 / 다시 켜면 비어요",
    "",
    "Refs: https://github.com/acme/widgets/pull/412, packages/db/src/cache.ts, ADR 0004",
  ].join("\n"),
  options: ["SQLite (추천)", "메모리"],
};
const HOUR = 3_600_000;
const MINUTE = 60_000;
const OFFLINE_FOR_MINUTES = 47;
const USAGE_READ_MINUTES_AGO = 2;
const DAY = 24 * HOUR;
export const HISTORY_DAYS = 14;

export interface SeededRuns {
  queued: RunId[];
  running: RunId[];
  question: RunId;
  permission: RunId;
  paused: RunId;
  pausedOnRunner: RunId;
  pausedUnreported: RunId;
  disconnected: RunId;
}

export async function seedDemo(
  db: Database,
  box: SecretBox,
  world: DemoWorld,
  now: Date,
): Promise<SeededRuns> {
  const checks = await Promise.all(
    seededRunners.map(async (runner) => {
      const fake = world.runner(runner.sshTarget);
      const health = await fake.checkHealth();
      return {
        runner,
        health,
        projects: health.online ? await fake.listProjects() : null,
        team: health.online ? await world.teamRunner(runner.sshTarget).check() : null,
      };
    }),
  );
  return inTransaction(db, () => {
    seedSettings(db, box, now);
    for (const runner of seededRunners) {
      recordRunnerCheck(db, {
        runnerId: runner.id,
        online: true,
        checkedAt: now,
        error: null,
        projects: RUNNER_PROJECTS,
        assignmentBlocked: false,
      });
    }
    seedHistory(db, now);
    const active = seedActive(db, now);
    for (const { runner, health, projects, team } of checks) {
      if (!health.online) {
        recordRunnerCheck(db, {
          runnerId: runner.id,
          online: false,
          checkedAt: new Date(now.getTime() - OFFLINE_FOR_MINUTES * MINUTE),
          error: health.error,
          projects: null,
          assignmentBlocked: null,
        });
      }
      recordRunnerCheck(db, {
        runnerId: runner.id,
        online: health.online,
        checkedAt: now,
        error: health.error,
        projects: projects === null ? null : [...projects],
        assignmentBlocked: isAssignmentBlocked(health),
        prerequisites: health.prerequisites,
      });
      if (team !== null) {
        recordTeamRunnerCheck(db, { runnerId: runner.id, checkedAt: now, check: team });
      }
      const readAt = new Date(
        now.getTime() - (health.online ? USAGE_READ_MINUTES_AGO : OFFLINE_FOR_MINUTES) * MINUTE,
      );
      recordProviderUsage(db, {
        runnerId: runner.id,
        readAt,
        reading: providerUsageFor(runner.sshTarget, readAt),
      });
      const load = runnerLoadFor(runner.sshTarget);
      recordRunnerLoad(db, {
        runnerId: runner.id,
        readAt: new Date(readAt.getTime() - CPU_HIGH_AFTER_MS - MINUTE),
        reading: load,
      });
      recordRunnerLoad(db, { runnerId: runner.id, readAt, reading: load });
      recordGhAccounts(db, {
        runnerId: runner.id,
        readAt,
        reading: ghAccountsFor(runner.sshTarget),
      });
    }
    return active;
  });
}

const MINUTE_MS = 60_000;

function seedWebhookReceipts(db: Database, now: Date): void {
  const [receiving, rejected] = seededConnections;
  const ago = (minutes: number) => new Date(now.getTime() - minutes * MINUTE_MS);
  if (receiving !== undefined) recordWebhookAccepted(db, receiving.id, ago(3));
  if (rejected !== undefined) {
    recordWebhookAccepted(db, rejected.id, ago(26 * 60));
    for (const minutes of [180, 95, 40, 12])
      recordWebhookBadSignature(db, rejected.id, ago(minutes));
  }
}

function seedSettings(db: Database, box: SecretBox, now: Date): void {
  saveInstallAddresses(
    db,
    { webAddress: DEMO_WEB_ADDRESS, webhookAddress: DEMO_WEBHOOK_ADDRESS },
    now,
  );
  saveCheckedWebhookAddress(db, DEMO_WEBHOOK_ADDRESS, now);
  for (const connection of seededConnections) {
    saveTrackerConnection(
      db,
      box,
      {
        id: connection.id,
        kind: TRACKER_KIND,
        name: connection.spec.name,
        config: {
          lastCheck: {
            result: connection === seededConnections[0] ? "ok" : "network",
            at: new Date(now.getTime() - 3 * 60_000).toISOString(),
          },
        },
        secrets: {
          apiKey: connection.apiKey,
          apiKeySavedAt: new Date(now.getTime() - 10 * 24 * 60 * 60_000).toISOString(),
          webhookSecret: connection.webhookSecret,
        },
      },
      now,
    );
    saveWorkspace(db, { id: connection.workspaceId, name: connection.spec.name }, now);
    if (connection === seededConnections[0]) {
      saveWorkspaceBrief(db, { id: connection.workspaceId, brief: DEMO_WORKSPACE_BRIEF }, now);
    }
    for (const project of connection.spec.projects) {
      saveWorkspaceTrackerProject(db, {
        workspaceId: connection.workspaceId,
        connection: connection.id,
        projectId: trackerProjectId(project),
        name: project.name,
        inProgressStateId: inProgressState,
      });
      saveMapping(db, {
        connection: connection.id,
        trackerProject: trackerProjectId(project),
        runnerProject: runnerProjectId(project),
        agent,
        model: project.repo.endsWith("api") ? "sonnet" : "opus",
      });
    }
    const [first, second] = connection.spec.projects;
    if (first !== undefined && second !== undefined) {
      replaceMapping(db, {
        connection: connection.id,
        trackerProject: trackerProjectId(first),
        agent,
        model: "opus",
        repos: [
          { project: runnerProjectId(first), isDefault: true, labelId: null },
          { project: runnerProjectId(second), isDefault: false, labelId: apiRepoLabel },
        ],
      });
    }
    saveAutoAssignLabel(db, {
      workspaceId: connection.workspaceId,
      connection: connection.id,
      labelId: autoAssignLabel,
    });
  }
  seedWebhookReceipts(db, now);
  saveCodeHostConnection(
    db,
    box,
    {
      id: toCodeHostConnectionId(CODE_HOST_KIND),
      kind: CODE_HOST_KIND,
      name: CODE_HOST_KIND,
      config: {},
      secrets: { token: PREFILL["token"] ?? "github_pat_demo" },
    },
    now,
  );
  for (const runner of seededRunners) {
    saveRunner(
      db,
      {
        id: runner.id,
        kind: RUNNER_KIND,
        name: runner.name,
        config: { sshTarget: runner.sshTarget, orcaPath: "orca" },
        capacity: runner.capacity,
      },
      now,
    );
  }
}

interface Ticket {
  connection: (typeof seededConnections)[number];
  project: (typeof seededConnections)[number]["spec"]["projects"][number];
  key: TicketKey;
  title: string;
}

function ticket(prefix: string, n: number): Ticket {
  for (const connection of seededConnections) {
    if (connection.spec.keyPrefix !== prefix) continue;
    let index = n;
    for (const project of connection.spec.projects) {
      const title = project.titles[index - 1];
      if (title !== undefined) {
        return { connection, project, key: toTicketKey(`${prefix}-${n}`), title };
      }
      index -= project.titles.length;
    }
  }
  throw new Error(`no demo ticket ${prefix}-${n}`);
}

function assign(
  db: Database,
  t: Ticket,
  input: { at: Date; runnerId: RunnerId | null; agentId?: AgentId; swarm?: true },
): { id: RunId; worktreeName: string } {
  const result = assignRun(db, {
    ticket: { connection: t.connection.id, key: t.key },
    ticketTitle: t.title,
    trackerProject: trackerProjectId(t.project),
    runnerProject: runnerProjectId(t.project),
    agent: input.agentId ?? agent,
    ...(input.swarm === undefined ? {} : { swarmLimits: DEFAULT_SWARM_LIMITS }),
    model: t.project.repo.endsWith("api") ? "sonnet" : "opus",
    ...(input.runnerId === null ? {} : { runnerId: input.runnerId }),
    now: input.at,
  });
  if (!result.ok) throw new Error(`could not assign ${t.key}: ${result.reason}`);
  return { id: result.run.id, worktreeName: result.run.worktreeName };
}

function sentBrief(db: Database, runId: RunId): string {
  const run = getRun(db, runId);
  if (run === null) throw new Error(`demo seed run ${runId} is gone`);
  const title = run.ticketTitle ?? run.ticket.key;
  return composeAgentBrief({
    workspace: getWorkspaceBrief(db, run.workspaceId) ?? EMPTY_WORKSPACE_BRIEF,
    ticket: ticketBriefText({ title, body: demoTicketBody(title) }),
    protocol: ASK_GUIDE,
  });
}

function start(db: Database, runId: RunId, worktreeName: string, at: Date): void {
  recordStartRequested(db, runId, at, sentBrief(db, runId));
  ok(
    changeRunState(
      db,
      runId,
      {
        to: "running",
        started: {
          worktree: toWorktreeRef(`fake::/fake/${worktreeName}`),
          branch: `fake/${worktreeName}`,
          agentRef: toAgentRef(`fake-agent-${worktreeName}`),
        },
      },
      at,
    ),
  );
  updateRunRecords(db, runId, { trackerStateSetAt: at });
}

function ok(result: { ok: true } | { ok: false; error: unknown }): void {
  if (!result.ok) throw new Error(`demo seed state change failed: ${JSON.stringify(result.error)}`);
}

interface Ending {
  agentResult: AgentResult;
  prState: PrState;
  worktreeKept?: WorktreeKeptReason;
}

function reportBodyOf(ending: Ending): string | null {
  if (ending.agentResult === "reported-failure") {
    return "Failed: three API tests still fail after the change, so I stopped before pushing.";
  }
  if (ending.agentResult !== "reported-success") return null;
  return ending.prState === "none"
    ? "Done. The app already behaves as the ticket asks, so no code change was needed."
    : "Done. Opened a pull request with the change and tests.";
}

function end(
  db: Database,
  runId: RunId,
  input: { ending: Ending; at: Date; prNumber: number; repo: string },
): void {
  const { ending, at } = input;
  const reportBody = reportBodyOf(ending);
  ok(
    changeRunState(
      db,
      runId,
      {
        to: "ended",
        agentResult: ending.agentResult,
        prState: ending.prState,
        ...(reportBody === null ? {} : { reportBody }),
      },
      at,
    ),
  );
  updateRunRecords(db, runId, {
    trackerComment: { id: toCommentId(`demo-comment-${runId}`), at },
    worktreeRemovedAt:
      ending.worktreeKept === undefined &&
      summarizeRunOutcome({ ...ending, runnerUnreached: false }).worktree === "remove-now"
        ? at
        : null,
    worktreeKept: ending.worktreeKept ?? null,
    lastLog: lastLogOf(ending),
    ...(ending.prState === "none"
      ? {}
      : { pullRequest: pullRequestRecord({ ...input, prState: ending.prState }) }),
  });
}

function lastLogOf(ending: Ending): string[] {
  switch (ending.agentResult) {
    case "reported-success":
    case "reported-partial":
      return ["$ pnpm test", "✓ 42 tests passed", "$ git push", "done"];
    case "reported-failure":
      return [
        "$ pnpm test",
        "✗ 3 of 42 tests failed in src/api/projects.test.ts",
        "Stopped before pushing.",
      ];
    case "ended-without-report":
      return [...DEMO_VANISHED_LOG];
    case "timed-out":
    case "stopped-waiting-for-input":
    case "canceled":
    case "could-not-start":
    case "runner-disconnected":
    case "worktree-missing":
    case "team-stopped":
    case "team-failed":
      return ["$ pnpm test", "Running 42 tests…"];
  }
}

const DEMO_COMMIT_HEADLINES = [
  "Add retry around the payment request",
  "Cover the retry with tests",
  "Rename the client option to keep it consistent with the rest of the checkout module and the settings screen",
  "Fix lint",
  "Handle the timeout from the payment provider",
  "Address review comments",
  "Log the retry count",
];

const MANY_COMMITS_PR = 902;
const HUMAN_CHECK_PR = 571;

function pullRequestRecord(input: {
  prState: Exclude<PrState, "none">;
  prNumber: number;
  repo: string;
  at: Date;
}) {
  return {
    id: toPullRequestId(`pr-${input.prNumber}`),
    displayId: `#${input.prNumber}`,
    url: `https://code.example.com/${input.repo}/pull/${input.prNumber}`,
    ...demoChecks(input.prState, input.prNumber, {
      title: `Demo change for PR ${input.prNumber}`,
      baseBranch: "main",
      commits: demoCommits(input),
    }),
    checkedAt: input.at,
  };
}

function demoCommits(input: { at: Date; prNumber: number; repo: string }) {
  const count = input.prNumber === MANY_COMMITS_PR ? 28 : 2 + (input.prNumber % 4);
  return Array.from({ length: count }, (_, i) => {
    const oid = `${input.prNumber.toString(16)}${(count - i).toString(16).padStart(3, "0")}c0ffee5eed`;
    return {
      oid,
      url: `https://code.example.com/${input.repo}/commit/${oid}`,
      headline: DEMO_COMMIT_HEADLINES[i % DEMO_COMMIT_HEADLINES.length] ?? "Update",
      author: i % 3 === 2 ? "kim" : "ganger-agent",
      committedAt: new Date(input.at.getTime() - (i * 7 + 3) * 60_000).toISOString(),
    };
  });
}

function demoChecks(
  prState: Ending["prState"],
  prNumber: number,
  details: Pick<PullRequestSignals, "title" | "baseBranch" | "commits">,
) {
  const base = {
    ...details,
    headCommit: `demo-${prNumber}`,
    ciFailed: false,
    checkTotal: 6,
    failedCount: 0,
    failedChecks: [],
    checksTruncated: false,
    checks: demoCheckRuns(prNumber, new Set()),
  };
  if (prState !== "open") {
    return {
      ci: "success",
      signals: { ...base, open: false, conflict: null, behindBy: null },
    };
  }
  return prNumber === MANY_COMMITS_PR
    ? {
        ci: "failure",
        signals: {
          ...base,
          open: true,
          ciFailed: true,
          failedCount: 1,
          failedChecks: ["lint"],
          checks: demoCheckRuns(prNumber, new Set(["lint"])),
          conflict: true,
          behindBy: 4,
          merge: demoMerge({ blocked: "conflict", canWrite: true }),
        },
      }
    : {
        ci: "success",
        signals: {
          ...base,
          open: true,
          conflict: false,
          behindBy: 2,
          merge: demoMerge({ blocked: null, canWrite: true }),
        },
      };
}

const DEMO_CHECK_NAMES = ["lint", "typecheck", "test (1/2)", "test (2/2)", "build", "e2e"];

function demoCheckRuns(prNumber: number, failed: ReadonlySet<string>): PullRequestCheck[] {
  return DEMO_CHECK_NAMES.map((name, i) => ({
    name,
    state: failed.has(name) ? "fail" : "pass",
    url: `https://code.example.com/runs/${prNumber}/job/${i + 1}`,
  }));
}

function demoMerge(
  state: Pick<PullRequestMergeInfo, "blocked" | "canWrite">,
): PullRequestMergeInfo {
  return { methods: ["squash", "merge"], defaultMethod: "squash", ...state };
}

const ACTIVE_TICKETS = {
  ACME: [1, 2, 3, 4, 5, 6, 7, 8, 9, 21, 22, 23, 24, 25, 26, 27, 28],
  GLX: [2],
};
const HISTORY_TICKETS = [
  range(1, 35).filter((n) => !ACTIVE_TICKETS.ACME.includes(n)),
  range(1, 10).filter((n) => !ACTIVE_TICKETS.GLX.includes(n)),
] as const;

function range(from: number, to: number): number[] {
  return Array.from({ length: to - from + 1 }, (_, i) => from + i);
}

function seedHistory(db: Database, now: Date): void {
  const random = mulberry32(47);
  const pick = <T>(items: ReadonlyArray<T>): T => {
    const item = items[Math.floor(random() * items.length)];
    if (item === undefined) throw new Error("empty pick");
    return item;
  };
  const runners = [seededRunners[0].id, seededRunners[0].id, seededRunners[1].id];
  let prNumber = 100;
  for (let daysAgo = HISTORY_DAYS; daysAgo >= 0; daysAgo -= 1) {
    const dayStart = startOfDay(now).getTime() - daysAgo * DAY;
    const weekday = new Date(dayStart).getUTCDay();
    const count =
      weekday === 0 || weekday === 6 ? 1 + Math.floor(random() * 2) : 3 + Math.floor(random() * 5);
    for (let i = 0; i < count; i += 1) {
      const assignedAt = new Date(dayStart + (8 + random() * 10) * HOUR);
      const startedAt = new Date(assignedAt.getTime() + (1 + random() * 6) * MINUTE);
      const endedAt = new Date(startedAt.getTime() + (8 + random() * 80) * MINUTE);
      if (endedAt.getTime() > now.getTime() - 30 * MINUTE) continue;
      const prefix = random() < 0.75 ? "ACME" : "GLX";
      const t = ticket(prefix, pick(HISTORY_TICKETS[prefix === "ACME" ? 0 : 1]));
      const run = assign(db, t, {
        at: assignedAt,
        runnerId: pick(runners),
        agentId: random() < 0.8 ? agent : toAgentId("codex"),
      });
      const roll = random();
      const ending: Ending =
        roll < 0.58
          ? { agentResult: "reported-success", prState: "merged" }
          : roll < 0.68 && daysAgo <= 2
            ? { agentResult: "reported-success", prState: "open" }
            : roll < 0.74
              ? { agentResult: "reported-failure", prState: "none" }
              : roll < 0.8
                ? { agentResult: "ended-without-report", prState: "none" }
                : roll < 0.85
                  ? { agentResult: "timed-out", prState: "none" }
                  : roll < 0.9
                    ? { agentResult: "reported-success", prState: "closed" }
                    : { agentResult: "canceled", prState: "none" };
      start(db, run.id, run.worktreeName, startedAt);
      prNumber += 1;
      end(db, run.id, { ending, at: endedAt, prNumber, repo: t.project.repo });
    }
  }
}

function seedActive(db: Database, now: Date): SeededRuns {
  const [runnerA, runnerB, runnerC] = seededRunners;
  const ago = (minutes: number) => new Date(now.getTime() - minutes * MINUTE);

  seedTeams(db, now);

  const running = [
    startedRun(db, ticket("ACME", 1), runnerA.id, ago(25), ago(24)),
    startedRun(db, ticket("ACME", 21), runnerB.id, ago(50), ago(48)),
  ];

  const question = startedRun(db, ticket("ACME", 2), runnerA.id, ago(40), ago(39));
  ok(changeRunState(db, question, { to: "waiting-for-input" }, ago(12)));
  recordRunQuestions(db, question, [
    {
      id: toQuestionId("demo-question-1"),
      body: DEMO_STRUCTURED_QUESTION.body,
      options: DEMO_STRUCTURED_QUESTION.options,
      askedAt: ago(12),
    },
  ]);

  const permission = startedRun(db, ticket("ACME", 22), runnerA.id, ago(35), ago(34));
  ok(changeRunState(db, permission, { to: "waiting-for-input" }, ago(6)));
  recordPermissionWaits(db, permission, [
    {
      id: toPermissionRequestId("demo-permission-1"),
      detail: "Bash(pnpm add -D @types/supertest)",
      requestedAt: ago(6),
    },
  ]);

  const humanCheckTicket = ticket("ACME", 27);
  const humanCheckPr = pullRequestRecord({
    prState: "open",
    prNumber: HUMAN_CHECK_PR,
    repo: humanCheckTicket.project.repo,
    at: ago(10),
  });
  const humanCheck = startedRun(db, humanCheckTicket, runnerA.id, ago(45), ago(44));
  updateRunRecords(db, humanCheck, { pullRequest: humanCheckPr });
  ok(changeRunState(db, humanCheck, { to: "waiting-for-input" }, ago(3)));
  recordRunQuestions(db, humanCheck, [
    {
      id: toQuestionId("demo-human-check-1"),
      kind: "human-check",
      body: `PR ${humanCheckPr.displayId} 머지를 확인해 주세요\n\n설정 파일 형식을 바꿔 머지 위험이 one-way예요. 독립 리뷰와 CI를 통과했어요.\n${humanCheckPr.url}`,
      options: [],
      askedAt: ago(3),
    },
  ]);

  const paused = startedRun(db, ticket("ACME", 24), runnerB.id, ago(70), ago(68));
  ok(changeRunState(db, paused, { to: "paused" }, ago(18)));

  const pausedOnRunner = startedRun(db, ticket("ACME", 25), runnerB.id, ago(55), ago(54));
  ok(changeRunState(db, pausedOnRunner, { to: "paused", source: "runner" }, ago(9)));

  const pausedUnreported = startedRun(db, ticket("ACME", 26), runnerB.id, ago(65), ago(64));
  ok(changeRunState(db, pausedUnreported, { to: "paused", source: "unreported" }, ago(4)));
  updateRunRecords(db, pausedUnreported, {
    lastLog: [
      "Added page and per_page to GET /projects with a default of 50.",
      "Tests pass locally: 42 passed.",
      "",
      "I have not opened a PR yet.",
      "❯",
    ],
  });

  const disconnected = startedRun(db, ticket("ACME", 23), runnerC.id, ago(45), ago(44));
  updateRunRecords(db, disconnected, { unreachableSince: ago(20) });
  ok(changeRunState(db, disconnected, { to: "disconnected" }, ago(15)));

  const queued = [
    assign(db, ticket("ACME", 3), { at: ago(8), runnerId: null }).id,
    assign(db, ticket("GLX", 2), { at: ago(4), runnerId: null }).id,
  ];

  const endings: Array<[number, Ending]> = [
    [4, { agentResult: "reported-success", prState: "merged" }],
    [5, { agentResult: "reported-success", prState: "open" }],
    [6, { agentResult: "ended-without-report", prState: "none" }],
    [7, { agentResult: "canceled", prState: "none" }],
    [8, { agentResult: "reported-success", prState: "none" }],
    [9, { agentResult: "reported-failure", prState: "none", worktreeKept: "unpushed-commits" }],
  ];
  let prNumber = 900;
  for (const [n, ending] of endings) {
    const t = ticket("ACME", n);
    const runId = startedRun(db, t, runnerA.id, ago(200 - n * 20), ago(198 - n * 20));
    prNumber += 1;
    end(db, runId, { ending, at: ago(120 - n * 12), prNumber, repo: t.project.repo });
  }
  const mergedAfterEnding = ticket("ACME", 28);
  const mergedLater = startedRun(db, mergedAfterEnding, runnerB.id, ago(150), ago(148));
  end(db, mergedLater, {
    ending: { agentResult: "reported-success", prState: "open" },
    at: ago(60),
    prNumber: 910,
    repo: mergedAfterEnding.project.repo,
  });
  updateRunRecords(db, mergedLater, { laterPrState: { state: "merged", at: ago(20) } });
  return {
    queued,
    running,
    question,
    permission,
    paused,
    pausedOnRunner,
    pausedUnreported,
    disconnected,
  };
}

const TEAM_TICKETS: ReadonlyArray<readonly [number, FakeTeamSituation]> = [
  [36, "working"],
  [37, "idle"],
  [38, "dead"],
  [39, "finished"],
];
const TEAM_REPO = "acme/study-site";
const TEAM_MINUTES = 72;
const TEAM_FINISHED_MINUTES_AGO = 5;

function seedTeams(db: Database, now: Date): void {
  const [, , , runner] = seededRunners;
  const ago = (minutes: number) => new Date(now.getTime() - minutes * MINUTE);
  for (const [number, situation] of TEAM_TICKETS) {
    const run = assign(db, ticket("ACME", number), {
      at: ago(TEAM_MINUTES + 1),
      runnerId: null,
      agentId: toAgentId("swarmpost"),
      swarm: true,
    });
    setQueuedRunRunner(db, run.id, runner.id);
    start(db, run.id, run.worktreeName, ago(TEAM_MINUTES));
    const { status } = fakeTeamSituation(situation, now);
    recordTeamStatus(db, run.id, {
      status: teamStatusSummary(status),
      report: status.report,
      readAt: now,
    });
    const urls = teamPullRequestUrls([], status);
    addRunPullRequests(db, run.id, urls);
    for (const url of urls) {
      const prNumber = Number(url.split("/").at(-1));
      recordRunPullRequestRead(db, run.id, url, {
        state: "open",
        headBranch: null,
        record: pullRequestRecord({
          at: now,
          prNumber,
          repo: TEAM_REPO,
          prState: "open",
        }),
      });
    }
    if (situation !== "finished") continue;
    ok(
      changeRunState(
        db,
        run.id,
        {
          to: "ended",
          agentResult: "reported-success",
          prState: "open",
        },
        ago(TEAM_FINISHED_MINUTES_AGO),
      ),
    );
  }
}

function startedRun(
  db: Database,
  t: Ticket,
  runnerId: RunnerId,
  assignedAt: Date,
  startedAt: Date,
): RunId {
  const run = assign(db, t, { at: assignedAt, runnerId });
  start(db, run.id, run.worktreeName, startedAt);
  return run.id;
}

function startOfDay(date: Date): Date {
  const day = new Date(date);
  day.setUTCHours(0, 0, 0, 0);
  return day;
}

function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
