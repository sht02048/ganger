import { queryOptions } from "@tanstack/react-query";
import type { QueryKey } from "@tanstack/react-query";
import type { RunId } from "@ganger/core";
import type { RunBoardConditions, RunListView } from "@ganger/app/runs/board";
import { CONTROL_POLL_MS } from "../home/query";
import { RUNNERS_LIST_KEY } from "../runners/runners-query";
import { getRunDetail, getPanelRun, getRunsPage } from "../server/functions";
import { SHELL_KEY } from "../shell/shell-query";
import { TICKET_RUNS_KEY } from "../tickets/tickets-query";

export const runsListKey = ["runs", "list"] as const;

export function runDetailKey(runId: string) {
  return ["runs", "detail", runId] as const;
}

export function keysChangedByRunWrite(runId: RunId): ReadonlyArray<QueryKey> {
  return [
    SHELL_KEY,
    runDetailKey(runId),
    runsListKey,
    ["dashboard"],
    ["stats"],
    TICKET_RUNS_KEY,
    RUNNERS_LIST_KEY,
    ["settings"],
  ];
}

export interface RunsListParams extends RunBoardConditions {
  ws: string | undefined;
  ended: number;
  view?: RunListView;
  failedOnly?: boolean;
}

export function runsListQuery(params: RunsListParams, timeZone: string) {
  const { ws, ...rest } = params;
  return queryOptions({
    queryKey: [...runsListKey, { ws: ws ?? "", ...rest }, timeZone] as const,
    queryFn: () => getRunsPage({ data: ws === undefined ? rest : { ...rest, ws } }),
  });
}

export function runPanelQuery(ws: string | undefined, runId: string) {
  return queryOptions({
    queryKey: [...runsListKey, "panel", ws ?? "", runId] as const,
    queryFn: () => getPanelRun({ data: ws === undefined ? { runId } : { ws, runId } }),
    refetchInterval: (query) =>
      query.state.data?.run.control?.status === "pending" ? CONTROL_POLL_MS : false,
  });
}

export function runDetailQuery(runId: string) {
  return queryOptions({
    queryKey: runDetailKey(runId),
    queryFn: () => getRunDetail({ data: { runId } }),
  });
}
