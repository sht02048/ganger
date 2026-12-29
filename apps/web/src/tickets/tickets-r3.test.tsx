import { describe, expect, it } from "vitest";
import { renderWithMessages } from "../testing/render";
import { loadTicketsPage } from "@ganger/app/tickets/load";
import type { TicketView, TicketsPage } from "@ganger/app/tickets/model";
import { ticketsMessages } from "./messages";
import { now, setupTickets } from "./test-fixtures";
import { WithRunHistories } from "./test-query";
import { TicketsScreen } from "./tickets-screen";

const messages = ticketsMessages.tickets;
const noop = () => {};

function render(page: TicketsPage, selectedId: string) {
  return renderWithMessages(
    <WithRunHistories page={page}>
      <TicketsScreen
        page={page}
        filter="all"
        view="grouped"
        selectedId={selectedId}
        query=""
        onQueryChange={noop}
        onFilterChange={noop}
        onSelect={noop}
        onOpenRun={noop}
        onOpenRuns={noop}
        onAssign={() => Promise.resolve({ ok: false, reason: "active-run" })}
        onAssignMany={() => Promise.resolve({ results: [] })}
        onAssigned={noop}
        onShowInProgress={noop}
        onClearSelection={noop}
        onReadBlockers={() => Promise.resolve({ ok: true, blockers: [] })}
        onReread={() => Promise.resolve()}
      />
    </WithRunHistories>,
    ticketsMessages,
  );
}

const panelOf = (html: string) => html.split("<aside")[1] ?? "";

function variantOf(panel: string, label: string): string | null {
  const button = [...panel.matchAll(/<button[^>]*>(?:(?!<\/button>)[^])*<\/button>/g)]
    .map(([html]) => html)
    .find((html) => html.replace(/<[^>]+>/g, "").trim() === label);
  return button === undefined ? null : (/data-variant="([^"]+)"/.exec(button)?.[1] ?? null);
}

async function loaded(): Promise<TicketsPage> {
  const { context } = setupTickets();
  return loadTicketsPage(context, undefined, now);
}

function change(page: TicketsPage, key: string, edit: (ticket: TicketView) => TicketView) {
  return {
    ...page,
    tickets: page.tickets.map((ticket) => (ticket.key === key ? edit(ticket) : ticket)),
  };
}

function idOf(page: TicketsPage, key: string): string {
  return page.tickets.find((ticket) => ticket.key === key)?.id ?? "";
}

describe("끝난 티켓 패널의 할당 버튼 무게(GAN-146 S3)", () => {
  it("마지막 런이 Succeeded인 티켓의 다시 맡기기는 보조, Failed면 주 버튼이다", async () => {
    const page = await loaded();
    expect(variantOf(panelOf(render(page, idOf(page, "ACME-1"))), messages.panel.reassign)).toBe(
      "secondary",
    );
    expect(variantOf(panelOf(render(page, idOf(page, "ACME-2"))), messages.panel.reassign)).toBe(
      "primary",
    );
  });

  it("트래커에서 끝난(Done·Canceled) 티켓의 할당하기는 보조, 할 일이 남은 티켓은 주 버튼이다", async () => {
    const page = await loaded();
    expect(variantOf(panelOf(render(page, idOf(page, "ACME-6"))), messages.panel.assign)).toBe(
      "primary",
    );
    for (const category of ["completed", "canceled"] as const) {
      const closed = change(page, "ACME-6", (ticket) => ({
        ...ticket,
        trackerState: { name: category === "completed" ? "Done" : "Canceled", category },
      }));
      const panel = panelOf(render(closed, idOf(page, "ACME-6")));
      expect(variantOf(panel, messages.panel.assign)).toBe("secondary");
      expect(panel).not.toContain('data-variant="primary"');
    }
    const failedButDone = change(page, "ACME-2", (ticket) => ({
      ...ticket,
      trackerState: { name: "Done", category: "completed" },
    }));
    expect(
      variantOf(panelOf(render(failedButDone, idOf(page, "ACME-2"))), messages.panel.reassign),
    ).toBe("secondary");
  });
});
