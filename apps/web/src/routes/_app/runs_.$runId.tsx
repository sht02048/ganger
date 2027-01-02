import { useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, useLocation, useRouter } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { createTranslator } from "use-intl";
import { ScreenMessages, defaultLocale } from "../../i18n";
import { loadRouteQuery } from "../../query/route-query";
import {
  LOG_POLL_LIMIT,
  fetchCountOf,
  runDetailPollMs,
  useRunDetailMutations,
} from "../../run-detail/actions";
import { runMessages } from "../../run-detail/messages";
import {
  RUN_ANSWER_HASH,
  RUN_LOG_HASH,
  agentOfRunHash,
  backTargetOf,
  originOfHistoryState,
} from "../../navigation/back-target";
import { RunDetailScreen } from "../../run-detail/run-detail-screen";
import { runDetailRunnerHref } from "../../runs/hrefs";
import { runDetailQuery } from "../../runs/queries";
import type { RunDetailPage } from "@ganger/app/run-detail/model";
import { ScreenError } from "../../shell/screen-error";
import { useAssignTicket, useRetryOption } from "../../failed-run/failed-run-data";
import type { RetryTarget } from "../../failed-run/failed-run-data";
import { teamLoaders } from "../../team/loaders";
import { workspaceQuery, workspaceSearch } from "../../shell/all-view";

const t = createTranslator({ locale: defaultLocale, messages: runMessages, namespace: "run" });

export const Route = createFileRoute("/_app/runs_/$runId")({
  errorComponent: ScreenError,
  loader: (load) => loadRouteQuery(load, runDetailQuery(load.params.runId)),
  head: ({ loaderData }) => ({
    meta: [
      {
        title:
          loaderData?.kind === "found"
            ? t("documentTitle", { ticket: loaderData.run.ticketKey })
            : t("documentTitleNotFound"),
      },
    ],
  }),
  component: RunDetailRoute,
});

function useFetchCount(runId: string): () => number {
  const queryClient = useQueryClient();
  return useCallback(() => {
    const state = queryClient.getQueryState(runDetailQuery(runId).queryKey);
    return state === undefined ? 0 : fetchCountOf(state);
  }, [queryClient, runId]);
}

function controlPending(page: RunDetailPage): boolean {
  return page.kind === "found" && page.run.control?.status === "pending";
}

function failedRetryTarget(page: RunDetailPage): RetryTarget | null {
  if (page.kind !== "found") return null;
  const { run } = page;
  if (run.status.state !== "ended" || run.status.summary !== "failed") return null;
  return { workspaceId: run.workspace.id, ticketId: run.ticketId, ticketKey: run.ticketKey };
}

function RunDetailRoute() {
  const { runId } = Route.useParams();
  return <RunDetail key={runId} runId={runId} />;
}

function RunDetail({ runId }: { runId: string }) {
  const search = Route.useSearch();
  const fetchCount = useFetchCount(runId);
  const [logPollsFrom, setLogPollsFrom] = useState(fetchCount);
  const logRequested = useCallback(() => setLogPollsFrom(fetchCount()), [fetchCount]);
  const { data: page } = useSuspenseQuery({
    ...runDetailQuery(runId),
    refetchInterval: (query) =>
      query.state.data === undefined
        ? false
        : runDetailPollMs(query.state.data, fetchCountOf(query.state) - logPollsFrom),
  });
  const { actions, openLog } = useRunDetailMutations(runId, logRequested);
  const retry = useRetryOption(failedRetryTarget(page));
  const onAssign = useAssignTicket();

  useEffect(() => {
    openLog();
  }, [openLog]);

  const router = useRouter();
  const historyOrigin = useLocation({ select: (location) => originOfHistoryState(location.state) });
  const openAtAnswer = useLocation({ select: (location) => location.hash === RUN_ANSWER_HASH });
  const openAtLog = useLocation({ select: (location) => location.hash === RUN_LOG_HASH });
  const openAgent = useLocation({ select: (location) => agentOfRunHash(location.hash) });
  const backTarget = backTargetOf(historyOrigin);
  const query = workspaceQuery(workspaceSearch(search));
  return (
    <ScreenMessages messages={runMessages}>
      <RunDetailScreen
        page={page}
        openAtAnswer={openAtAnswer}
        openAtLog={openAtLog}
        openAgent={openAgent}
        teamLoaders={teamLoaders}
        {...(backTarget.kind === "history"
          ? { back: { origin: backTarget.origin, go: () => router.history.back() } }
          : {})}
        runsHref={`/runs${query}`}
        runHref={(id) => `/runs/${encodeURIComponent(id)}${query}`}
        runnerHref={(id) => runDetailRunnerHref(page, search, id)}
        logStalled={!controlPending(page) && fetchCount() - logPollsFrom >= LOG_POLL_LIMIT}
        retry={retry}
        onAssign={onAssign}
        {...actions}
      />
    </ScreenMessages>
  );
}
