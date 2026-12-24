// @vitest-environment jsdom
import { QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import { createRoot } from "react-dom/client";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ticketId } from "@ganger/app/tickets/merge";
import type {
  RetryOption,
  TicketRunsData,
  TrackerTicketByKey,
  TrackerTicketView,
  TrackerTicketsData,
} from "@ganger/app/tickets/model";
import { createQueryClient } from "../query/query-client";
import { useRetryOption } from "./failed-run-data";

const server = vi.hoisted(() => ({
  getTicketRuns: vi.fn<() => Promise<TicketRunsData>>(),
  getTrackerTickets: vi.fn<() => Promise<TrackerTicketsData>>(),
  getTrackerTicketByKey: vi.fn<(input: { data: { key: string } }) => Promise<TrackerTicketByKey>>(),
}));
vi.mock("../server/functions", () => server);

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const connection = "conn-acme";
const workspace = { kind: "one" as const, workspace: { id: "ws-commerce", name: "Acme Commerce" } };
const runs: TicketRunsData = {
  workspace,
  runners: [],
  agents: ["claude"],
  projects: [
    {
      connection,
      projectId: "web",
      name: "Web",
      mapping: { agent: "claude", defaultRepo: "repo-web", repos: [] },
      autoAssignLabel: null,
    },
  ],
  repoNames: {},
  runsByTicket: {},
  waitingByBlocker: {},
};
const listed = trackerTicket("ACME-1", "unstarted");
const finishedLongAgo = trackerTicket("ACME-3", "completed");

function trackerTicket(key: string, category: string): TrackerTicketView {
  return {
    connection,
    projectId: "web",
    projectName: "Web",
    key,
    title: `${key} 제목`,
    url: null,
    state: { name: category, category },
    priority: "none",
    labels: [],
    ancestors: [],
    hasChildren: false,
  };
}

let root: Root;
let seen: RetryOption;

function Probe({ ticketKey }: { ticketKey: string }) {
  seen = useRetryOption({
    workspaceId: "ws-commerce",
    ticketId: ticketId(connection, ticketKey),
    ticketKey,
  });
  return null;
}

function setup() {
  server.getTicketRuns.mockResolvedValue(runs);
  server.getTrackerTickets.mockResolvedValue({
    workspace,
    tickets: [listed],
    childProgress: {},
    labels: [],
    errors: [],
    truncated: [],
    readAt: null,
    refreshing: false,
  });
  server.getTrackerTicketByKey.mockImplementation(async ({ data }) => ({
    tickets: [finishedLongAgo].filter((ticket) => ticket.key === data.key),
    errors: [],
  }));
}

async function retryOf(ticketKey: string): Promise<RetryOption> {
  await act(async () =>
    root.render(
      <QueryClientProvider client={createQueryClient()}>
        <Probe ticketKey={ticketKey} />
      </QueryClientProvider>,
    ),
  );
  await vi.waitFor(async () => {
    await act(async () => {});
    expect(seen.kind).not.toBe("loading");
  });
  return seen;
}

beforeEach(() => {
  vi.clearAllMocks();
  setup();
  root = createRoot(document.createElement("div"));
});

afterEach(() => act(() => root.unmount()));

it("오래전에 끝나 목록에 없는 티켓도 키로 읽어 처음부터 다시 맡길 수 있다", async () => {
  expect(await retryOf("ACME-3")).toMatchObject({ kind: "ready", ticket: { key: "ACME-3" } });
  expect(server.getTrackerTicketByKey).toHaveBeenCalledTimes(1);
});

it("트래커에 없는 티켓은 읽지 못했다고 막는다", async () => {
  expect(await retryOf("ACME-9999")).toEqual({ kind: "blocked", reason: "not-found" });
});

it("목록에 있는 티켓은 키로 다시 읽지 않는다", async () => {
  expect(await retryOf("ACME-1")).toMatchObject({ kind: "ready" });
  expect(server.getTrackerTicketByKey).not.toHaveBeenCalled();
});
