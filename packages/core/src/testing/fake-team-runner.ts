import { fakeTeamSituation } from "./team-situations.js";
import type { FakeTeamSituation } from "./team-situations.js";
import { AdapterError } from "../adapters.js";
import type { RunnerErrorDetail } from "../adapters.js";
import { toAgentRef, toTeamRunnerKind, toWorktreeRef } from "../ids.js";
import type { TeamName, TeamRunnerKind } from "../ids.js";
import type {
  StartTeamInput,
  StartedTeam,
  TeamBoard,
  TeamRunner,
  TeamRunnerCheck,
  TeamState,
  TeamStatus,
} from "../team-runner.js";

export interface FakeTeam {
  input: StartTeamInput;
  status: TeamStatus;
  board: TeamBoard;
}

export class FakeTeamRunner implements TeamRunner {
  readonly kind: TeamRunnerKind;
  readonly teams = new Map<TeamName, FakeTeam>();
  readonly startCalls: StartTeamInput[] = [];
  readonly stopCalls: TeamName[] = [];
  checkResult: TeamRunnerCheck = {
    kind: "ready",
    version: "1.0.0",
    path: "/opt/team/bin/team",
  };
  checkError: RunnerErrorDetail | null = null;
  startError: RunnerErrorDetail | null = null;
  startsBeforeError = false;
  statusError: RunnerErrorDetail | null = null;
  stopError: RunnerErrorDetail | null = null;
  boardError: RunnerErrorDetail | null = null;
  readonly statusReads: TeamName[] = [];
  readonly boardReads: Array<{ team: TeamName; after: number }> = [];
  now: () => Date = () => new Date();
  situationOf: (input: StartTeamInput) => FakeTeamSituation | null = () => null;

  constructor(kind: TeamRunnerKind = toTeamRunnerKind("fake-team")) {
    this.kind = kind;
  }

  check(): Promise<TeamRunnerCheck> {
    return this.checkError === null
      ? Promise.resolve(this.checkResult)
      : Promise.reject(new AdapterError(this.checkError));
  }

  startTeam(input: StartTeamInput): Promise<StartedTeam> {
    this.startCalls.push(input);
    if (this.startError !== null && !this.startsBeforeError) {
      return Promise.reject(new AdapterError(this.startError));
    }
    if (!this.teams.has(input.team)) {
      const situation = this.situationOf(input);
      if (situation === null) this.teams.set(input.team, this.newTeam(input));
      else this.putTeam(input, situation);
    }
    return this.startError === null
      ? Promise.resolve(startedFake(input.team))
      : Promise.reject(new AdapterError(this.startError));
  }

  putTeam(input: StartTeamInput, situation: FakeTeamSituation): void {
    const { status, board } = fakeTeamSituation(situation, this.now());
    this.teams.set(input.team, { input, status: { ...status, limits: input.limits }, board });
  }

  findStartedTeam(team: TeamName): Promise<StartedTeam | null> {
    return Promise.resolve(this.teams.has(team) ? startedFake(team) : null);
  }

  readStatus(team: TeamName): Promise<TeamStatus> {
    this.statusReads.push(team);
    if (this.statusError !== null) return Promise.reject(new AdapterError(this.statusError));
    return this.read(team, (found) => found.status);
  }

  readBoard(team: TeamName, after: number): Promise<TeamBoard> {
    this.boardReads.push({ team, after });
    if (this.boardError !== null) return Promise.reject(new AdapterError(this.boardError));
    return this.read(team, ({ board }) => ({
      posts: board.posts.filter((post) => post.seq > after),
      rooms: board.rooms,
    }));
  }

  stopTeam(team: TeamName): Promise<TeamState> {
    this.stopCalls.push(team);
    if (this.stopError !== null) return Promise.reject(new AdapterError(this.stopError));
    return this.read(team, (found) => {
      found.status = { ...found.status, state: "stopped", supervisor: "none", endedAt: this.now() };
      return found.status.state;
    });
  }

  private read<T>(team: TeamName, pick: (found: FakeTeam) => T): Promise<T> {
    const found = this.teams.get(team);
    return found === undefined
      ? Promise.reject(
          new AdapterError<RunnerErrorDetail>({
            kind: "runner-error",
            code: "team_not_found",
            message: `no team ${team}`,
          }),
        )
      : Promise.resolve(pick(found));
  }

  private newTeam(input: StartTeamInput): FakeTeam {
    return {
      input,
      status: {
        state: "working",
        failure: null,
        supervisor: "running",
        startedAt: this.now(),
        endedAt: null,
        limits: input.limits,
        runningAgents: 1,
        totalAgents: 1,
        lastSeq: 0,
        openPullRequestUrls: [],
        report: null,
        agents: [
          {
            name: "lead",
            role: "Leads the team",
            tools: [],
            state: "working",
            currentTool: null,
            lastActivityAt: this.now(),
          },
        ],
      },
      board: {
        posts: [],
        rooms: [{ name: "#general", kind: "channel", members: ["lead"] }],
      },
    };
  }
}

function startedFake(team: TeamName): StartedTeam {
  return { worktree: toWorktreeRef(team), branch: `swarm/${team}`, agentRef: toAgentRef(team) };
}
