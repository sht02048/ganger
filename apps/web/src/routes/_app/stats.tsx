import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, redirect, useRouter } from "@tanstack/react-router";
import { useCallback } from "react";
import { conditionsForStatsGroup } from "@ganger/app/runs/conditions";
import { createTranslator } from "use-intl";
import { z } from "zod";
import { ScreenMessages, defaultLocale } from "../../i18n";
import { loadInRequestTimeZone } from "../../query/request-time-zone";
import { loadRouteQuery } from "../../query/route-query";
import { statsMessages } from "../../stats/messages";
import { statsQuery } from "../../stats/query";
import {
  DEFAULT_STATS_PERIOD_DAYS,
  STATS_DIMENSIONS,
  statsPeriodDaysSchema,
} from "@ganger/app/stats/model";
import { StatsScreen } from "../../stats/stats-screen";
import { shellQuery, useShell } from "../../shell/shell-query";
import {
  allViewRedirect,
  isAllView,
  shownWorkspaceId,
  useAllViewWorkspace,
  workspaceSearch,
} from "../../shell/all-view";
import { ScreenError } from "../../shell/screen-error";

const t = createTranslator({ locale: defaultLocale, messages: statsMessages, namespace: "stats" });

export const Route = createFileRoute("/_app/stats")({
  errorComponent: ScreenError,
  validateSearch: z.object({
    by: z.enum(STATS_DIMENSIONS).optional().catch(undefined),
    days: statsPeriodDaysSchema.optional().catch(undefined),
  }),
  beforeLoad: ({ search, context }) => {
    const target = allViewRedirect(
      "stats",
      search,
      context.queryClient.getQueryData(shellQuery.queryKey)?.workspaces,
    );
    if (target !== null) {
      throw redirect({ to: "/stats", search: { ...search, in: target }, replace: true });
    }
  },
  loaderDeps: ({ search }) => ({
    ws: search.ws,
    in: search.in,
    days: search.days ?? DEFAULT_STATS_PERIOD_DAYS,
  }),
  loader: async (load) => {
    const shell = isAllView(load.deps)
      ? await load.context.queryClient.ensureQueryData(shellQuery)
      : undefined;
    const ws = shownWorkspaceId(shell?.workspaces ?? [], load.deps);
    return loadInRequestTimeZone((timeZone) =>
      loadRouteQuery(load, statsQuery(ws, load.deps.days, timeZone)),
    );
  },
  head: () => ({ meta: [{ title: t("documentTitle") }] }),
  component: StatsRoute,
});

function StatsRoute() {
  const { days } = Route.useLoaderDeps();
  const search = Route.useSearch();
  const shell = useShell();
  const ws = shownWorkspaceId(shell.workspaces, search);
  const place = workspaceSearch(search);
  const timeZone = Route.useLoaderData({ select: (data) => data.timeZone });
  const { data: page } = useSuspenseQuery(statsQuery(ws, days, timeZone));
  const { by } = search;
  const navigate = Route.useNavigate();
  const router = useRouter();
  const replaceIn = useCallback(
    (workspaceId: string) => {
      void navigate({
        search: (prev) => ({ ...prev, in: workspaceId }),
        replace: true,
        resetScroll: false,
      });
    },
    [navigate],
  );
  useAllViewWorkspace("stats", search, shell.workspaces, replaceIn);
  return (
    <ScreenMessages messages={statsMessages}>
      <StatsScreen
        page={page}
        {...(isAllView(search) && ws !== undefined
          ? {
              allView: {
                workspaces: shell.workspaces,
                workspaceId: ws,
                todo: shell.todo.byWorkspace,
                onPick: (next: string) => {
                  void navigate({ search: (prev) => ({ ...prev, in: next }) });
                },
              },
            }
          : {})}
        dimension={by ?? "runner"}
        onDimensionChange={(next) => {
          void navigate({
            search: (prev) => ({ ...prev, by: next === "runner" ? undefined : next }),
            replace: true,
          });
        }}
        onPeriodChange={(next) => {
          void navigate({
            search: (prev) => ({
              ...prev,
              days: next === DEFAULT_STATS_PERIOD_DAYS ? undefined : next,
            }),
            replace: true,
          });
        }}
        runsHref={(dimension, key, days) =>
          router.buildLocation({
            to: "/runs",
            search: { ...place, ...conditionsForStatsGroup(dimension, key, days) },
          }).href
        }
        onOpenRuns={(dimension, key, days) => {
          void navigate({
            to: "/runs",
            search: { ...place, ...conditionsForStatsGroup(dimension, key, days) },
          });
        }}
        failedRunsHref={(days) =>
          router.buildLocation({ to: "/runs", search: { ...place, view: "problem", days } }).href
        }
        onOpenFailedRuns={(days) => {
          void navigate({ to: "/runs", search: { ...place, view: "problem", days } });
        }}
      />
    </ScreenMessages>
  );
}
