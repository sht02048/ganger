// @vitest-environment jsdom
import { QueryClientProvider } from "@tanstack/react-query";
import type { QueryClient } from "@tanstack/react-query";
import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import type { Root } from "react-dom/client";
import { IntlProvider } from "use-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ticketId } from "@ganger/app/tickets/merge";
import type { TicketFilter, TicketRun, TicketView, TicketsPage } from "@ganger/app/tickets/model";
import { DEFAULT_TIME_ZONE } from "@ganger/app/time-zone";
import { invalidatedKeysOf } from "../change-events/invalidation";
import { queryClientTarget } from "../change-events/subscription";
import { appMessages, defaultLocale } from "../i18n";
import { createQueryClient } from "../query/query-client";
import { ticketsMessages } from "./messages";
import { TicketsScreen } from "./tickets-screen";
import type { OlderTickets, TrackerListRead } from "./tickets-screen";

interface HistoryInput {
  data: { ws: string; connection: string; key: string };
}

const server = vi.hoisted(() => ({
  getTicketRunHistory: vi.fn<(input: HistoryInput) => Promise<TicketRun[]>>(),
}));
vi.mock("../server/functions", () => server);

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
Object.assign(Element.prototype, { getAnimations: () => [], scrollIntoView: () => {} });
Object.assign(globalThis, {
  ResizeObserver: class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
});

const noop = () => {};
const workspaces = [
  { id: "ws-commerce", name: "Acme Commerce" },
  { id: "ws-labs", name: "Acme Labs" },
];
const page: TicketsPage = {
  workspace: { kind: "one", workspace: { id: "ws-labs", name: "Acme Labs" } },
  tickets: [],
  childProgress: {},
  runners: [],
  agents: [],
  errors: [],
  truncated: [],
  trackerProjectCount: 1,
};

let container: HTMLDivElement;
let root: Root;
let queryClient: QueryClient;

beforeEach(() => {
  server.getTicketRunHistory.mockReset().mockResolvedValue([]);
  queryClient = createQueryClient();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("전체 보기의 Workspace 탭 누르기(GAN-30)", () => {
  it("탭을 누르면 그 Workspace id로 고른다", () => {
    const onPick = vi.fn<(workspaceId: string) => void>();
    act(() => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <IntlProvider
            locale={defaultLocale}
            messages={{ ...appMessages, ...ticketsMessages }}
            timeZone={DEFAULT_TIME_ZONE}
          >
            <TicketsScreen
              page={page}
              allView={{ workspaces, workspaceId: "ws-labs", todo: {}, onPick }}
              filter="all"
              selectedId={undefined}
              onFilterChange={noop}
              onSelect={noop}
              onOpenRun={noop}
              onOpenRuns={noop}
              onAssign={() => Promise.resolve({ ok: false, reason: "active-run" })}
              onAssignMany={() => Promise.resolve({ results: [] })}
              onAssigned={noop}
              onReadBlockers={() => Promise.resolve({ ok: true, blockers: [] })}
              onReread={() => Promise.resolve()}
            />
          </IntlProvider>
        </QueryClientProvider>,
      );
    });
    const tabs = [
      ...container.querySelectorAll<HTMLElement>('[aria-label="Workspace 고르기"] [role="tab"]'),
    ];
    expect(tabs.map((tab) => tab.textContent)).toEqual(["Acme Commerce", "Acme Labs"]);
    act(() => tabs[0]?.click());
    expect(onPick).toHaveBeenCalledWith("ws-commerce");
  });
});

