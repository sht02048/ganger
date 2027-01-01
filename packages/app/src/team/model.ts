import type {
  TeamAgentState,
  TeamBoard,
  TeamPost,
  TeamReport,
  TeamRoom,
  TeamState,
  TeamStatusSummary,
} from "@ganger/core";

export interface TeamAgentView {
  name: string;
  role: string;
  tools: ReadonlyArray<string>;
  state: TeamAgentState;
  currentTool: string | null;
  lastActivity: { at: string; agoMs: number } | null;
}

export interface RunTeamView {
  state: TeamState;
  failure: string | null;
  runningAgents: number;
  maxAgents: number;
  idleMs: number | null;
  agents: ReadonlyArray<TeamAgentView>;
  report: TeamReport | null;
}

export function runTeamViewOf(
  status: TeamStatusSummary,
  report: TeamReport | null,
  now: Date,
): RunTeamView {
  const agoMs = (at: string) => Math.max(0, now.getTime() - Date.parse(at));
  const agents = status.agents.map(({ lastActivityAt, ...agent }): TeamAgentView => ({
    ...agent,
    lastActivity:
      lastActivityAt === null ? null : { at: lastActivityAt, agoMs: agoMs(lastActivityAt) },
  }));
  const quietMs = agents.flatMap(({ lastActivity }) =>
    lastActivity === null ? [] : [lastActivity.agoMs],
  );
  return {
    state: status.state,
    failure: status.failure,
    runningAgents: status.runningAgents,
    maxAgents: status.limits.maxAgents,
    idleMs: status.state === "idle" && quietMs.length > 0 ? Math.min(...quietMs) : null,
    agents,
    report,
  };
}

export type BoardPostView = Omit<TeamPost, "createdAt"> & { createdAt: string };

export type TeamBoardRead =
  | {
      kind: "read";
      posts: ReadonlyArray<BoardPostView>;
      rooms: ReadonlyArray<TeamRoom>;
      readAt: string;
    }
  | { kind: "unreadable" }
  | { kind: "none" };

export function teamBoardReadOf(
  board: TeamBoard,
  readAt: Date,
): Extract<TeamBoardRead, { kind: "read" }> {
  return {
    kind: "read",
    posts: board.posts.map((post) => ({ ...post, createdAt: post.createdAt.toISOString() })),
    rooms: board.rooms,
    readAt: readAt.toISOString(),
  };
}

export interface TeamBoardView {
  posts: ReadonlyArray<BoardPostView>;
  rooms: ReadonlyArray<TeamRoom>;
  lastSeq: number;
  readAt: string;
}

export function withNewPosts(
  seen: TeamBoardView | undefined,
  read: Extract<TeamBoardRead, { kind: "read" }>,
): TeamBoardView {
  const after = seen?.lastSeq ?? 0;
  const added = read.posts.filter((post) => post.seq > after).toSorted((a, b) => a.seq - b.seq);
  return {
    posts: [...(seen?.posts ?? []), ...added],
    rooms: read.rooms,
    lastSeq: added.at(-1)?.seq ?? after,
    readAt: read.readAt,
  };
}

export interface TeamDeath {
  agent: string;
  reason: string;
  at: string;
}

export function teamDeathsOf(posts: ReadonlyArray<BoardPostView>): TeamDeath[] {
  const deaths = new Map<string, TeamDeath>();
  for (const { event, createdAt } of posts) {
    if (event === null || event.kind === "note") continue;
    deaths.delete(event.agent);
    if (event.kind === "left" && event.how === "dead") {
      deaths.set(event.agent, { agent: event.agent, reason: event.detail, at: createdAt });
    }
  }
  return [...deaths.values()];
}

export function roomsOfAgent(rooms: ReadonlyArray<TeamRoom>, agent: string): TeamRoom[] {
  return rooms.filter((room) => room.members.includes(agent));
}

export function roomLabel(room: string): string {
  const members = /^[a-z]+:(.+)$/u.exec(room)?.[1];
  return members === undefined ? room : members.split("+").join(", ");
}
