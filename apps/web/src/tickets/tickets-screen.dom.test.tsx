// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import type { Root } from "react-dom/client";
import { IntlProvider } from "use-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TicketsPage } from "@ganger/app/tickets/model";
import { DEFAULT_TIME_ZONE } from "@ganger/app/time-zone";
import { appMessages, defaultLocale } from "../i18n";
import { ticketsMessages } from "./messages";
import { TicketsScreen } from "./tickets-screen";
import type { TrackerListRead } from "./tickets-screen";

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
  runners: [],
  agents: [],
  errors: [],
  truncated: [],
  trackerProjectCount: 1,
};

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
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
        </IntlProvider>,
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
        </IntlProvider>,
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
        </IntlProvider>,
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
