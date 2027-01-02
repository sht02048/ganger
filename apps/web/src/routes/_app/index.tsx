import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useCallback } from "react";
import { createTranslator } from "use-intl";
import { toRunId } from "@ganger/core";
import type { RunId } from "@ganger/core";
import { z } from "zod";
import { useFreshnessValue } from "../../change-events/subscription";
import { teamLoaders } from "../../team/loaders";
import { useAgedHomePage } from "../../home/aged-page";
import { HomeScreen } from "../../home/home-screen";
import { homeMessages } from "../../home/messages";
import { useDashboardActions } from "../../home/mutations";
import { dashboardQuery } from "../../home/query";
import { ScreenMessages, defaultLocale } from "../../i18n";
import { useFirstDrawKey } from "../../query/first-draw";
import { loadInRequestTimeZone } from "../../query/request-time-zone";
import { loadRouteQuery } from "../../query/route-query";
import { ScreenError } from "../../shell/screen-error";

const t = createTranslator({ locale: defaultLocale, messages: homeMessages, namespace: "home" });

export const Route = createFileRoute("/_app/")({
  errorComponent: ScreenError,
  validateSearch: z.object({
    view: z.enum(["todo"]).optional().catch(undefined),
    run: z.string().optional().catch(undefined),
  }),
  loaderDeps: ({ search }) => ({ ws: search.ws }),
  loader: (load) =>
    loadInRequestTimeZone((timeZone) =>
      loadRouteQuery(load, dashboardQuery(load.deps.ws, timeZone)),
    ),
  head: () => ({ meta: [{ title: t("documentTitle") }] }),
  component: HomeRoute,
});

function HomeRoute() {
  const { ws } = Route.useLoaderDeps();
  const timeZone = Route.useLoaderData({ select: (data) => data.timeZone });
  const { data: loaded, refetch, isFetching } = useSuspenseQuery(dashboardQuery(ws, timeZone));
  const drawKey = useFirstDrawKey(ws, isFetching);
  const readAgainWhenLimitLifts = useCallback(() => {
    void refetch();
  }, [refetch]);
  const stale = useFreshnessValue((status) => status.connection === "down");
  const page = useAgedHomePage(loaded, readAgainWhenLimitLifts, stale);
  const { view, run } = Route.useSearch();
  const navigate = Route.useNavigate();
  const actions = useDashboardActions();
  const changeOpenRun = useCallback(
    (runId: RunId | undefined) => {
      void navigate({
        search: (prev) => ({ ...prev, run: runId }),
        replace: true,
        resetScroll: false,
      });
    },
    [navigate],
  );
  return (
    <ScreenMessages messages={homeMessages}>
      <HomeScreen
        page={page}
        drawKey={drawKey}
        view={view ?? "all"}
        onViewChange={(next) => {
          void navigate({
            search: (prev) => ({ ...prev, view: next === "all" ? undefined : next }),
            replace: true,
            resetScroll: false,
          });
        }}
        onAnswer={actions.onAnswer}
        onHumanCheck={actions.onHumanCheck}
        onDeny={actions.onDeny}
        onControl={actions.onControl}
        onMerge={actions.onMerge}
        onLoadCommits={actions.onLoadCommits}
        onLoadInputHistory={actions.onLoadInputHistory}
        onLoadTimeline={actions.onLoadTimeline}
        teamLoaders={teamLoaders}
        onClearTodo={actions.onClearTodo}
        onCancel={actions.onCancel}
        openRunId={run === undefined ? undefined : toRunId(run)}
        onOpenRunChange={changeOpenRun}
        stale={stale}
      />
    </ScreenMessages>
  );
}
