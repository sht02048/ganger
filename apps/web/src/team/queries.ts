import { useQuery, useQueryClient } from "@tanstack/react-query";
import { withNewPosts } from "@ganger/app/team/model";
import type { RunTeamView, TeamBoardRead, TeamBoardView } from "@ganger/app/team/model";
import type { RunId } from "@ganger/core";
import { OWN_ERRORS_META } from "../change-events/subscription";
import { TIME_TEXT_TICK_MS } from "../home/aged-page";
import { runDetailKey } from "../runs/run-detail-key";

export const BOARD_READ_INTERVAL_MS = 4_000;

export interface TeamLoaders {
  onLoadTeam: (runId: RunId) => Promise<RunTeamView | null>;
  onLoadBoard: (runId: RunId, after: number) => Promise<TeamBoardRead>;
}

interface WatchedRun {
  runId: RunId;
  ended: boolean;
  open: boolean;
}

export interface RunTeamQuery {
  team: RunTeamView | null | undefined;
  failed: boolean;
  retry: () => void;
}

export function useRunTeam(
  { runId, ended, open }: WatchedRun,
  onLoad: TeamLoaders["onLoadTeam"],
): RunTeamQuery {
  const query = useQuery({
    queryKey: [...runDetailKey(runId), "team"],
    queryFn: () => onLoad(runId),
    enabled: open,
    staleTime: 0,
    refetchInterval: ended ? false : TIME_TEXT_TICK_MS,
  });
  return { team: query.data, failed: query.isError, retry: () => void query.refetch() };
}

interface ReadBoard extends TeamBoardView {
  readAfterEnd: boolean;
}

export interface TeamBoardQuery {
  board: TeamBoardView | null | undefined;
  unreadable: boolean;
}

export function teamBoardKey(runId: RunId) {
  return ["team-board", runId] as const;
}

export function useTeamBoard(
  { runId, ended, open }: WatchedRun,
  onLoad: TeamLoaders["onLoadBoard"],
): TeamBoardQuery {
  const queryClient = useQueryClient();
  const queryKey = teamBoardKey(runId);
  const query = useQuery({
    queryKey,
    queryFn: async (): Promise<ReadBoard | null> => {
      const seen = queryClient.getQueryData<ReadBoard | null>(queryKey) ?? undefined;
      const read = await onLoad(runId, seen?.lastSeq ?? 0);
      switch (read.kind) {
        case "none":
          return null;
        case "unreadable":
          throw new Error("team board unreadable");
        case "read":
          return { ...withNewPosts(seen, read), readAfterEnd: ended };
      }
    },
    enabled: open,
    staleTime: 0,
    retry: false,
    meta: OWN_ERRORS_META,
    refetchInterval: ({ state }) =>
      ended && state.status === "success" && state.data?.readAfterEnd !== false
        ? false
        : BOARD_READ_INTERVAL_MS,
  });
  return {
    board: query.data,
    unreadable: query.isError || (query.isPending && query.errorUpdateCount > 0),
  };
}
