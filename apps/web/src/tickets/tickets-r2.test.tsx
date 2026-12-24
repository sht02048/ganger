import { describe, expect, it } from "vitest";
import domain from "../../messages/ko/domain.json" with { type: "json" };
import { renderWithMessages } from "../testing/render";
import { loadTicketsPage } from "@ganger/app/tickets/load";
import type { TicketView, TicketsPage } from "@ganger/app/tickets/model";
import { ticketsMessages } from "./messages";
import { mapRun, now, setupTickets } from "./test-fixtures";
import { WithRunHistories } from "./test-query";
import { TicketsScreen } from "./tickets-screen";

const messages = ticketsMessages.tickets;
const noop = () => {};

function render(page: TicketsPage, selectedId?: string) {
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

const text = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
const listOf = (html: string) => html.split("<aside")[0] ?? "";
const panelOf = (html: string) => html.split("<aside")[1] ?? "";

function rowOf(html: string, key: string): string {
  return (
    listOf(html)
      .split('role="listitem"')
      .slice(1)
      .find((chunk) => new RegExp(`${key}(?!\\d)`).test(text(chunk))) ?? ""
  );
}

function runsSectionOf(panel: string): string {
  const start = panel.indexOf(`>${messages.panel.runs}<`);
  return start === -1 ? "" : panel.slice(start);
}

function lastRunCardOf(panel: string): string {
  const start = panel.indexOf(messages.panel.lastRun);
  const end = panel.indexOf(`>${messages.panel.relations}<`);
  return start === -1 ? "" : panel.slice(start, end);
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

describe("패널 런 목록의 이름(GAN-139 K1)", () => {
  it("처리할 일 종류를 아는 기다림은 런 목록 줄도 런 카드 알약과 같은 Question·Permission·Human Check를 쓴다", async () => {
    const page = await loaded();
    const kinds = ["question", "permission", "human-check"] as const;
    for (const kind of kinds) {
      const waiting = change(page, "ACME-5", (ticket) => ({
        ...ticket,
        lastRun: mapRun(ticket.lastRun, (run) =>
          run.state === "waiting-for-input"
            ? { ...run, waitingOn: kind, awaitsOperator: true }
            : run,
        ),
      }));
      const panel = panelOf(render(waiting, idOf(page, "ACME-5")));
      const name = domain.attention[kind];
      expect(text(lastRunCardOf(panel))).toContain(name);
      expect(text(runsSectionOf(panel))).toContain(`${name} ·`);
      expect(text(runsSectionOf(panel))).not.toContain(domain.runState["waiting-for-input"]);
    }
  });
});

describe("트래커에서 끝난 티켓의 런 칸(GAN-139 K7)", () => {
  it("런 없이 Done·Canceled인 티켓은 모두 탭 런 칸과 패널에서 할당 전이라고 하지 않는다", async () => {
    const page = await loaded();
    const open = render(page, idOf(page, "ACME-6"));
    expect(text(rowOf(open, "ACME-6"))).toContain(messages.unassigned);
    expect(text(panelOf(open))).toContain(messages.panel.next.unassigned);

    for (const category of ["completed", "canceled"] as const) {
      const closed = change(page, "ACME-6", (ticket) => ({
        ...ticket,
        trackerState: { name: category === "completed" ? "Done" : "Canceled", category },
      }));
      const html = render(closed, idOf(page, "ACME-6"));
      const row = text(rowOf(html, "ACME-6"));
      const panel = text(panelOf(html));
      expect(row).not.toContain(messages.unassigned);
      expect(panel).not.toContain(messages.unassigned);
      expect(panel).not.toContain(messages.panel.next.unassigned);
      expect(panel).not.toContain(messages.panel.noRun);
      expect(panel).toContain(messages.panel.noRunClosed);
      expect(panel).toContain(messages.panel.next.closed);
    }
  });

  it("끝난 티켓 문구는 할당을 권하지 않는 중립 문장이다", () => {
    expect(messages.panel.noRunClosed).toBe("런이 없어요");
    expect(messages.panel.next.closed).toBe("트래커에서 끝난 티켓이에요. 할당하지 않아도 돼요.");
  });
});