describe("주소에 sel이 없을 때 고른 티켓(GAN-146 S10)", () => {
  function show(
    shown: TicketsPage,
    selectedId: string | undefined,
    onSelect: (id: string) => void,
  ) {
    act(() => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <IntlProvider
            locale={defaultLocale}
            messages={{ ...appMessages, ...ticketsMessages }}
            timeZone={DEFAULT_TIME_ZONE}
          >
            <TicketsScreen
              page={shown}
              filter="all"
              selectedId={selectedId}
              onFilterChange={noop}
              onSelect={onSelect}
              onOpenRun={noop}
              onOpenRuns={noop}
              onAssign={() => Promise.resolve({ ok: false, reason: "active-run" })}
              onAssignMany={() => Promise.resolve({ results: [] })}
              onAssigned={noop}
              onReadBlockers={() => Promise.resolve({ ok: true, blockers: [] })}
              onReread={() => Promise.resolve()}
            />
          </IntlProvider>
        </QueryClientProvider>,
      );
    });
  }

  it("고를 티켓이 없으면 sel 을 쓰지 않고 빈 안내를 보인다(GAN-139 K4)", () => {
    const onSelect = vi.fn<(id: string) => void>();
    show(page, undefined, onSelect);
    expect(onSelect).not.toHaveBeenCalled();
    expect(container.textContent).toContain(ticketsMessages.tickets.panel.empty);
  });
});

describe("오래된 끝난 티켓 더 보기(GAN-172)", () => {
  const messages = ticketsMessages.tickets;
  const range = messages.older.range.replace("{days, number}", "14");

  function doneTicket(key: string): TicketView {
    return {
      id: ticketId("c", key),
      connection: "c",
      key,
      title: `${key} 제목`,
      url: null,
      trackerProject: { id: "web", name: "Web" },
      trackerState: { name: "Done", category: "completed" },
      priority: "none",
      ancestors: [],
      isParentIssue: false,
      blockerWait: null,
      waitingTickets: [],
      labels: [],
      lastRun: {
        id: `run-${key}`,
        runnerName: "runner-a",
        state: "ended",
        endedAt: "2026-11-18T00:00:00.000Z",
        endedAgoMs: 0,
        agentResult: "reported-success",
        prState: "none",
        laterPrState: null,
        pullRequest: null,
        summary: "succeeded",
      },
      runCount: 1,
      mapping: null,
      assignability: { kind: "no-mapping" },
    };
  }

  function Tickets({
    filter,
    query = "",
    onQueryChange = noop,
    older: change = {},
  }: {
    filter: TicketFilter;
    query?: string;
    onQueryChange?: (query: string) => void;
    older?: Partial<OlderTickets>;
  }) {
    const batches = [["ACME-1"], ["ACME-2", "ACME-3"], ["ACME-4"]];
    const [read, setRead] = useState(1);
    return (
      <QueryClientProvider client={queryClient}>
        <IntlProvider
          locale={defaultLocale}
          messages={{ ...appMessages, ...ticketsMessages }}
          timeZone={DEFAULT_TIME_ZONE}
        >
          <TicketsScreen
            page={{ ...page, tickets: batches.slice(0, read).flat().map(doneTicket) }}
            older={{
              readCount: read > 1 ? batches.slice(1, read).flat().length : null,
              more: read < batches.length,
              reading: false,
              failed: false,
              errors: [],
              onMore: () => setRead((count) => count + 1),
              ...change,
            }}
            filter={filter}
            view="flat"
            query={query}
            onQueryChange={onQueryChange}
            selectedId={ticketId("c", "ACME-1")}
            onFilterChange={noop}
            onSelect={noop}
            onOpenRun={noop}
            onOpenRuns={noop}
            onAssign={() => Promise.resolve({ ok: false, reason: "active-run" })}
            onAssignMany={() => Promise.resolve({ results: [] })}
            onAssigned={noop}
            onReadBlockers={() => Promise.resolve({ ok: true, blockers: [] })}
            onReread={() => Promise.resolve()}
          />
        </IntlProvider>
      </QueryClientProvider>
    );
  }

  const button = (name: string) =>
    [...container.querySelectorAll("button")].find((one) => one.textContent.startsWith(name));
  const keys = () =>
    [...container.querySelectorAll<HTMLElement>("[data-row-key]")].map(
      (row) => /ACME-\d+/u.exec(row.textContent)?.[0],
    );
  const doneTab = () =>
    [...container.querySelectorAll<HTMLElement>('[role="tab"]')].find((tab) =>
      tab.textContent.startsWith(messages.filter.done),
    )?.textContent;

  it("끝남 탭에서 누르면 다음 쪽이 목록 끝에 붙고 숫자가 늘며, 마지막 쪽이면 버튼이 사라진다", () => {
    act(() => root.render(<Tickets filter="done" />));
    expect(container.textContent).toContain(range);
    expect(keys()).toEqual(["ACME-1"]);
    expect(doneTab()).toBe(`${messages.filter.done}1`);

    act(() => button(messages.older.more)?.click());
    expect(keys()).toEqual(["ACME-1", "ACME-2", "ACME-3"]);
    expect(doneTab()).toBe(`${messages.filter.done}3`);
    expect(container.textContent).not.toContain(range);
    expect(container.textContent).toContain(messages.older.read.replace("{count, number}", "2"));

    act(() => button(messages.older.more)?.click());
    expect(keys()).toEqual(["ACME-1", "ACME-2", "ACME-3", "ACME-4"]);
    expect(button(messages.older.more)).toBeUndefined();
  });

  it("다른 탭에는 범위 줄과 더 보기가 없다", () => {
    act(() => root.render(<Tickets filter="all" />));
    expect(container.textContent).not.toContain(range);
    expect(button(messages.older.more)).toBeUndefined();
  });

  it("더 읽지 못하면 까닭을 알리고 다시 누를 수 있다", () => {
    act(() => root.render(<Tickets filter="done" older={{ failed: true }} />));
    expect(container.textContent).toContain(messages.older.failed);
    expect(button(messages.older.more)).toBeDefined();
  });

  it("검색 결과가 없으면 더 보기 안내와 검색어 지우기를 보인다", () => {
    const onQueryChange = vi.fn<(query: string) => void>();
    act(() => root.render(<Tickets filter="all" query="ACME-99" onQueryChange={onQueryChange} />));
    expect(container.textContent).toContain(messages.older.searchHint);
    act(() => button(messages.search.clear)?.click());
    expect(onQueryChange).toHaveBeenCalledWith("");
  });
});

