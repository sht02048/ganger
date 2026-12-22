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
