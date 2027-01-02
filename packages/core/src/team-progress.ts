import type { AgentResult, PrState, ReadPrState } from "./run.js";
import { summarizeRunOutcome } from "./summary.js";
import type { SwarmLimits } from "./swarm.js";
import type { TeamAgentState, TeamReport, TeamState, TeamStatus } from "./team-runner.js";

export const TEAM_READ_INTERVAL_MS = 15_000;
export const TEAM_STOP_CONFIRM_MS = 10 * 60_000;

export interface TeamStatusSummary {
  state: TeamState;
  supervisor: TeamStatus["supervisor"];
  failure: string | null;
  startedAt: string | null;
  endedAt: string | null;
  limits: SwarmLimits;
  runningAgents: number;
  totalAgents: number;
  lastSeq: number;
  agents: ReadonlyArray<{
    name: string;
    role: string;
    tools: ReadonlyArray<string>;
    state: TeamAgentState;
    currentTool: string | null;
    lastActivityAt: string | null;
  }>;
}

export function teamStatusSummary(status: TeamStatus): TeamStatusSummary {
  return {
    state: status.state,
    supervisor: status.supervisor,
    failure: status.failure,
    startedAt: status.startedAt?.toISOString() ?? null,
    endedAt: status.endedAt?.toISOString() ?? null,
    limits: status.limits,
    runningAgents: status.runningAgents,
    totalAgents: status.totalAgents,
    lastSeq: status.lastSeq,
    agents: status.agents.map((agent) => ({
      ...agent,
      lastActivityAt: agent.lastActivityAt?.toISOString() ?? null,
    })),
  };
}

export type TeamProgress =
  | { kind: "active"; state: "running" | "disconnected" }
  | {
      kind: "ended";
      agentResult: Extract<
        AgentResult,
        "reported-success" | "reported-partial" | "team-stopped" | "team-failed"
      >;
    };

export function decideTeamProgress(
  status: Pick<TeamStatus, "state" | "supervisor" | "report">,
): TeamProgress {
  switch (status.state) {
    case "finished":
      return { kind: "ended", agentResult: finishedResult(status.report) };
    case "stopped":
      return { kind: "ended", agentResult: "team-stopped" };
    case "failed":
      return { kind: "ended", agentResult: "team-failed" };
    case "starting":
    case "working":
    case "idle":
    default:
      return {
        kind: "active",
        state: status.supervisor === "missing" ? "disconnected" : "running",
      };
  }
}

function finishedResult(report: TeamReport | null): "reported-success" | "reported-partial" {
  return report !== null && report.items.every((item) => item.status === "done")
    ? "reported-success"
    : "reported-partial";
}

export function teamPullRequestUrls(
  known: ReadonlyArray<string>,
  status: Pick<TeamStatus, "openPullRequestUrls" | "report">,
): string[] {
  return [
    ...new Set([
      ...known,
      ...status.openPullRequestUrls,
      ...(status.report?.pullRequestUrls ?? []),
    ]),
  ];
}

export function teamPrState(states: ReadonlyArray<ReadPrState>): ReadPrState {
  if (states.length === 0) return "none";
  if (states.some((state) => state === "open" || state === "none")) return "open";
  return states.every((state) => state === "merged") ? "merged" : "closed";
}

export function isTeamTicketDone(run: { agentResult: AgentResult; prState: PrState }): boolean {
  return (
    run.prState === "merged" ||
    (run.prState === "none" &&
      summarizeRunOutcome({ ...run, runnerUnreached: false }).outcome === "succeeded")
  );
}