describe("트래커 목록을 읽는 동안의 머리와 목록(GAN-171)", () => {
  const NOW = new Date("2026-12-24T03:00:00Z");
  const { trackerRead: words, filter: tabs } = ticketsMessages.tickets;

  function show(
    trackerRead: TrackerListRead,
    shown: TicketsPage = page,
    onReread: () => Promise<void> = () => Promise.resolve(),
  ) {
    act(() => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <IntlProvider
            locale={defaultLocale}
            messages={{ ...appMessages, ...ticketsMessages }}
            timeZone={DEFAULT_TIME_ZONE}
          >
            <TicketsScreen
              page={shown}
              trackerRead={trackerRead}
              filter="all"
              selectedId={undefined}
              onFilterChange={noop}
              onSelect={noop}
              onOpenRun={noop}
              onOpenRuns={noop}
              onAssign={() => Promise.resolve({ ok: false, reason: "active-run" })}
              onAssignMany={() => Promise.resolve({ results: [] })}
              onAssigned={noop}
              onReadBlockers={() => Promise.resolve({ ok: true, blockers: [] })}
              onReread={onReread}
            />
          </IntlProvider>
        </QueryClientProvider>,
      );
    });
  }

  const filterTabs = () =>
    [...container.querySelectorAll<HTMLElement>(`[aria-label="${tabs.label}"] [role="tab"]`)].map(
      (tab) => tab.textContent,
    );
  const skeletonRows = () => container.querySelectorAll("[data-issue-skeleton-row]").length;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("목록을 아직 읽지 못했으면 빈 행 모양과 읽는 중을 보이고 탭 숫자를 숨긴다(A5)", () => {
    show({ loaded: false, fetching: true, readAt: null, refreshing: false });

    expect(skeletonRows()).toBeGreaterThan(0);
    expect(container.textContent).toContain(words.reading);
    expect(filterTabs()).toEqual([
      tabs.all,
      tabs.assignable,
      tabs.todo,
      tabs["in-progress"],
      tabs.done,
    ]);
    expect(container.textContent).not.toContain(ticketsMessages.tickets.noTickets);
  });

  it("뒤에서 새로 읽는 중이면 지난 목록의 나이를 보이고, 새 값으로 바뀌면 사라진다(A6)", () => {
    const readAt = new Date(NOW.getTime() - 3 * 60_000).toISOString();
    show({ loaded: true, fetching: false, readAt, refreshing: true });
    expect(container.textContent).toContain("3분 전 기준 · 새로 읽는 중");
    expect(skeletonRows()).toBe(0);
    expect(filterTabs()[0]).toBe(`${tabs.all}0`);

    show({ loaded: true, fetching: false, readAt: NOW.toISOString(), refreshing: false });
    expect(container.textContent).not.toContain("새로 읽는 중");
    expect(container.textContent).not.toContain(words.reading);
  });

  it("다시 읽는 사이 목록이 다시 그려져도 실패를 알리고, 더 새로 읽은 목록이 오면 지운다", async () => {
    const past = { loaded: true, fetching: false, readAt: NOW.toISOString(), refreshing: false };
    const { reread } = ticketsMessages.tickets;
    let fail: () => void = noop;
    const onReread = () =>
      new Promise<void>((_resolve, reject) => {
        fail = () => reject(new Error("network"));
      });
    show(past, page, onReread);
    const button = [...container.querySelectorAll("button")].find((candidate) =>
      candidate.textContent.startsWith(reread.action),
    );
    act(() => button?.click());
    show({ ...past, refreshing: true }, { ...page }, onReread);
    await act(async () => {
      fail();
      await Promise.resolve();
    });
    show(past, { ...page }, onReread);
    expect(container.textContent).toContain(reread.failed);

    show({ ...past, readAt: new Date(NOW.getTime() + 1_000).toISOString() }, page, onReread);
    expect(container.textContent).not.toContain(reread.failed);
  });

  it("트래커 프로젝트가 없으면 빈 행 모양 대신 바로 안내를 보인다", () => {
    show(
      { loaded: false, fetching: true, readAt: null, refreshing: false },
      { ...page, trackerProjectCount: 0 },
    );
    expect(skeletonRows()).toBe(0);
    expect(container.textContent).toContain(ticketsMessages.tickets.noProjects);
  });
});

