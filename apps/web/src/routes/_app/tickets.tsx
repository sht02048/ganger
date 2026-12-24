import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  useSuspenseQuery,
} from "@tanstack/react-query";
import { createFileRoute, redirect, useHydrated } from "@tanstack/react-router";
import { useCallback, useMemo, useRef } from "react";
import { createTranslator } from "use-intl";
import { z } from "zod";
import { trackerProjectKey } from "@ganger/app/runs/conditions";
import type { BulkAssignInput } from "@ganger/app/tickets/assign";
import {
  NO_TRACKER_TICKETS,
  mergeTicketsPage,
  withFinishedTickets,
} from "@ganger/app/tickets/merge";
import { TICKET_VIEWS } from "@ganger/app/tickets/groups";
import { TICKET_FILTERS } from "@ganger/app/tickets/model";
import { INVALIDATED_KEYS } from "../../change-events/invalidation";
import { homeMessages } from "../../home/messages";
import { useDashboardActions } from "../../home/mutations";
import { PanelRunSheet } from "../../home/panel-run-sheet";
import { runPanelQuery } from "../../runs/queries";
import { ScreenMessages, defaultLocale } from "../../i18n";
import { ticketRunTarget } from "../../navigation/back-target";
import { loadRouteQuery, startCachedRouteQuery } from "../../query/route-query";
import { assignTickets, getTicketBlockers } from "../../server/functions";
import { shellQuery, useShell } from "../../shell/shell-query";
import {
  allViewRedirect,
  isAllView,
  shownWorkspaceId,
  useAllViewWorkspace,
  workspaceQuery,
  workspaceSearch,
} from "../../shell/all-view";
import { ticketsMessages } from "../../tickets/messages";
import {
  finishedTicketsQuery,
  rereadTrackerTickets,
  ticketRunsQuery,
  trackerTicketsQuery,
} from "../../tickets/tickets-query";
import { TicketsScreen } from "../../tickets/tickets-screen";
import { useAssignTicket } from "../../failed-run/failed-run-data";
import { ScreenError } from "../../shell/screen-error";

const screenMessages = { ...homeMessages, ...ticketsMessages };

const t = createTranslator({
  locale: defaultLocale,
  messages: ticketsMessages,
  namespace: "tickets",
});

export const Route = createFileRoute("/_app/tickets")({
  errorComponent: ScreenError,
  validateSearch: z.object({
    f: z.enum(TICKET_FILTERS).optional().catch(undefined),
    view: z.enum(TICKET_VIEWS).optional().catch(undefined),
    sel: z.string().optional(),
    q: z.string().optional().catch(undefined),
    run: z.string().optional().catch(undefined),
  }),
  beforeLoad: ({ search, context }) => {
    const target = allViewRedirect(
      "tickets",
      search,
      context.queryClient.getQueryData(shellQuery.queryKey)?.workspaces,
    );
    if (target !== null) {
      throw redirect({
        to: "/tickets",
        search: { ...search, in: target, sel: undefined },
        replace: true,
      });
    }
  },
  loaderDeps: ({ search }) => ({ ws: search.ws, in: search.in }),
  loader: async (load) => {
    const shell = isAllView(load.deps)
      ? await load.context.queryClient.ensureQueryData(shellQuery)
      : undefined;
    const ws = shownWorkspaceId(shell?.workspaces ?? [], load.deps);
    const { queryClient } = load.context;
    const trackerQuery = trackerTicketsQuery(queryClient, ws);
    startCachedRouteQuery(load, trackerQuery);
    await loadRouteQuery(load, ticketRunsQuery(ws));
    return { trackerLoaded: queryClient.getQueryData(trackerQuery.queryKey) !== undefined };
  },
  head: () => ({ meta: [{ title: t("documentTitle") }] }),
  component: TicketsRoute,
});

