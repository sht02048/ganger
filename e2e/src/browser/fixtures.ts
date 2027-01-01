import {
  toTicketKey,
  toTrackerConnectionId,
  toTeamRunnerKind,
  toTrackerKind,
  toTrackerProjectId,
  toTrackerStateId,
} from "@ganger/core";
import type { TrackerTicket } from "@ganger/core";
import { toWorkspaceId } from "@ganger/db";

export const fakeKind = toTrackerKind("fake");
export const fakeTeamKind = toTeamRunnerKind("fake-team");
export const connection = toTrackerConnectionId("conn-acme");
export const workspaceId = toWorkspaceId("ws-acme");
export const trackerProject = toTrackerProjectId("tp-web");

export const unassignedTicket: TrackerTicket = {
  key: toTicketKey("ACME-3"),
  title: "Add a health check endpoint",
  body: "Return 200 from /health.",
  url: "https://tracker.example.com/ACME-3",
  labels: [],
  project: { id: trackerProject, name: "Web" },
  state: { id: toTrackerStateId("todo"), name: "Todo", category: "unstarted" },
  updatedAt: new Date("2026-11-17T09:00:00Z"),
};

export const trackerTickets: ReadonlyArray<TrackerTicket> = [unassignedTicket];

export const EXTRA_TEAM_POSTS = "GANGER_E2E_TEAM_POSTS";
export const EXTRA_TRACKER_TICKETS = "GANGER_E2E_TRACKER_TICKETS";

export function extraTrackerTicketsEnv(
  tickets: ReadonlyArray<{ key: string; project?: string }>,
): string {
  return tickets.map((ticket) => `${ticket.key}@${ticket.project ?? trackerProject}`).join(",");
}

export function extraTrackerTickets(env: string | undefined): TrackerTicket[] {
  return (env ?? "")
    .split(",")
    .filter((spec) => spec !== "")
    .map((spec) => {
      const [key = "", project = trackerProject] = spec.split("@");
      return {
        key: toTicketKey(key),
        title: `Ticket ${key}`,
        body: "",
        url: `https://tracker.example.com/${key}`,
        labels: [],
        project: { id: toTrackerProjectId(project), name: project },
        state: { id: toTrackerStateId("in-progress"), name: "In Progress", category: "started" },
        updatedAt: new Date("2026-11-17T09:00:00Z"),
      };
    });
}
