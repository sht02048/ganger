import { infiniteQueryOptions, queryOptions } from "@tanstack/react-query";
import type { QueryClient } from "@tanstack/react-query";
import type {
  FinishedTicketsCursor,
  FinishedTicketsData,
  TicketProjectFacts,
  TicketView,
  TrackerTicketsData,
} from "@ganger/app/tickets/model";
import { DB_STALE_TIME_MS, queryNotificationsDelivered } from "../query/query-client";
import {
  getFinishedTickets,
  getTicketRunHistory,
  getTicketRuns,
  getTrackerTicketByKey,
  getTrackerTickets,
  rereadTickets,
} from "../server/functions";

export const TRACKER_STALE_TIME_MS = 5 * 60_000;
export const TRACKER_REFRESH_POLL_MS = 1_000;
export const TRACKER_KEY = ["tracker"] as const;
export const TICKET_RUNS_KEY = ["tickets", "runs"] as const;
export const FINISHED_TICKETS_KEY = ["tickets", "finished"] as const;

function wsKey(ws: string | undefined): string {
  return ws ?? "";
}

export function ticketRunsQuery(ws: string | undefined) {
  return queryOptions({
    queryKey: [...TICKET_RUNS_KEY, wsKey(ws)],
    queryFn: () => getTicketRuns({ data: { ws } }),
  });
}

export function ticketRunHistoryQuery(
  ws: string,
  { connection, key }: Pick<TicketView, "connection" | "key">,
) {
  return queryOptions({
    queryKey: [...TICKET_RUNS_KEY, ws, connection, key],
    queryFn: () => getTicketRunHistory({ data: { ws, connection, key } }),
  });
}

export function trackerLabelsKey(connectionId: string, projectId: string) {
  return [...TRACKER_KEY, "labels", connectionId, projectId] as const;
}

export function trackerStaleTime(data: Pick<TrackerTicketsData, "errors"> | undefined): number {
  return data !== undefined && data.errors.length > 0 ? DB_STALE_TIME_MS : TRACKER_STALE_TIME_MS;
}

export function pollWhileRefreshing(query: {
  state: { data: Pick<TrackerTicketsData, "refreshing"> | undefined };
}): number | false {
  return query.state.data?.refreshing === true ? TRACKER_REFRESH_POLL_MS : false;
}

export function shareTrackerLabels(queryClient: QueryClient, data: TrackerTicketsData): void {
  for (const project of data.labels) {
    if (!project.labels.ok || project.past) continue;
    queryClient.setQueryData(
      trackerLabelsKey(project.connection, project.projectId),
      project.labels,
    );
  }
}

export async function rereadTrackerTickets(
  queryClient: QueryClient,
  ws: string | undefined,
): Promise<void> {
  const data = await rereadTickets({ data: { ws } });
  const { queryKey } = trackerTicketsQuery(queryClient, ws);
  await queryClient.invalidateQueries({ queryKey: TRACKER_KEY, refetchType: "none" });
  await queryClient.cancelQueries({ queryKey });
  shareTrackerLabels(queryClient, data);
  queryClient.setQueryData(queryKey, data);
  await queryNotificationsDelivered();
}

export function trackerTicketsQuery(queryClient: QueryClient, ws: string | undefined) {
  return queryOptions({
    queryKey: [...TRACKER_KEY, "tickets", wsKey(ws)],
    queryFn: async () => {
      const data = await getTrackerTickets({ data: { ws } });
      shareTrackerLabels(queryClient, data);
      return data;
    },
    staleTime: (query) => trackerStaleTime(query.state.data),
    refetchInterval: pollWhileRefreshing,
  });
}

export function trackerTicketByKeyQuery(ws: string | undefined, key: string) {
  return queryOptions({
    queryKey: [...TRACKER_KEY, "ticket", wsKey(ws), key],
    queryFn: () => getTrackerTicketByKey({ data: { ws, key } }),
    staleTime: (query) => trackerStaleTime(query.state.data),
  });
}

export function finishedTicketsQuery(
  ws: string | undefined,
  projects: ReadonlyArray<Pick<TicketProjectFacts, "connection" | "projectId">>,
) {
  const projectSet = projects
    .map(({ connection, projectId }) => JSON.stringify([connection, projectId]))
    .toSorted();
  return infiniteQueryOptions({
    queryKey: [...FINISHED_TICKETS_KEY, wsKey(ws), projectSet],
    queryFn: ({ pageParam }): Promise<FinishedTicketsData> =>
      getFinishedTickets({ data: { ws, cursors: pageParam } }),
    initialPageParam: null as FinishedTicketsCursor[] | null,
    getNextPageParam: (last) => (last.next.length === 0 ? undefined : last.next),
    enabled: false,
    staleTime: Infinity,
  });
}