function TicketsRoute() {
  const search = Route.useSearch();
  const { f, view, sel, q, run } = search;
  const shell = useShell();
  const ws = shownWorkspaceId(shell.workspaces, search);
  const allView = isAllView(search);
  const queryClient = useQueryClient();
  const { data: runs } = useSuspenseQuery(ticketRunsQuery(ws));
  const hydrated = useHydrated();
  const { trackerLoaded } = Route.useLoaderData();
  const { data: trackerData, isFetching } = useQuery({
    ...trackerTicketsQuery(queryClient, ws),
    throwOnError: (_error, query) => hydrated && query.state.data === undefined,
  });
  const tracker = hydrated || trackerLoaded ? trackerData : undefined;
  const finished = useInfiniteQuery(finishedTicketsQuery(ws, runs.projects));
  const finishedPages = finished.data?.pages;
  const page = useMemo(
    () =>
      mergeTicketsPage(
        runs,
        tracker === undefined
          ? NO_TRACKER_TICKETS
          : withFinishedTickets(tracker, finishedPages ?? []),
      ),
    [runs, tracker, finishedPages],
  );
  const navigate = Route.useNavigate();
  const replaceIn = useCallback(
    (workspaceId: string) => {
      void navigate({
        search: (prev) => ({ ...prev, in: workspaceId, sel: undefined }),
        replace: true,
        resetScroll: false,
      });
    },
    [navigate],
  );
  useAllViewWorkspace("tickets", search, shell.workspaces, replaceIn);
  const { data: panelRun } = useQuery({
    ...runPanelQuery(ws, run ?? ""),
    enabled: run !== undefined,
  });
  const panelActions = useDashboardActions();
  const runOpener = useRef<HTMLElement | null>(null);
  const onAssign = useAssignTicket();
  const assignMany = useMutation({
    mutationFn: (input: BulkAssignInput) => assignTickets({ data: input }),
    onSuccess: () =>
      Promise.all(
        INVALIDATED_KEYS.assignment.map((queryKey) => queryClient.invalidateQueries({ queryKey })),
      ),
  });
  return (
    <ScreenMessages messages={screenMessages}>
      <TicketsScreen
        page={page}
        trackerRead={{
          loaded: tracker !== undefined,
          fetching: hydrated && isFetching,
          readAt: tracker?.readAt ?? null,
          refreshing: tracker?.refreshing ?? false,
        }}
        {...(allView && ws !== undefined
          ? {
              allView: {
                workspaces: shell.workspaces,
                workspaceId: ws,
                todo: shell.todo.byWorkspace,
                onPick: (next: string) => {
                  void navigate({ search: (prev) => ({ ...prev, in: next, sel: undefined }) });
                },
              },
            }
          : {})}
        older={{
          readCount:
            finishedPages?.reduce((count, { tickets }) => count + tickets.length, 0) ?? null,
          more:
            tracker !== undefined &&
            page.trackerProjectCount > 0 &&
            (finishedPages === undefined || finished.hasNextPage),
          reading: finished.isFetching,
          failed: finished.isError,
          errors: finishedPages?.at(-1)?.errors ?? [],
          onMore: () => {
            void finished.fetchNextPage();
          },
        }}
        filter={f ?? "all"}
        view={view ?? "grouped"}
        onViewChange={(next) => {
          void navigate({
            search: (prev) => ({ ...prev, view: next === "grouped" ? undefined : next }),
            replace: true,
            resetScroll: false,
          });
        }}
        selectedId={sel}
        onFilterChange={(next) => {
          void navigate({
            search: (prev) => ({ ...prev, f: next === "all" ? undefined : next, sel: undefined }),
            replace: true,
          });
        }}
        onSelect={(id) => {
          void navigate({
            search: (prev) => ({ ...prev, sel: id }),
            replace: true,
            resetScroll: false,
          });
        }}
        onOpenRun={(runId, place) => {
          if (place !== "answer") {
            void navigate(ticketRunTarget(runId, search));
            return;
          }
          runOpener.current =
            document.activeElement instanceof HTMLElement ? document.activeElement : null;
          void navigate({
            search: (prev) => ({ ...prev, run: runId }),
            replace: true,
            resetScroll: false,
          });
        }}
        onOpenRuns={(ticket) => {
          void navigate({
            to: "/runs",
            search: () => ({
              ws,
              project: trackerProjectKey(ticket.connection, ticket.trackerProject.id),
            }),
          });
        }}
        onAssign={onAssign}
        onAssignMany={(input) => assignMany.mutateAsync(input)}
        onAssigned={(id) => {
          void navigate({
            search: (prev) => ({ ...prev, sel: id }),
            replace: true,
            resetScroll: false,
          });
        }}
        onShowInProgress={(id) => {
          void navigate({
            search: (prev) => ({ ...prev, f: "in-progress", sel: id }),
            replace: true,
            resetScroll: false,
          });
        }}
        onClearSelection={() => {
          void navigate({
            search: (prev) => ({ ...prev, sel: undefined }),
            replace: true,
            resetScroll: false,
          });
        }}
        query={q ?? ""}
        onQueryChange={(next) => {
          void navigate({
            search: (prev) => ({ ...prev, q: next === "" ? undefined : next }),
            replace: true,
            resetScroll: false,
          });
        }}
        onReadBlockers={(ticket) =>
          getTicketBlockers({ data: { ws, connection: ticket.connection, key: ticket.key } })
        }
        onReread={async () => {
          await Promise.all([
            rereadTrackerTickets(queryClient, ws),
            finishedPages === undefined ? undefined : finished.refetch(),
          ]);
        }}
      />
      <PanelRunSheet
        selectedId={run}
        panelRun={panelRun}
        actions={panelActions}
        onOpen={(id) => {
          void navigate(ticketRunTarget(id, search));
        }}
        runHref={(id) =>
          `/runs/${encodeURIComponent(id)}${workspaceQuery(workspaceSearch(search))}`
        }
        returnFocus={() => (runOpener.current?.isConnected === true ? runOpener.current : null)}
        onClose={() => {
          void navigate({
            search: (prev) => ({ ...prev, run: undefined }),
            replace: true,
            resetScroll: false,
          });
        }}
      />
    </ScreenMessages>
  );
}
