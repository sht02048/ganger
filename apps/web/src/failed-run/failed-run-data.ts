import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo } from "react";
import type { AssignInput, AssignResult } from "@ganger/app/tickets/assign";
import {
  mergeTicketsPage,
  ticketId as ticketIdOf,
  withFinishedTickets,
} from "@ganger/app/tickets/merge";
import { ASSIGN_REJECT_REASONS, retryOptionOf } from "@ganger/app/tickets/model";
import type { AssignRejectReason, RetryOption } from "@ganger/app/tickets/model";
import { INVALIDATED_KEYS } from "../change-events/invalidation";
import { okOrThrow, rejectionReasonOf, toMutationError } from "../query/mutation-error";
import { assignTicket } from "../server/functions";
import {
  ticketRunsQuery,
  trackerTicketByKeyQuery,
  trackerTicketsQuery,
} from "../tickets/tickets-query";

export interface RetryTarget {
  workspaceId: string;
  ticketId: string;
  ticketKey: string;
}

const LOADING: RetryOption = { kind: "loading" };
const UNREADABLE: RetryOption = { kind: "blocked", reason: "not-found" };

export function useRetryOption(target: RetryTarget | null): RetryOption {
  const queryClient = useQueryClient();
  const ws = target?.workspaceId;
  const enabled = target !== null;
  const runs = useQuery({ ...ticketRunsQuery(ws), enabled });
  const tracker = useQuery({ ...trackerTicketsQuery(queryClient, ws), enabled });
  const ticketId = target?.ticketId ?? null;
  const listed = useMemo(
    () => tracker.data?.tickets.some((t) => ticketIdOf(t.connection, t.key) === ticketId),
    [tracker.data, ticketId],
  );
  const direct = useQuery({
    ...trackerTicketByKeyQuery(ws, target?.ticketKey ?? ""),
    enabled: enabled && listed === false,
  });
  return useMemo(() => {
    if (ticketId === null) return LOADING;
    if (runs.data === undefined || tracker.data === undefined) {
      return runs.isError || tracker.isError ? UNREADABLE : LOADING;
    }
    if (listed === true) return retryOptionOf(mergeTicketsPage(runs.data, tracker.data), ticketId);
    if (direct.data === undefined) return direct.isError ? UNREADABLE : LOADING;
    const found = { ...direct.data, childProgress: {}, next: [] };
    return retryOptionOf(
      mergeTicketsPage(runs.data, withFinishedTickets(tracker.data, [found])),
      ticketId,
    );
  }, [
    ticketId,
    runs.data,
    tracker.data,
    runs.isError,
    tracker.isError,
    listed,
    direct.data,
    direct.isError,
  ]);
}

export function assignResultOf(error: unknown): AssignResult {
  const reason = rejectionReasonOf(error, ASSIGN_REJECT_REASONS);
  if (reason === null) throw toMutationError(error, ASSIGN_REJECT_REASONS);
  return { ok: false, reason };
}

export function useAssignTicket(): (input: AssignInput) => Promise<AssignResult> {
  const queryClient = useQueryClient();
  const assign = useMutation({
    mutationFn: async (input: AssignInput) =>
      okOrThrow<{ runId: string }, AssignRejectReason>(await assignTicket({ data: input })),
    onSuccess: () =>
      Promise.all(
        INVALIDATED_KEYS.assignment.map((queryKey) => queryClient.invalidateQueries({ queryKey })),
      ),
  });
  return (input) =>
    assign.mutateAsync(input).then((result): AssignResult => result, assignResultOf);
}
