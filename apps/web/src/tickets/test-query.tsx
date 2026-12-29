import { QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import type { TicketRun, TicketsPage } from "@ganger/app/tickets/model";
import { createQueryClient } from "../query/query-client";
import { ticketRunHistoryQuery } from "./tickets-query";

export function WithRunHistories({
  page,
  histories = {},
  children,
}: {
  page: TicketsPage;
  histories?: Readonly<Record<string, ReadonlyArray<TicketRun>>>;
  children: ReactNode;
}) {
  const queryClient = createQueryClient();
  if (page.workspace.kind === "one") {
    for (const ticket of page.tickets) {
      const runs = histories[ticket.key] ?? (ticket.lastRun === null ? [] : [ticket.lastRun]);
      queryClient.setQueryData(
        ticketRunHistoryQuery(page.workspace.workspace.id, ticket).queryKey,
        [...runs],
      );
    }
  }
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
}
