import type {
  AgentRef,
  RunnerProjectId,
  TeamName,
  TeamRunnerKind,
  TicketKey,
  WorktreeRef,
} from "./ids.js";
import type { SwarmLimits } from "./swarm.js";

export type TeamRunnerCheck =
  | { kind: "ready"; version: string; path: string | null }
  | { kind: "not-installed"; homebrew: boolean }
  | { kind: "needs-node"; minimumMajor: number; found: string | null; path: string }
  | { kind: "unusable"; detail: string };

export interface StartTeamInput {
  team: TeamName;
  project: RunnerProjectId;
  ticketKey: TicketKey;
  spec: string;
  limits: SwarmLimits;
  baseBranch?: string;
}

export interface StartedTeam {
  worktree: WorktreeRef;
  branch: string;
  agentRef: AgentRef;
}

export type TeamState =
  | "starting"
  | "working"
  | "idle"
  | "finished"
  | "stopped"
  | "failed"
  | (string & {});

export type TeamAgentState = "working" | "idle" | "gone" | "dead" | (string & {});

export interface TeamAgent {
  name: string;
  role: string;
  tools: ReadonlyArray<string>;
  state: TeamAgentState;
  currentTool: string | null;
  lastActivityAt: Date | null;
}

export interface TeamReport {
  summary: string;
  items: ReadonlyArray<{
    spec: string;
    status: "done" | "partial" | "not_done" | (string & {});
    note: string | null;
  }>;
  deviations: ReadonlyArray<string>;
  pullRequestUrls: ReadonlyArray<string>;
}

export interface TeamStatus {
  state: TeamState;
  failure: string | null;
  supervisor: "running" | "missing" | "none" | (string & {});
  startedAt: Date | null;
  endedAt: Date | null;
  limits: SwarmLimits;
  runningAgents: number;
  totalAgents: number;
  lastSeq: number;
  openPullRequestUrls: ReadonlyArray<string>;
  report: TeamReport | null;
  agents: ReadonlyArray<TeamAgent>;
}

export type TeamEvent =
  | { kind: "joined"; agent: string; detail: string }
  | {
      kind: "left";
      agent: string;
      how: "done" | "retired" | "dead" | (string & {});
      detail: string;
    }
  | { kind: "note" };

export interface TeamPost {
  seq: number;
  room: string;
  author: string;
  to: ReadonlyArray<string>;
  body: string;
  replyTo: number | null;
  attachments: ReadonlyArray<string>;
  event: TeamEvent | null;
  createdAt: Date;
}

export interface TeamRoom {
  name: string;
  kind: "channel" | "group" | "dm" | (string & {});
  members: ReadonlyArray<string>;
}

export interface TeamBoard {
  posts: ReadonlyArray<TeamPost>;
  rooms: ReadonlyArray<TeamRoom>;
}

export interface TeamRunner {
  readonly kind: TeamRunnerKind;

  check(): Promise<TeamRunnerCheck>;
  startTeam(input: StartTeamInput): Promise<StartedTeam>;
  findStartedTeam(team: TeamName): Promise<StartedTeam | null>;
  readStatus(team: TeamName): Promise<TeamStatus>;
  readBoard(team: TeamName, after: number): Promise<TeamBoard>;
  stopTeam(team: TeamName): Promise<TeamState>;
}
