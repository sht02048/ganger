import { DEFAULT_SWARM_LIMITS } from "../swarm.js";
import type {
  TeamAgent,
  TeamAgentState,
  TeamBoard,
  TeamEvent,
  TeamPost,
  TeamReport,
  TeamStatus,
} from "../team-runner.js";

export const FAKE_TEAM_SITUATIONS = ["working", "idle", "dead", "finished"] as const;

export type FakeTeamSituation = (typeof FAKE_TEAM_SITUATIONS)[number];

const MINUTE_MS = 60_000;
const AGENTS = ["lead", "reader", "writer", "web"] as const;
const PULL_REQUESTS = [
  "https://github.com/acme/study-site/pull/3",
  "https://github.com/acme/study-site/pull/4",
];

type AgentName = (typeof AGENTS)[number];

interface AgentNow {
  state: TeamAgentState;
  tool: string | null;
  minutesAgo: number;
}

const ROLES: Record<AgentName, string> = {
  lead: "Who: lead. You turn the spec into the plan and finish the team.",
  reader: "Who: reader. You save the course text, lesson by lesson.",
  writer: "Who: writer. You do the exercises and write the notes.",
  web: "Who: web. You build the study site from the notes.",
};

const TOOLS: Record<AgentName, ReadonlyArray<string>> = {
  lead: ["board", "team"],
  reader: ["board", "web"],
  writer: ["board"],
  web: ["board", "github"],
};

const NOW: Record<FakeTeamSituation, Record<AgentName, AgentNow>> = {
  working: {
    lead: { state: "working", tool: "mcp__board__read", minutesAgo: 0 },
    reader: { state: "working", tool: "WebFetch", minutesAgo: 0 },
    writer: { state: "working", tool: null, minutesAgo: 1 },
    web: { state: "idle", tool: null, minutesAgo: 4 },
  },
  idle: {
    lead: { state: "idle", tool: null, minutesAgo: 18 },
    reader: { state: "idle", tool: null, minutesAgo: 19 },
    writer: { state: "idle", tool: null, minutesAgo: 22 },
    web: { state: "idle", tool: null, minutesAgo: 33 },
  },
  dead: {
    lead: { state: "working", tool: "mcp__board__send", minutesAgo: 0 },
    reader: { state: "working", tool: "Bash", minutesAgo: 0 },
    writer: { state: "working", tool: "Edit", minutesAgo: 2 },
    web: { state: "dead", tool: null, minutesAgo: 6 },
  },
  finished: {
    lead: { state: "gone", tool: null, minutesAgo: 5 },
    reader: { state: "gone", tool: null, minutesAgo: 8 },
    writer: { state: "gone", tool: null, minutesAgo: 7 },
    web: { state: "gone", tool: null, minutesAgo: 6 },
  },
};

const REPORT: TeamReport = {
  summary: "레슨 73개를 원문으로 저장하고 한국어 노트를 썼어요. 공부 사이트를 PR로 올렸어요.",
  items: [
    { spec: "레슨마다 원문 저장과 한국어 노트", status: "done", note: null },
    { spec: "정적 공부 사이트", status: "done", note: null },
    {
      spec: "실습 47개 모두 하기",
      status: "partial",
      note: "19개는 유료 API 키가 필요해 건너뛰었어요",
    },
    {
      spec: "로그인한 영상 자막 받기",
      status: "not_done",
      note: "사람 계정 로그인이 필요해요",
    },
  ],
  deviations: ["보기만 하는 레슨 26개는 실습 없이 노트만 썼어요"],
  pullRequestUrls: PULL_REQUESTS,
};

export function fakeTeamSituation(
  situation: FakeTeamSituation,
  now: Date,
): { status: TeamStatus; board: TeamBoard } {
  const at = (minutesAgo: number) => new Date(now.getTime() - minutesAgo * MINUTE_MS);
  const agents = AGENTS.map((name): TeamAgent => {
    const current = NOW[situation][name];
    return {
      name,
      role: ROLES[name],
      tools: TOOLS[name],
      state: current.state,
      currentTool: current.tool,
      lastActivityAt: at(current.minutesAgo),
    };
  });
  const posts = postsOf(situation, at);
  return {
    status: {
      state: situation === "dead" ? "working" : situation,
      failure: null,
      supervisor: situation === "finished" ? "none" : "running",
      startedAt: at(72),
      endedAt: situation === "finished" ? at(5) : null,
      limits: DEFAULT_SWARM_LIMITS,
      runningAgents: agents.filter(({ state }) => state === "working" || state === "idle").length,
      totalAgents: agents.length,
      lastSeq: posts.length,
      openPullRequestUrls: situation === "working" ? [] : PULL_REQUESTS,
      report: situation === "finished" ? REPORT : null,
      agents,
    },
    board: {
      posts,
      rooms: [
        { name: "#general", kind: "channel", members: [...AGENTS] },
        { name: "#review", kind: "channel", members: ["lead", "web"] },
        { name: "dm:lead+reader", kind: "dm", members: ["lead", "reader"] },
      ],
    },
  };
}

type Draft = Omit<TeamPost, "seq" | "attachments">;

function postsOf(situation: FakeTeamSituation, at: (minutesAgo: number) => Date): TeamPost[] {
  const event = (minutesAgo: number, body: string, happened: TeamEvent): Draft => ({
    room: "#general",
    author: "supervisor",
    to: [],
    body,
    replyTo: null,
    event: happened,
    createdAt: at(minutesAgo),
  });
  const says = (
    minutesAgo: number,
    author: AgentName,
    body: string,
    place: { room?: string; to?: AgentName[]; replyTo?: number } = {},
  ): Draft => ({
    room: place.room ?? "#general",
    author,
    to: place.to ?? [],
    body,
    replyTo: place.replyTo ?? null,
    event: null,
    createdAt: at(minutesAgo),
  });
  const joined = (["reader", "writer", "web"] as const).map((agent) =>
    event(70, `joined: ${agent} — ${ROLES[agent]}`, {
      kind: "joined",
      agent,
      detail: ROLES[agent],
    }),
  );
  const drafts: Draft[] = [
    says(71, "lead", "Plan: save the lessons, write the notes, then build the site."),
    ...joined,
    says(50, "reader", "Lessons 1-20 are saved.", { to: ["lead"] }),
    says(48, "lead", "Good. Keep the file names stable.", { to: ["reader"], replyTo: 5 }),
    says(40, "lead", "Please check lesson 12 again.", { room: "dm:lead+reader", to: ["reader"] }),
    says(34, "web", "The first pages are ready to review.", { room: "#review", to: ["lead"] }),
  ];
  if (situation === "dead") {
    drafts.push(
      event(6, "left: web (dead: exit code 1)", {
        kind: "left",
        agent: "web",
        how: "dead",
        detail: "exit code 1",
      }),
    );
  }
  if (situation === "finished") {
    drafts.push(
      event(6, "left: web (done: site built from the notes)", {
        kind: "left",
        agent: "web",
        how: "done",
        detail: "site built from the notes",
      }),
    );
  }
  return drafts.map((draft, index) => ({ ...draft, seq: index + 1, attachments: [] }));
}