describe("패널의 런 목록 읽기(GAN-173)", () => {
  const { panel } = ticketsMessages.tickets;
  const runs = ["run-3", "run-2", "run-1"].map((id): TicketRun => ({
    id,
    runnerName: `runner of ${id}`,
    state: "ended",
    endedAt: "2026-11-18T00:00:00.000Z",
    endedAgoMs: 0,
    agentResult: "canceled",
    prState: "none",
    laterPrState: null,
    pullRequest: null,
    summary: "canceled",
  }));
  const ticket = (key: string, runCount: number): TicketView => ({
    id: ticketId("c", key),
    connection: "c",
    key,
    title: `${key} 제목`,
    url: null,
    trackerProject: { id: "web", name: "Web" },
    trackerState: { name: "Todo", category: "unstarted" },
    priority: "none",
    ancestors: [],
    isParentIssue: false,
    blockerWait: null,
    waitingTickets: [],
    labels: [],
    lastRun: runCount === 0 ? null : (runs[0] ?? null),
    runCount,
    mapping: null,
    assignability: { kind: "no-mapping" },
  });

  async function open(key: string) {
    await act(async () =>
      root.render(
        <QueryClientProvider client={queryClient}>
          <IntlProvider
            locale={defaultLocale}
            messages={{ ...appMessages, ...ticketsMessages }}
            timeZone={DEFAULT_TIME_ZONE}
          >
            <TicketsScreen
              page={{ ...page, tickets: [ticket("ACME-1", 3), ticket("ACME-2", 0)] }}
              filter="all"
              selectedId={ticketId("c", key)}
              onFilterChange={noop}
              onSelect={noop}
              onOpenRun={noop}
              onOpenRuns={noop}
              onAssign={() => Promise.resolve({ ok: false, reason: "active-run" })}
              onAssignMany={() => Promise.resolve({ results: [] })}
              onAssigned={noop}
              onReadBlockers={() => Promise.resolve({ ok: true, blockers: [] })}
              onReread={() => Promise.resolve()}
            />
          </IntlProvider>
        </QueryClientProvider>,
      ),
    );
  }

  const section = () => {
    const title = [...container.querySelectorAll("h3")].find(
      (one) => one.textContent === panel.runs,
    );
    return title?.closest("section") ?? null;
  };
  const head = () => section()?.querySelector("h3")?.parentElement?.textContent;
  const rows = () => [...(section()?.querySelectorAll("li") ?? [])].map((row) => row.textContent);

  it("패널을 열면 그 티켓의 런 목록을 읽어 보이고, 읽는 동안 개수와 읽는 중을 보인다(C3)", async () => {
    const reading = Promise.withResolvers<TicketRun[]>();
    server.getTicketRunHistory.mockReturnValue(reading.promise);
    await open("ACME-1");
    expect(server.getTicketRunHistory.mock.calls).toEqual([
      [{ data: { ws: "ws-labs", connection: "c", key: "ACME-1" } }],
    ]);
    expect(head()).toBe(`${panel.runs}3`);
    expect(section()?.querySelector('[role="status"]')?.textContent).toBe(panel.runsReading);
    expect(rows()).toEqual([]);

    await act(async () => reading.resolve(runs));
    await vi.waitFor(async () => {
      await act(async () => {});
      expect(rows()).toHaveLength(3);
    });
    expect(rows().map((row) => /runner of run-\d/u.exec(row)?.[0])).toEqual([
      "runner of run-3",
      "runner of run-2",
      "runner of run-1",
    ]);
    expect(head()).toBe(`${panel.runs}3`);
    expect(container.textContent).not.toContain(panel.runsReading);
  });

  it("런이 없는 티켓은 런 구역을 그리지 않고 읽지도 않는다", async () => {
    await open("ACME-2");
    expect(section()).toBeNull();
    expect(server.getTicketRunHistory).not.toHaveBeenCalled();
  });

  it("런이 바뀌었다는 변경 기록이 오면 열린 패널의 런 목록을 다시 읽는다", async () => {
    server.getTicketRunHistory.mockResolvedValue(runs.slice(1));
    await open("ACME-1");
    await vi.waitFor(async () => {
      await act(async () => {});
      expect(rows()).toHaveLength(2);
    });
    server.getTicketRunHistory.mockResolvedValue(runs);
    await act(async () =>
      queryClientTarget(queryClient).invalidate(
        invalidatedKeysOf([{ kind: "run", targetId: "run-3", workspaceId: null, part: null }]),
      ),
    );
    await vi.waitFor(async () => {
      await act(async () => {});
      expect(rows()).toHaveLength(3);
    });
  });

  it("읽지 못하면 그 사실을 알리고, 다시 읽는 동안 버튼과 포커스를 지킨다", async () => {
    queryClient.setDefaultOptions({ queries: { retry: false } });
    server.getTicketRunHistory.mockRejectedValueOnce(new Error("offline"));
    await open("ACME-1");
    await vi.waitFor(async () => {
      await act(async () => {});
      expect(section()?.textContent).toContain(panel.runsFailed);
    });
    const again = Promise.withResolvers<TicketRun[]>();
    server.getTicketRunHistory.mockReturnValue(again.promise);
    const reread = section()?.querySelector("button");
    reread?.focus();
    await act(async () => reread?.click());
    await vi.waitFor(async () => {
      await act(async () => {});
      expect(reread?.getAttribute("aria-busy")).toBe("true");
    });
    expect(document.activeElement).toBe(reread);
    expect(section()?.textContent).toContain(panel.runsReading);
    expect(section()?.textContent).not.toContain(panel.runsFailed);

    await act(async () => again.resolve(runs));
    await vi.waitFor(async () => {
      await act(async () => {});
      expect(rows()).toHaveLength(3);
    });
  });
});
