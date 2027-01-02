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

export function recipientsOf(post: BoardPostView, rooms: ReadonlyArray<TeamRoom>): string[] {
  const room = rooms.find(({ name }) => name === post.room);
  const members = room === undefined || room.kind === "channel" ? [] : room.members;
  return [...new Set([...post.to, ...members])].filter((name) => name !== post.author);
}

export type BoardFilter =
  | { kind: "all" }
  | { kind: "room"; room: string }
  | { kind: "agent"; agent: string };

export function postsIn(
  board: Pick<TeamBoardView, "posts" | "rooms">,
  filter: BoardFilter,
): ReadonlyArray<BoardPostView> {
  switch (filter.kind) {
    case "all":
      return board.posts;
    case "room":
      return board.posts.filter(({ room }) => room === filter.room);
    case "agent":
      return board.posts.filter(
        (post) =>
          post.author === filter.agent || recipientsOf(post, board.rooms).includes(filter.agent),
      );
  }
}

const RECENT_LINK_MS = 10 * 60_000;

export interface TeamLink {
  between: readonly [string, string];
  count: number;
  recent: boolean;
}

export function teamLinksOf(
  board: TeamBoardView,
  agents: ReadonlyArray<Pick<TeamAgentView, "name">>,
): TeamLink[] {
  const order = new Map(agents.map(({ name }, index) => [name, index]));
  const since = Date.parse(board.readAt) - RECENT_LINK_MS;
  const links = new Map<string, TeamLink>();
  for (const post of board.posts) {
    const from = order.get(post.author);
    if (from === undefined) continue;
    for (const name of recipientsOf(post, board.rooms)) {
      const to = order.get(name);
      if (to === undefined) continue;
      const between = from < to ? ([post.author, name] as const) : ([name, post.author] as const);
      const key = JSON.stringify(between);
      const known = links.get(key);
      links.set(key, {
        between,
        count: (known?.count ?? 0) + 1,
        recent: known?.recent === true || Date.parse(post.createdAt) >= since,
      });
    }
  }
  return [...links.values()];
}

const SAME_ARRIVAL_MS = 10 * 60_000;

export interface TeamMoment {
  seq: number;
  kind: "joined" | "left";
  how: string;
  agents: ReadonlyArray<string>;
  detail: string;
  at: string;
}

export function teamMomentsOf(posts: ReadonlyArray<BoardPostView>): TeamMoment[] {
  const moments: TeamMoment[] = [];
  for (const { seq, room, event, createdAt } of posts) {
    if (room !== "#general" || event === null || event.kind === "note") continue;
    const last = moments.at(-1);
    if (
      event.kind === "joined" &&
      last?.kind === "joined" &&
      Date.parse(createdAt) - Date.parse(last.at) < SAME_ARRIVAL_MS
    ) {
      moments[moments.length - 1] = {
        ...last,
        agents: [...last.agents, event.agent],
        at: createdAt,
      };
      continue;
    }
    moments.push({
      seq,
      kind: event.kind,
      how: event.kind === "left" ? event.how : "",
      agents: [event.agent],
      detail: event.kind === "left" ? event.detail : "",
      at: createdAt,
    });
  }
  return moments;
}

const TEAM_LEAD = "lead";

export function isTeamLead(agent: string): boolean {
  return agent === TEAM_LEAD;
}

export interface TeamPullRequestLabel {
  displayId: string;
  repo: string;
}

export function pullRequestLabelOf(url: string): TeamPullRequestLabel | null {
  const path = URL.parse(url)?.pathname ?? "";
  const [, repo, number] =
    /^\/(.+?)(?:\/-)?\/(?:pull|pulls|merge_requests)\/(\d+)\/?$/u.exec(path) ?? [];
  return repo === undefined || number === undefined ? null : { displayId: `#${number}`, repo };
}
