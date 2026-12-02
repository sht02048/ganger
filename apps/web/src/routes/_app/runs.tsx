import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { useCallback, useDeferredValue } from "react";
import { createTranslator } from "use-intl";
import { z } from "zod";
import { ScreenMessages, defaultLocale } from "../../i18n";
import { backState } from "../../navigation/back-target";
import {
  DEFAULT_ENDED_DAYS,
  ENDED_VIEWS,
  pickBoardConditions,
  runBoardDaysSchema,
} from "@ganger/app/runs/board";
import type { RunBoardDays } from "@ganger/app/runs/board";
import { runConditionsSearch } from "@ganger/app/runs/conditions";
import { runsMessages } from "../../runs/messages";
import { ENDED_RUNS_PAGE_SIZE, MAX_ENDED_RUNS } from "@ganger/app/runs/model";
import { RunsScreen } from "../../runs/runs-screen";
import type { ClearableCondition } from "../../runs/runs-screen";
import { useFirstDrawKey } from "../../query/first-draw";
import { loadInRequestTimeZone } from "../../query/request-time-zone";
import { loadRouteQuery } from "../../query/route-query";
import { runnerRunsHref } from "../../runs/hrefs";
import { runsBoardRunQuery, runsListQuery } from "../../runs/queries";
import { shellQuery, useShell } from "../../shell/shell-query";
import {
  allViewRedirect,
  isAllView,
  shownWorkspaceId,
  useAllViewWorkspace,
  workspaceQuery,
  workspaceSearch,
} from "../../shell/all-view";
import { ScreenError } from "../../shell/screen-error";

const t = createTranslator({ locale: defaultLocale, messages: runsMessages, namespace: "runs" });

export const Route = createFileRoute("/_app/runs")({
  errorComponent: ScreenError,
  validateSearch: z.object({
    f: z.literal("failed").optional().catch(undefined),
    view: z.enum(ENDED_VIEWS).optional().catch(undefined),
    sel: z.string().optional(),
    ended: z.number().int().min(1).max(MAX_ENDED_RUNS).optional().catch(undefined),
    ...runConditionsSearch,
    days: runBoardDaysSchema.optional().catch(undefined),
  }),
  beforeLoad: ({ search, context }) => {
    const target = allViewRedirect(
      "runs",
      search,
      context.queryClient.getQueryData(shellQuery.queryKey)?.workspaces,
    );
    if (target !== null) {
      throw redirect({
        to: "/runs",
        search: { ...search, in: target, sel: undefined },
        replace: true,
      });
    }
  },
  loaderDeps: ({ search }) => ({
    ws: search.ws,
    in: search.in,
    list: {
      ended: search.ended,
      ...(search.view === undefined ? {} : { view: search.view }),
      ...(search.f === undefined ? {} : { failedOnly: true }),
      ...pickBoardConditions(search),
    },
  }),
  loader: async (load) => {
    const shell = isAllView(load.deps)
      ? await load.context.queryClient.ensureQueryData(shellQuery)
      : undefined;
    const { list } = load.deps;
    const ws = shownWorkspaceId(shell?.workspaces ?? [], load.deps);
    return loadInRequestTimeZone((timeZone) =>
      loadRouteQuery(
        load,
        runsListQuery({ ...list, ws, ended: list.ended ?? ENDED_RUNS_PAGE_SIZE }, timeZone),
      ),
    );
  },
  head: () => ({ meta: [{ title: t("documentTitle") }] }),
  component: RunsRoute,
});

function RunsRoute() {
  const { list } = Route.useLoaderDeps();
  const search = Route.useSearch();
  const shell = useShell();
  const ws = shownWorkspaceId(shell.workspaces, search);
  const allView = isAllView(search);
  const timeZone = useDeferredValue(Route.useLoaderData({ select: (data) => data.timeZone }));
  const { data: page, isFetching } = useSuspenseQuery(
    runsListQuery({ ...list, ws, ended: list.ended ?? ENDED_RUNS_PAGE_SIZE }, timeZone),
  );
  const drawKey = useFirstDrawKey(ws, isFetching);
  const { sel, ended, runner } = search;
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
  useAllViewWorkspace("runs", search, shell.workspaces, replaceIn);
  const nextEnded = (ended ?? ENDED_RUNS_PAGE_SIZE) + ENDED_RUNS_PAGE_SIZE;
  const { data: selectedRun } = useQuery({
    ...runsBoardRunQuery(ws, sel ?? ""),
    enabled: sel !== undefined,
  });
  const narrow = (change: {
    view?: (typeof ENDED_VIEWS)[number];
    days?: RunBoardDays | undefined;
    runner?: string | undefined;
  }) => {
    void navigate({
      search: (prev) => ({ ...prev, ...change, ended: undefined }),
      replace: true,
      resetScroll: false,
    });
  };
  return (
    <ScreenMessages messages={runsMessages}>
      <RunsScreen
        page={page}
        drawKey={drawKey}
        {...(allView && ws !== undefined
          ? {
              allView: {
                workspaces: shell.workspaces,
                workspaceId: ws,
                todo: shell.todo.byWorkspace,
                onPick: (next: string) => {
                  void navigate({
                    search: (prev) => ({
                      ...prev,
                      in: next,
                      sel: undefined,
                      ended: undefined,
                      view: undefined,
                      f: undefined,
                      project: undefined,
                      agent: undefined,
                    }),
                  });
                },
              },
            }
          : {})}
        selectedId={sel}
        selectedRun={selectedRun ?? null}
        runnerId={runner}
        onSelect={(id) => {
          void navigate({
            search: (prev) => ({ ...prev, sel: id }),
            replace: true,
            resetScroll: false,
          });
        }}
        onOpen={(id) => {
          void navigate({
            to: "/runs/$runId",
            params: { runId: id },
            search: workspaceSearch(search),
            state: backState("runs"),
          });
        }}
        onOpenRunnerRuns={(workspaceId, runnerId) => {
          void navigate({ search: { ...workspaceSearch(search, workspaceId), runner: runnerId } });
        }}
        runnerRunsHref={(workspaceId, runnerId) =>
          runnerRunsHref(workspaceSearch(search, workspaceId), runnerId)
        }
        onEndedViewChange={(view) => narrow({ view })}
        onPeriodChange={(days) => narrow({ days: days === DEFAULT_ENDED_DAYS ? undefined : days })}
        onRunnerChange={(next) => narrow({ runner: next })}
        {...(nextEnded > MAX_ENDED_RUNS
          ? {}
          : {
              onShowMoreEnded: () => {
                void navigate({
                  search: (prev) => ({ ...prev, ended: nextEnded }),
                  replace: true,
                  resetScroll: false,
                });
              },
            })}
        onClearConditions={(keys: ReadonlyArray<ClearableCondition>) => {
          void navigate({
            search: (prev) => ({
              ...prev,
              ...Object.fromEntries(keys.map((key) => [key, undefined])),
              sel: undefined,
              ended: undefined,
            }),
            replace: true,
          });
        }}
        runHref={(id) =>
          `/runs/${encodeURIComponent(id)}${workspaceQuery(workspaceSearch(search))}`
        }
      />
    </ScreenMessages>
  );
}
