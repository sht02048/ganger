import { findLabelNamed } from "./assignment.js";
import { composeAgentBrief, ticketBriefText } from "./agent-brief.js";
import { toTeamName } from "./ids.js";
import type { LabelId, RunId, TeamName, TicketKey } from "./ids.js";

export const SWARM_LABEL_NAME = "swarm";

export interface SwarmLimits {
  maxAgents: number;
  maxTotal: number;
  hours: number | null;
  idleMinutes: number;
}

export const DEFAULT_SWARM_LIMITS: SwarmLimits = {
  maxAgents: 4,
  maxTotal: 8,
  hours: 4,
  idleMinutes: 30,
};

export interface SwarmRun {
  teamName: TeamName;
  limits: SwarmLimits;
}

export const SWARM_LIMITS_PROBLEMS = [
  "max-agents-invalid",
  "max-total-invalid",
  "hours-invalid",
  "idle-minutes-invalid",
  "max-agents-over-total",
] as const;

export type SwarmLimitsProblem = (typeof SWARM_LIMITS_PROBLEMS)[number];

function isPositiveWhole(value: number): boolean {
  return Number.isSafeInteger(value) && value > 0;
}

export function checkSwarmLimits(limits: SwarmLimits): SwarmLimitsProblem | null {
  if (!isPositiveWhole(limits.maxAgents)) return "max-agents-invalid";
  if (!isPositiveWhole(limits.maxTotal)) return "max-total-invalid";
  if (limits.hours !== null && !isPositiveWhole(limits.hours)) return "hours-invalid";
  if (!isPositiveWhole(limits.idleMinutes)) return "idle-minutes-invalid";
  return limits.maxAgents > limits.maxTotal ? "max-agents-over-total" : null;
}

const LEAD_SLOTS = 1;

export function swarmSlots(limits: Pick<SwarmLimits, "maxAgents">): number {
  return limits.maxAgents + LEAD_SLOTS;
}

const TEAM_NAME_MAX_LENGTH = 64;
const RUN_ID_PART_LENGTH = 8;

function teamNamePart(value: string): string {
  return value
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/gu, "-")
    .replaceAll(/^-+|-+$/gu, "");
}

export function swarmTeamName(ticketKey: TicketKey, runId: RunId): TeamName {
  const run = teamNamePart(runId.slice(0, RUN_ID_PART_LENGTH));
  const ticket = teamNamePart(ticketKey).slice(0, TEAM_NAME_MAX_LENGTH - run.length - 1);
  return toTeamName([ticket, run].filter((part) => part !== "").join("-"));
}

export function composeSwarmSpec(input: {
  before: string;
  ticket: { title: string; body: string };
}): string {
  return composeAgentBrief({
    workspace: { before: input.before, after: "" },
    ticket: ticketBriefText(input.ticket),
    protocol: "",
  });
}

export function swarmLabelIn(labels: ReadonlyArray<{ id: LabelId; name: string }>): LabelId | null {
  return findLabelNamed(labels, SWARM_LABEL_NAME)?.id ?? null;
}
