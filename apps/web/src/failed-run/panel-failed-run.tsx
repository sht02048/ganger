import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo } from "react";
import type { ReactNode } from "react";
import { runDetailMutations, serverRunDetailCalls } from "../run-detail/actions";
import { runDetailQuery } from "../runs/queries";
import { FailedRunActions } from "./failed-run-actions";
import { useAssignTicket, useRetryOption } from "./failed-run-data";
import { PanelFailedRunContext } from "./panel-failed-run-context";
import type { PanelFailedRunProps } from "./panel-failed-run-context";

function noLogRequest(): void {}

export function PanelFailedRunActions({ run, leading, focusFallback }: PanelFailedRunProps) {
  const queryClient = useQueryClient();
  const detail = useQuery(runDetailQuery(run.id));
  const offer = detail.data?.kind === "found" ? detail.data.run.continueOffer : null;
  const retry = useRetryOption({
    workspaceId: run.workspace.id,
    ticketId: run.ticketId,
    ticketKey: run.ticketKey,
  });
  const onAssign = useAssignTicket();
  const mutations = useMemo(
    () =>
      runDetailMutations(
        { queryClient, calls: serverRunDetailCalls, logRequested: noLogRequest },
        run.id,
      ),
    [queryClient, run.id],
  );
  const continueRun = useMutation(mutations.continueRun);
  return (
    <FailedRunActions
      offer={offer}
      retry={retry}
      onContinue={async (message) => {
        await continueRun.mutateAsync(message);
      }}
      onAssign={onAssign}
      focusFallback={focusFallback}
      leading={leading}
    />
  );
}

export function PanelFailedRunProvider({ children }: { children: ReactNode }) {
  return <PanelFailedRunContext value={PanelFailedRunActions}>{children}</PanelFailedRunContext>;
}
