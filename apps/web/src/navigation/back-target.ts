import { z } from "zod";
import { workspaceSearch } from "../shell/all-view";

export const BACK_ORIGINS = [
  "dashboard",
  "tickets",
  "runs",
  "run",
  "runners",
  "stats",
  "settings",
] as const;

export type BackOrigin = (typeof BACK_ORIGINS)[number];

const backOriginState = z.object({
  backOrigin: z.enum(BACK_ORIGINS),
  backDocument: z.string(),
});

const thisDocument = `${Date.now()}-${Math.random()}`;

declare module "@tanstack/react-router" {
  interface HistoryState {
    backOrigin?: BackOrigin;
    backDocument?: string;
  }
}

export function originOfPath(pathname: string): BackOrigin | null {
  if (pathname === "/") return "dashboard";
  const [screen, detail] = pathname.split("/").slice(1);
  switch (screen ?? "") {
    case "tickets":
      return "tickets";
    case "runs":
      return detail === undefined || detail === "" ? "runs" : "run";
    case "runners":
      return "runners";
    case "stats":
      return "stats";
    case "settings":
      return "settings";
    default:
      return null;
  }
}

export function backState(
  backOrigin: BackOrigin,
  backDocument: string = thisDocument,
): { backOrigin: BackOrigin; backDocument: string } {
  return { backOrigin, backDocument };
}

export function originOfHistoryState(
  state: unknown,
  document: string = thisDocument,
): BackOrigin | null {
  const parsed = backOriginState.safeParse(state);
  return parsed.success && parsed.data.backDocument === document ? parsed.data.backOrigin : null;
}

export const RUN_ANSWER_HASH = "answer";
export const RUN_LOG_HASH = "log";

const RUN_AGENT_HASH = "agent=";

export function runAgentHash(agent: string): string {
  return `${RUN_AGENT_HASH}${agent}`;
}

export function agentOfRunHash(hash: string): string | null {
  const agent = hash.startsWith(RUN_AGENT_HASH) ? hash.slice(RUN_AGENT_HASH.length) : "";
  return agent === "" ? null : agent;
}

export function ticketRunTarget(
  runId: string,
  search: { ws?: string | undefined; in?: string | undefined },
  place?: "answer",
) {
  return {
    to: "/runs/$runId" as const,
    params: { runId },
    search: workspaceSearch(search),
    state: backState("tickets"),
    ...(place === "answer" ? { hash: RUN_ANSWER_HASH } : {}),
  };
}

export type BackTarget = { kind: "history"; origin: BackOrigin } | { kind: "runs"; origin: "runs" };

export function backTargetOf(origin: BackOrigin | null): BackTarget {
  return origin === null ? { kind: "runs", origin: "runs" } : { kind: "history", origin };
}

const RAIL_PATH_OF_ORIGIN: Record<BackOrigin, string> = {
  dashboard: "/",
  tickets: "/tickets",
  runs: "/runs",
  run: "/runs",
  runners: "/runners",
  stats: "/stats",
  settings: "/settings",
};

export function railPathnameOf(pathname: string, origin: BackOrigin | null): string {
  if (originOfPath(pathname) !== "run" || origin === null) return pathname;
  return RAIL_PATH_OF_ORIGIN[origin];
}
