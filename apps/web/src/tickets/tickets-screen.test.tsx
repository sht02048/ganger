import { describe, expect, it } from "vitest";
import { renderWithMessages } from "../testing/render";
import {
  AUTO_RUNNER,
  AssignForm,
  runnerOptionsFor,
  runnerWarningFor,
  startWaits,
} from "./assign-dialog";
import { loadTicketRunHistory, loadTicketsPage, ticketId } from "@ganger/app/tickets/load";
import type { TicketListView } from "@ganger/app/tickets/groups";
import { ticketsMessages } from "./messages";
import type {
  AssignDefaults,
  RunnerChoice,
  TicketFilter,
  TicketRun,
  TicketView,
  TicketsPage,
} from "@ganger/app/tickets/model";
import { TICKET_FILTERS } from "@ganger/app/tickets/model";
import { commerce, labs, mapRun, now, setupTickets } from "./test-fixtures";
import type { WorkspacePick } from "../shell/workspace-picker";
import { WithRunHistories } from "./test-query";
import { TicketRelations, TicketsScreen } from "./tickets-screen";
import type { BlockerRead } from "./tickets-screen";

const noop = () => {};

interface RenderOptions {
  filter?: TicketFilter;
  selectedId?: string;
  view?: TicketListView;
  allView?: WorkspacePick;
  histories?: Readonly<Record<string, ReadonlyArray<TicketRun>>>;
}

function screen(page: TicketsPage, options: RenderOptions = {}) {
  return (
    <WithRunHistories page={page} histories={options.histories ?? {}}>
      <TicketsScreen
        page={page}
        {...(options.allView === undefined ? {} : { allView: options.allView })}
        filter={options.filter ?? "all"}
        view={options.view ?? "grouped"}
        selectedId={options.selectedId}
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
    </WithRunHistories>
  );
}

function render(page: TicketsPage, options: RenderOptions = {}) {
  return renderWithMessages(screen(page, options), ticketsMessages);
}

const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

function rowTexts(html: string): Map<string, string> {
  const rows = new Map<string, string>();
  for (const chunk of html.split('role="listitem"').slice(1)) {
    const row = text(chunk);
    const key = /ACME-\d+|DOC-\d+/.exec(row)?.[0];
    if (key !== undefined && !rows.has(key)) rows.set(key, row);
  }
  return rows;
}

function needsPerson(run: TicketRun): boolean {
  return (
    run.state === "waiting-for-input" ||
    run.state === "disconnected" ||
    (run.state === "ended" && run.summary === "failed")
  );
}

function variants(html: string): string[] {
  return [...html.matchAll(/data-variant="([^"]+)"/g)].map((m) => m[1] ?? "");
}

function panelText(html: string): string {
  return text(html.split("<aside")[1] ?? "");
}

function withChildrenOfParent(page: TicketsPage, parentKey: string, keys: string[]): TicketsPage {
  const parent = page.tickets.find((ticket) => ticket.key === parentKey);
  if (parent === undefined) throw new Error(`no ${parentKey}`);
  const ref = { key: parent.key, title: parent.title, url: null, state: parent.trackerState };
  return {
    ...page,
    tickets: page.tickets.map((ticket) => {
      if (ticket.key === parentKey) return { ...ticket, isParentIssue: true };
      return keys.includes(ticket.key) ? { ...ticket, ancestors: [ref] } : ticket;
    }),
  };
}

describe("끝난 런의 PR 번호 링크(0184)", () => {
  const prUrl = "https://code.example.com/acme/web/pull/138";
  const withPr = (
    page: TicketsPage,
    key: string,
    prState: "open" | "merged" | "closed",
    url: string | null = prUrl,
  ): TicketsPage => ({
    ...page,
    tickets: page.tickets.map((ticket) =>
      ticket.key === key
        ? {
            ...ticket,
            lastRun: mapRun(ticket.lastRun, (run) =>
              run.state === "ended"
                ? {
                    ...run,
                    prState,
                    laterPrState: null,
                    pullRequest: { displayId: "#13850", url },
                  }
                : run,
            ),
          }
        : ticket,
    ),
  });

  it.each(["merged", "open", "closed"] as const)(
    "목록 런 칸은 PR 이 %s 이어도 요약 결과 뒤에 번호 링크만 붙인다",
    async (state) => {
      const { context } = setupTickets();
      const page = withPr(await loadTicketsPage(context, undefined, now), "ACME-1", state);
      const list = render(page).split("<aside")[0] ?? "";
      expect(rowTexts(list).get("ACME-1")).toMatch(/Succeeded\s*·\s*PR #13850/);
      expect(rowTexts(list).get("ACME-1")).not.toMatch(/머지|병합/);
      expect(list).toContain(`href="${prUrl}"`);
      expect(list).toContain('target="_blank"');
    },
  );

  it("PR 이 없으면 런 칸에 아무것도 붙이지 않는다", async () => {
    const { context } = setupTickets();
    const rows = rowTexts(render(await loadTicketsPage(context, undefined, now)));
    expect(rows.get("ACME-2")).not.toContain("PR #");
  });

  it("주소가 웹 주소가 아니면 번호를 글로만 보인다", async () => {
    const { context } = setupTickets();
    const page = withPr(await loadTicketsPage(context, undefined, now), "ACME-1", "merged", null);
    const list = render(page).split("<aside")[0] ?? "";
    expect(rowTexts(list).get("ACME-1")).toContain("PR #13850");
    expect(list).not.toContain("/pull/138");
  });

  it("상위 이슈 패널의 하위 티켓 줄은 링크를 행 버튼 밖에 둔다", async () => {
    const { context } = setupTickets();
    const page = withPr(
      withChildrenOfParent(await loadTicketsPage(context, undefined, now), "ACME-6", ["ACME-1"]),
      "ACME-1",
      "open",
    );
    const panel = render(page, { selectedId: ticketId("conn-acme", "ACME-6") }).split("<aside")[1];
    expect(text(panel ?? "")).toMatch(/PR #13850\s*Succeeded/);
    expect(panel).toContain(`href="${prUrl}"`);
    expect(panel).not.toMatch(/<button(?:(?!<\/button>).)*\/pull\/138/s);
  });

  it("PR 상태가 없는 런도 카드에 목록과 같은 번호 링크를 보인다", async () => {
    const { context } = setupTickets();
    const loaded = withPr(await loadTicketsPage(context, undefined, now), "ACME-1", "open");
    const page: TicketsPage = {
      ...loaded,
      tickets: loaded.tickets.map((ticket) =>
        ticket.key === "ACME-1"
          ? {
              ...ticket,
              lastRun: mapRun(ticket.lastRun, (run) =>
                run.state === "ended" ? { ...run, prState: "none" as const } : run,
              ),
            }
          : ticket,
      ),
    };
    const panel = render(page, { selectedId: ticketId("conn-acme", "ACME-1") }).split("<aside")[1];
    expect(text(panel ?? "")).toContain("PR #13850");
    expect(panel).toContain(`href="${prUrl}"`);
  });

  it("마지막 런 카드는 번호를 링크로 두고 PR 상태를 함께 말한다", async () => {
    const { context } = setupTickets();
    const page = withPr(await loadTicketsPage(context, undefined, now), "ACME-1", "merged");
    const panel = render(page, { selectedId: ticketId("conn-acme", "ACME-1") }).split("<aside")[1];
    expect(text(panel ?? "")).toContain("PR #13850 병합됨");
    expect(panel).toContain(`href="${prUrl}"`);
  });
});

describe("하위 티켓 한 번에 할당 버튼(0172)", () => {
  const trigger = (count: number, key: string) => `aria-label="하위 ${count}개 할당, ${key}"`;

  it("묶기 보기의 상위 줄에 거르기와 상관없는 전체 개수로 테두리 버튼을 둔다", async () => {
    const { context } = setupTickets();
    const page = withChildrenOfParent(await loadTicketsPage(context, undefined, now), "ACME-6", [
      "ACME-2",
      "ACME-3",
      "DOC-1",
    ]);
    const list = render(page, { filter: "in-progress" }).split("<aside")[0] ?? "";
    expect(list).toContain(trigger(1, "ACME-6"));
    const button = new RegExp(`<button[^>]*${trigger(1, "ACME-6")}[^>]*>`).exec(list)?.[0] ?? "";
    expect(button).toContain('data-variant="secondary"');
    expect(button).toContain("data-outlined");
  });

  it("상위 이슈 패널 머리에 같은 보조 버튼을 둔다", async () => {
    const { context } = setupTickets();
    const page = withChildrenOfParent(await loadTicketsPage(context, undefined, now), "ACME-6", [
      "ACME-2",
    ]);
    const html = render(page, { selectedId: ticketId("conn-acme", "ACME-6") });
    const panel = html.split("<aside")[1] ?? "";
    const button = new RegExp(`<button[^>]*${trigger(1, "ACME-6")}[^>]*>`).exec(panel)?.[0] ?? "";
    expect(button).toContain('data-variant="secondary"');
    expect(button).not.toContain("data-outlined");
  });

  it("할당할 수 있는 하위가 없으면 버튼을 두지 않고, 모든 티켓 보기의 줄에도 두지 않는다", async () => {
    const { context } = setupTickets();
    const loaded = await loadTicketsPage(context, undefined, now);
    const none = withChildrenOfParent(loaded, "ACME-6", ["ACME-3", "ACME-4"]);
    expect(render(none)).not.toContain("하위 0개 할당");
    expect(render(none)).not.toMatch(/aria-label="하위 \d+개 할당/);
    const some = withChildrenOfParent(loaded, "ACME-6", ["ACME-2"]);
    const flatList = render(some, { view: "flat" }).split("<aside")[0] ?? "";
    expect(flatList).not.toContain(trigger(1, "ACME-6"));
  });
});

const twoWorkspaces = [
  { id: commerce, name: "Acme Commerce" },
  { id: labs, name: "Acme Labs" },
];

function pick(overrides: Partial<WorkspacePick> = {}): WorkspacePick {
  return {
    workspaces: twoWorkspaces,
    workspaceId: labs,
    todo: { [commerce]: 2 },
    onPick: noop,
    ...overrides,
  };
}

function tabTexts(html: string): string[] {
  const start = html.indexOf('aria-label="Workspace 고르기"');
  if (start < 0) return [];
  const list = html.slice(start, html.indexOf("</div>", start));
  return [...list.matchAll(/<button[^>]*role="tab"[^>]*>([\s\S]*?)<\/button>/g)].map((m) =>
    text((m[1] ?? "").replace(/<span/g, " <span")).trim(),
  );
}

describe("전체 보기의 Workspace 탭(GAN-30)", () => {
  it("h1 Tickets 바로 옆에 Workspace 고르기 탭 묶음을 목록 순서로 두고, 고른 탭을 강조한다", async () => {
    const { context } = setupTickets();
    const page = await loadTicketsPage(context, labs, now);
    const html = render(page, { allView: pick() });
    const header = /<header[^]*?<\/header>/.exec(html)?.[0] ?? "";
    expect(header).toMatch(
      /<h1[^>]*>Tickets<\/h1><div[^>]*>(<div[^>]*>)?<div aria-label="Workspace 고르기"[^>]*role="tablist"/,
    );
    expect(header).toContain('aria-label="Workspace 고르기"');
    expect(tabTexts(header).map((tab) => tab.replace(/\d+$/, "").trim())).toEqual([
      "Acme Commerce",
      "Acme Labs",
    ]);
    const selected = /<button[^>]*aria-selected="true"[^>]*>([\s\S]*?)<\/button>/.exec(header);
    expect(text(selected?.[1] ?? "")).toContain("Acme Labs");
    const list = html.split("<aside")[0] ?? "";
    expect(list).toContain("LAB-1");
    expect(list).not.toContain("ACME-1");
    expect(text(html)).not.toContain("전체에서는 모든 Workspace의");
  });

  it("처리할 일이 있는 탭은 수를 보이고 0인 탭은 숫자를 내지 않는다", async () => {
    const { context } = setupTickets();
    const html = render(await loadTicketsPage(context, labs, now), { allView: pick() });
    expect(tabTexts(html)).toEqual(["Acme Commerce 2", "Acme Labs"]);
    const commerceTab = /<button[^>]*ws-commerce[^>]*>([\s\S]*?)<\/button>/.exec(html)?.[1] ?? "";
    const plainCount = /<span class="([^"]*)">\d+<\/span>/.exec(
      render(await loadTicketsPage(context, labs, now)),
    )?.[1];
    expect(commerceTab).toMatch(/<span class="[^"]*">2<\/span>/);
    expect(commerceTab).not.toContain(`class="${plainCount}"`);
  });

  it("Workspace가 하나면 탭 묶음 없이 제목만 둔다", async () => {
    const { context } = setupTickets();
    const html = render(await loadTicketsPage(context, commerce, now), {
      allView: pick({ workspaces: [twoWorkspaces[0]!], workspaceId: commerce }),
    });
    expect(html).not.toContain("Workspace 고르기");
    expect(html).not.toContain(">Acme Commerce<");
  });

  it("Workspace가 5개 이상이면 탭 대신 Workspace 고르기, {이름} 메뉴 버튼 하나를 둔다", async () => {
    const { context } = setupTickets();
    const five = [
      ...twoWorkspaces,
      { id: "ws-3", name: "Three" },
      { id: "ws-4", name: "Four" },
      { id: "ws-5", name: "Five" },
    ];
    const html = render(await loadTicketsPage(context, labs, now), {
      allView: pick({ workspaces: five }),
    });
    const header = /<header[^]*?<\/header>/.exec(html)?.[0] ?? "";
    expect(header).not.toContain('role="tablist"');
    expect(header).toMatch(/<button[^>]*aria-label="Workspace 고르기, Acme Labs"/);
    expect(header.match(/<button/g)?.length).toBe(2);
  });
});

describe("Tickets 화면", () => {
  it("티켓이 하나도 없으면 쉬는 반장을 장식으로 두고, 티켓이 있으면 두지 않는다(0077)", async () => {
    const { context } = setupTickets();
    const page = await loadTicketsPage(context, undefined, now);
    const empty = render({ ...page, tickets: [], errors: [] });
    expect(empty).toMatch(/<svg[^>]*aria-hidden="true"[^>]*data-mascot="resting"/);
    expect(render(page, { filter: "done" })).not.toContain("data-mascot");
  });

  it("행은 키 · 제목 · 런을 보이고, 트래커 상태는 런 칸에 쓰지 않는다", async () => {
    const { context } = setupTickets();
    const rows = rowTexts(render(await loadTicketsPage(context, undefined, now)));
    expect(rows.get("ACME-1")).toContain("Succeeded");
    expect(rows.get("ACME-1")).not.toContain("머지");
    expect(rows.get("ACME-2")).toContain("Failed");
    expect(rows.get("ACME-3")).toContain("Running");
    expect(rows.get("ACME-4")).toContain("Queued");
    expect(rows.get("ACME-5")).toContain("Waiting for Input");
    expect(rows.get("ACME-6")).toContain("할당 전");
  });

  it("머리는 Tickets 제목과 Linear에서 다시 읽기뿐이고 요약 문장이 없다(GAN-29)", async () => {
    const { context } = setupTickets();
    const html = render(await loadTicketsPage(context, undefined, now));
    const heading = /<h1[^>]*>([\s\S]*?)<\/h1>/.exec(html)?.[1] ?? "";
    expect(text(heading).trim()).toBe("Tickets");
    const header = /<header[^]*?<\/header>/.exec(html)?.[0] ?? "";
    expect(header).not.toContain("<p");
    expect(text(header)).not.toContain("할당할 수 있는 티켓이");
    expect(text(header)).toContain("Linear에서 다시 읽기");
  });

  it("트래커 프로젝트가 있으면 머리 오른쪽에 Linear에서 다시 읽기를 두고, 없으면 두지 않는다(0122)", async () => {
    const { context } = setupTickets();
    const html = render(await loadTicketsPage(context, undefined, now));
    const button = /<button[^>]*data-variant="secondary"[^>]*>([\s\S]*?)<\/button>/.exec(html);
    expect(text(button?.[1] ?? "")).toContain("Linear에서 다시 읽기");
    expect(html).toMatch(/<\/button><span[^>]*><span role="status"><\/span><\/span>/);
    expect(html).toContain('aria-busy="false"');

    const empty = render({
      ...(await loadTicketsPage(context, undefined, now)),
      tickets: [],
      trackerProjectCount: 0,
    });
    expect(empty).not.toContain("Linear에서 다시 읽기");
  });

  it("필터는 한 줄 묶음 탭이고 각 개수를 보인다", async () => {
    const { context } = setupTickets();
    const html = render(await loadTicketsPage(context, undefined, now));
    const tabs = [...html.matchAll(/role="tab"[^>]*>([\s\S]*?)<\/button>/g)].map((m) =>
      text(m[1] ?? "").trim(),
    );
    expect(tabs).toEqual(["모두 7", "할당할 수 있음 3", "처리할 일 2", "진행 중 2", "끝남 1"]);
  });

  it.each<[TicketFilter, string[]]>([
    ["all", ["ACME-5", "ACME-2", "ACME-6", "ACME-4", "ACME-3", "ACME-1", "DOC-1"]],
    ["assignable", ["ACME-2", "ACME-6", "DOC-1"]],
    ["todo", ["ACME-5", "ACME-2"]],
    ["in-progress", ["ACME-4", "ACME-3"]],
    ["done", ["ACME-1"]],
  ])("필터 %s 는 그 티켓만 목록에 보인다", async (filter, keys) => {
    const { context } = setupTickets();
    const page = await loadTicketsPage(context, undefined, now);
    expect([...rowTexts(render(page, { filter })).keys()]).toEqual(keys);
  });

  it("목록에는 런 상태 알약·우선순위·트래커 프로젝트 칸이 없다(0171)", async () => {
    const { context } = setupTickets();
    const page = await loadTicketsPage(context, undefined, now);
    const list = render(page).split("<aside")[0] ?? "";
    expect(rowTexts(list).get("ACME-6")).not.toContain("Web");
    expect(text(list)).not.toContain("트래커 프로젝트");
    expect(text(list)).not.toContain("우선순위");
    expect(list).not.toContain("data-pill");
  });

  it("읽지 못한 트래커 프로젝트를 알린다", async () => {
    const { context } = setupTickets();
    const html = render(await loadTicketsPage(context, undefined, now));
    expect(text(html)).toContain("Broken 티켓을 읽지 못했어요. 트래커가 API 키를 받지 않았어요.");
    expect(html).not.toContain('role="alert"');
  });

  it("상한에 닿아 잘린 트래커 프로젝트를 목록 위에 알린다(0054)", async () => {
    const { context } = setupTickets();
    const page = await loadTicketsPage(context, undefined, now);
    const html = render({ ...page, truncated: [{ trackerProject: "Web", limit: 1000 }] });
    expect(text(html)).toContain(
      "Web 티켓이 많아 1,000개만 보여요. 나머지는 트래커에서 찾아 주세요.",
    );
    expect(text(render(page))).not.toContain("개만 보여요");
  });

  it("행이 많아도 처음에는 일부만 그린다(0054)", async () => {
    const { context } = setupTickets();
    const page = await loadTicketsPage(context, undefined, now);
    const base = page.tickets[0];
    if (base === undefined) throw new Error("no ticket");
    const tickets = Array.from({ length: 1000 }, (_, i) => ({
      ...base,
      id: `t-${i}`,
      key: `ACME-${1000 + i}`,
    }));
    const html = render({ ...page, tickets });
    expect(html.split('role="listitem"').length - 1).toBeLessThanOrEqual(30);
    expect(text(html)).toContain("1000");
  });

  it("고른 티켓이 목록에서 빠지면 패널은 빈 안내를 보인다(GAN-124 D6)", async () => {
    const { context } = setupTickets();
    const page = await loadTicketsPage(context, undefined, now);
    const acme3 = page.tickets.find((t) => t.key === "ACME-3");
    const html = render(page, { filter: "assignable", selectedId: acme3?.id ?? "" });
    expect(panelText(html)).not.toContain("ACME-3 제목");
    expect(panelText(html)).toContain(ticketsMessages.tickets.panel.empty);
    expect(html.split("<aside")[0]).not.toContain('aria-current="true"');
  });

  it("트래커 열기는 머리의 아이콘 링크이고 이름과 새 탭을 가진다(0164)", async () => {
    const { context } = setupTickets();
    const page = await loadTicketsPage(context, undefined, now);
    const aside = render(page, { selectedId: page.tickets[0]?.id ?? "" }).split("<aside")[1] ?? "";
    const link = /<a [^>]*aria-label="트래커에서 열기 \(새 탭에서 열려요\)"[^>]*>/.exec(aside)?.[0];
    expect(link).toContain('target="_blank"');
    expect(link).toContain('rel="noreferrer"');
    expect(link).toContain('href="https://linear.example.com/acme/issue/ACME-6"');
    expect(aside.indexOf("트래커에서 열기")).toBeLessThan(aside.indexOf("<h2"));
  });

  it("할당 전 티켓은 할당 버튼과 Mapping 기본값을 보인다", async () => {
    const { context } = setupTickets();
    const page = await loadTicketsPage(context, undefined, now);
    const panel = panelText(render(page, { selectedId: page.tickets[0]?.id ?? "" }));
    expect(panel).toContain("ACME-6 제목");
    expect(panel).toContain("할당하기");
    expect(panel).toContain("아직 런이 없어요");
    expect(panel).toContain("acme/web · Claude Code");
    expect(panel).not.toContain("github:");
    expect(panel).toContain("factory · 자동 할당");
  });

  it("진행 중인 런이 있는 티켓은 할당 버튼 대신 런 보기를 보인다", async () => {
    const { context } = setupTickets();
    const page = await loadTicketsPage(context, undefined, now);
    const acme3 = page.tickets.find((t) => t.key === "ACME-3");
    const panel = panelText(render(page, { selectedId: acme3?.id ?? "" }));
    expect(panel).toContain("에이전트가 작업하고 있어요.");
    expect(panel).toContain("런 보기");
    expect(panel).not.toContain("할당하기");
    expect(panel).not.toContain("새 런 시작");
  });

  it("Ended 뒤의 티켓은 새 런을 시작할 수 있다", async () => {
    const { context } = setupTickets();
    const page = await loadTicketsPage(context, undefined, now);
    const acme1 = page.tickets.find((t) => t.key === "ACME-1");
    const runs = loadTicketRunHistory(
      context.db,
      { ws: undefined, connection: "conn-acme", key: "ACME-1" },
      now,
    );
    const panel = panelText(
      render(page, { selectedId: acme1?.id ?? "", histories: { "ACME-1": runs } }),
    );
    expect(panel).toContain(ticketsMessages.tickets.panel.reassign);
    expect(panel).toContain("런 보기");
    expect(panel).toContain("런 2");
    expect(panel).not.toContain("런 수");
  });

  it("마지막 런 상자는 결과 곁에 PR 정보를 보이고, PR 이 없으면 보이지 않는다 (0145)", async () => {
    const { context } = setupTickets();
    const page = await loadTicketsPage(context, undefined, now);
    const panelOf = (key: string, changed: TicketsPage = page): string =>
      panelText(
        render(changed, { selectedId: changed.tickets.find((t) => t.key === key)?.id ?? "" }),
      );
    expect(panelOf("ACME-1")).toContain("Succeeded");
    expect(panelOf("ACME-1")).toContain("PR 병합됨");
    expect(panelOf("ACME-1")).toContain(
      "에이전트가 성공을 보고했어요. 사람이 더 확인할 것이 없어요.",
    );
    expect(panelOf("ACME-2")).toContain("PR 열림");
    const withNumber: TicketsPage = {
      ...page,
      tickets: page.tickets.map((t) =>
        t.key === "ACME-2"
          ? {
              ...t,
              lastRun: mapRun(t.lastRun, (run) =>
                run.state === "ended"
                  ? {
                      ...run,
                      pullRequest: {
                        displayId: "#12",
                        url: "https://code.example.com/acme/web/pull/12",
                      },
                      laterPrState: "merged" as const,
                    }
                  : run,
              ),
            }
          : t,
      ),
    };
    expect(panelOf("ACME-2", withNumber)).toContain("PR #12 병합됨");
    expect(panelOf("ACME-6")).not.toContain("PR ");
  });

  it("목록은 우선순위와 기다림, 멈춘 기다림을 구분하고 패널은 끝난 선행 티켓까지 보인다(0160)", async () => {
    const { context } = setupTickets();
    const loaded = await loadTicketsPage(context, undefined, now);
    const blocker = (key: string, stateName: string, stateCategory: string) => ({
      key,
      title: `${key} 제목`,
      stateName,
      stateCategory,
    });
    const page: TicketsPage = {
      ...loaded,
      tickets: loaded.tickets.map((ticket) => {
        if (ticket.key === "ACME-3")
          return {
            ...ticket,
            priority: "high" as const,
            blockerWait: {
              kind: "blockers-waiting" as const,
              blockers: [blocker("ACME-11", "In Progress", "started")],
              finished: [blocker("ACME-9", "Done", "completed")],
            },
            waitingTickets: [{ key: "ACME-20", title: "뒤 티켓" }],
          };
        if (ticket.key === "ACME-6") {
          const canceled = blocker("ACME-10", "Canceled", "canceled");
          return {
            ...ticket,
            blockerWait: {
              kind: "blockers-stuck" as const,
              cause: "canceled" as const,
              blocker: canceled,
              blockers: [canceled],
            },
          };
        }
        return ticket;
      }),
    };
    const selected = page.tickets.find((ticket) => ticket.key === "ACME-3");
    const html = render(page, { selectedId: selected?.id ?? "" });
    const listHtml = html.split("<aside")[0] ?? "";

    expect(listHtml).toContain('data-blocker-state="active"');
    expect(listHtml).toContain('data-blocker-state="canceled"');
    expect(text(listHtml)).not.toContain("High");
    const panel = panelText(html);
    expect(panel).toContain("ACME-3 · Web");
    expect(panel).toMatch(/Todo High/);
    expect(panel).toContain("ACME-11");
    expect(panel).toContain("ACME-9");
    expect(panel).toContain("ACME-20 뒤 티켓");
  });

  it("첫 관계 읽기에 실패한 런은 선행 티켓이 없다고 말하지 않는다(0160)", async () => {
    const { context } = setupTickets();
    const loaded = await loadTicketsPage(context, undefined, now);
    const page: TicketsPage = {
      ...loaded,
      tickets: loaded.tickets.map((ticket) =>
        ticket.key === "ACME-3"
          ? {
              ...ticket,
              blockerWait: {
                kind: "blockers-stuck" as const,
                cause: "unreadable" as const,
                blocker: null,
                blockers: [],
              },
            }
          : ticket,
      ),
    };
    const selected = page.tickets.find((ticket) => ticket.key === "ACME-3");
    const panel = panelText(render(page, { selectedId: selected?.id ?? "" }));

    expect(panel).toContain("먼저 끝나야 하는 티켓을 읽지 못했어요.");
    expect(panel).not.toContain("먼저 끝나야 하는 티켓 없어요");
  });

  it("패널은 키 · 트래커 프로젝트 줄과 제목, 상태 칩, 마지막 런 카드를 보인다", async () => {
    const { context } = setupTickets();
    const page = await loadTicketsPage(context, undefined, now);
    const acme3 = page.tickets.find((t) => t.key === "ACME-3");
    if (acme3 === undefined) throw new Error("no ACME-3");
    const html = render(page, { selectedId: acme3.id });
    const aside = html.split("<aside")[1] ?? "";
    const heading = /<h2[^>]*>([\s\S]*?)<\/h2>/.exec(aside)?.[1] ?? "";
    expect(text(heading).trim()).toBe(acme3.title);
    const panel = panelText(html);
    expect(panel).toContain("ACME-3 · Web");
    expect(panel).toContain("Todo");
    expect(aside).toContain('aria-label="마지막 런"');
    expect(panel).toMatch(/Running runner-a \d+시간 \d+분/);
    expect(aside).toMatch(/data-slot="time"/);
    expect(panel).toContain("Mapping acme/web · Claude Code");
  });

  it("노란 주 버튼은 화면에 하나 이하다(ADR 0010 6번)", async () => {
    const { context } = setupTickets();
    const page = await loadTicketsPage(context, undefined, now);
    for (const ticket of page.tickets) {
      const all = variants(render(page, { selectedId: ticket.id }));
      expect(all.filter((v) => v === "primary").length).toBeLessThanOrEqual(1);
    }
    const ready = page.tickets.find((t) => t.assignability.kind === "ready");
    expect(variants(render(page, { selectedId: ready?.id ?? "" }))).toContain("primary");
  });
});

describe("Tickets 상세 패널(0164)", () => {
  async function loaded() {
    const { context } = setupTickets();
    return loadTicketsPage(context, undefined, now);
  }
  const ticketOf = (page: TicketsPage, key: string): TicketView => {
    const found = page.tickets.find((ticket) => ticket.key === key);
    if (found === undefined) throw new Error(`no ${key}`);
    return found;
  };
  const relations = (page: TicketsPage, ticket: TicketView, read: BlockerRead) =>
    renderWithMessages(
      <TicketRelations
        ticket={ticket}
        tickets={page.tickets}
        read={read}
        onRead={noop}
        onSelectTicket={noop}
      />,
      ticketsMessages,
    );
  const withTicket = (
    page: TicketsPage,
    key: string,
    change: Partial<TicketView>,
    histories: RenderOptions["histories"] = {},
  ) => {
    const tickets = page.tickets.map((t) => (t.key === key ? { ...t, ...change } : t));
    const changed = { ...page, tickets };
    return panelText(render(changed, { selectedId: ticketOf(changed, key).id, histories }));
  };

  it("읽기 전에는 그 사실과 읽기 버튼을 보인다", async () => {
    const page = await loaded();
    const shown = text(relations(page, ticketOf(page, "ACME-6"), { status: "idle" }));
    expect(shown).toContain("먼저 끝나야 하는 티켓 아직 읽지 않았어요");
    expect(shown).toContain("선행 티켓 읽기");
  });

  it("읽는 중에는 진행 문장과 바쁜 버튼을 보인다", async () => {
    const page = await loaded();
    const html = relations(page, ticketOf(page, "ACME-6"), { status: "reading" });
    expect(text(html)).toContain("트래커에서 읽고 있어요");
    expect(html).toContain('aria-busy="true"');
  });

  it("읽기에 실패하면 이유와 다시 읽기를 보인다", async () => {
    const page = await loaded();
    const shown = text(
      relations(page, ticketOf(page, "ACME-6"), {
        status: "done",
        result: { ok: false, reason: "network" },
      }),
    );
    expect(shown).toContain("선행 티켓을 읽지 못했어요. 트래커에 닿지 않았어요.");
    expect(shown).toContain("다시 읽기");
  });

  it("관계가 없으면 두 소제목 모두 없어요를 쓴다", async () => {
    const page = await loaded();
    const shown = text(
      relations(page, ticketOf(page, "ACME-6"), {
        status: "done",
        result: { ok: true, blockers: [] },
      }),
    );
    expect(shown).toContain("먼저 끝나야 하는 티켓 없어요");
    expect(shown).toContain("이 티켓을 기다리는 티켓 없어요");
  });

  it("끝난 선행 티켓을 포함해 행을 보이고, 목록에 없는 티켓은 누를 수 없다", async () => {
    const page = await loaded();
    const html = relations(page, ticketOf(page, "ACME-6"), {
      status: "done",
      result: {
        ok: true,
        blockers: [
          { key: "ACME-3", title: "진행 티켓", stateName: "In Progress", stateCategory: "started" },
          { key: "ACME-99", title: "끝난 티켓", stateName: "Done", stateCategory: "completed" },
        ],
      },
    });
    const shown = text(html);
    expect(shown).toContain("먼저 끝나야 하는 티켓 2");
    expect(shown).toContain("ACME-3 진행 티켓 In Progress");
    expect(shown).toContain("ACME-99 끝난 티켓 Done");
    const buttons = [...html.matchAll(/<button[^>]*>([\s\S]*?)<\/button>/g)].map((m) => m[1] ?? "");
    expect(buttons.some((button) => button.includes("ACME-3"))).toBe(true);
    expect(buttons.some((button) => button.includes("ACME-99"))).toBe(false);
    const titleClass = (title: string) =>
      new RegExp(`<span title="${title}" class="([^"]+)"`).exec(html)?.[1] ?? "";
    expect(titleClass("끝난 티켓")).not.toBe(titleClass("진행 티켓"));
  });

  it("기다리는 티켓은 목록의 지금 제목과 상태를 쓰고, 목록에 없으면 저장된 제목에 상태 칸을 비운다", async () => {
    const page = await loaded();
    const ticket = {
      ...ticketOf(page, "ACME-6"),
      waitingTickets: [
        { key: "ACME-4", title: "아는 티켓" },
        { key: "OTHER-1", title: "모르는 티켓" },
      ],
    };
    const shown = text(relations(page, ticket, { status: "idle" }));
    expect(shown).toContain("이 티켓을 기다리는 티켓 2");
    expect(shown).toContain("ACME-4 ACME-4 제목 Queued");
    expect(shown).not.toContain("아는 티켓");
    expect(shown).toMatch(/OTHER-1 모르는 티켓 *$/);
  });

  it("런이 없으면 런 구역을 두지 않는다", async () => {
    const page = await loaded();
    const panel = panelText(render(page, { selectedId: ticketOf(page, "ACME-6").id }));
    expect(panel).not.toContain("런 보기");
    expect(panel).not.toMatch(/ 런 \d/);
  });

  it("런이 하나면 한 행만 보이고 모두 보기를 두지 않는다", async () => {
    const page = await loaded();
    const panel = panelText(render(page, { selectedId: ticketOf(page, "ACME-3").id }));
    expect(panel).toContain("런 1");
    expect(panel).toContain("Running · runner-a");
    expect(panel).not.toContain("Runs에서 모두 보기");
  });

  it("런이 여섯이면 최근 다섯만 보이고 Runs에서 모두 보기를 둔다", async () => {
    const page = await loaded();
    const base = ticketOf(page, "ACME-3").lastRun;
    if (base === null) throw new Error("no run");
    const runs: TicketRun[] = Array.from({ length: 6 }, (_, i) => ({
      ...base,
      id: `run-${i}`,
      runnerName: `runner-${i}`,
    }));
    const panel = withTicket(
      page,
      "ACME-3",
      { lastRun: base, runCount: runs.length },
      { "ACME-3": runs },
    );
    expect(panel).toContain("런 6");
    expect(panel).toContain("Running · runner-4");
    expect(panel).not.toContain("Running · runner-5");
    expect(panel).toContain("Runs에서 모두 보기");
  });

  it("라벨이 없으면 없음을 쓰고, 자동 할당 라벨은 맨 앞 칩이다", async () => {
    const page = await loaded();
    expect(withTicket(page, "ACME-6", { labels: [] })).toContain("라벨 없음");
    const panel = withTicket(page, "ACME-6", {
      labels: [
        { name: "bug", autoAssign: false },
        { name: "factory", autoAssign: true },
      ],
    });
    expect(panel.indexOf("factory · 자동 할당")).toBeLessThan(panel.indexOf("bug"));
  });

  it("Mapping이 없으면 지금 문장을 쓴다", async () => {
    const page = await loaded();
    expect(
      withTicket(page, "ACME-6", { mapping: null, assignability: { kind: "no-mapping" } }),
    ).toContain("Mapping Mapping이 없어요");
  });
});

describe("상위 이슈로 묶기(0171)", () => {
  const ref = (key: string, title = `${key} 제목`) => ({
    key,
    title,
    url: `https://linear.example.com/acme/issue/${key}`,
    state: { name: "In Progress", category: "started" },
  });
  async function grouped(): Promise<TicketsPage> {
    const { context } = setupTickets();
    const page = await loadTicketsPage(context, undefined, now);
    return {
      ...page,
      tickets: page.tickets.map((ticket) => {
        if (ticket.key === "ACME-5" || ticket.key === "ACME-3")
          return { ...ticket, ancestors: [ref("ACME-6")] };
        if (ticket.key === "ACME-2")
          return { ...ticket, ancestors: [ref("EPIC-1", "범위 밖 상위")] };
        if (ticket.key === "ACME-6") return { ...ticket, isParentIssue: true };
        return ticket;
      }),
    };
  }
  const listOf = (html: string) => html.split("<aside")[0] ?? "";

  it("묶기 보기는 상위 줄과 하위 줄, 상위 이슈 없음 머리를 보인다", async () => {
    const html = listOf(render(await grouped()));
    const shown = text(html);
    expect(shown).toContain("상위 이슈 없음");
    expect(html).toContain('aria-label="ACME-6 하위 티켓 접기"');
    expect(html).toContain('aria-expanded="true"');
    expect(html).toContain('data-progress="0/2"');
    expect(shown).toContain("0/2");
    expect(shown.indexOf("EPIC-1")).toBeLessThan(shown.indexOf("상위 이슈 없음"));
  });

  it("상위 줄에는 할당 버튼이 없고 하위 런 요약을 보인다", async () => {
    const rows = rowTexts(listOf(render(await grouped())));
    expect(rows.get("ACME-6")).toContain("Running 1");
    expect(rows.get("ACME-6")).not.toContain("할당");
  });

  it("상위 이슈 자기 런이 돌면 하위 요약보다 먼저 보이고, 끝난 자기 런은 줄에 없다", async () => {
    const page = await grouped();
    const running = page.tickets.find((ticket) => ticket.key === "ACME-3")?.lastRun ?? undefined;
    const ended = page.tickets.find((ticket) => ticket.key === "ACME-2")?.lastRun ?? undefined;
    if (running === undefined || ended === undefined) throw new Error("no run");
    const withOwn = (run: TicketRun) => ({
      ...page,
      tickets: page.tickets.map((ticket) =>
        ticket.key === "ACME-6" ? { ...ticket, lastRun: run, runCount: 1 } : ticket,
      ),
    });
    const active = rowTexts(listOf(render(withOwn(running)))).get("ACME-6") ?? "";
    expect(active).toContain("Running · 상위 · ");
    expect(active.indexOf("Running · 상위")).toBeLessThan(active.indexOf("Running 1"));
    expect(rowTexts(listOf(render(withOwn(ended)))).get("ACME-6")).not.toContain("· 상위");
  });

  it("상위 이슈 자기 런이 답을 기다리면 상위 줄에 답하기를 두고, 할당 버튼은 두지 않는다", async () => {
    const page = await grouped();
    const waiting = page.tickets.find((ticket) => ticket.key === "ACME-5")?.lastRun ?? undefined;
    if (waiting === undefined) throw new Error("no run");
    const withOwn = {
      ...page,
      tickets: page.tickets.map((ticket) =>
        ticket.key === "ACME-6"
          ? {
              ...ticket,
              lastRun: waiting,
              runCount: 1,
              assignability: { kind: "active-run" as const, runId: waiting.id },
            }
          : ticket,
      ),
    };
    expect(rowTexts(listOf(render(withOwn))).get("ACME-6")).toContain("답하기");
    expect(rowTexts(listOf(render(page))).get("ACME-6")).not.toContain("할당");
  });

  it("자기 런만 거르기에 맞는 가운데 이슈는 묶기 보기에서 숨고 모든 티켓 보기에는 남는다(0176)", async () => {
    const page = await grouped();
    const failedRun = page.tickets
      .map((ticket) => ticket.lastRun ?? undefined)
      .find((run) => run?.state === "ended" && run.summary === "failed");
    if (failedRun === undefined) throw new Error("no failed run");
    const nested: TicketsPage = {
      ...page,
      tickets: page.tickets.map((ticket) => {
        if (ticket.key === "ACME-5")
          return {
            ...ticket,
            isParentIssue: true,
            lastRun: failedRun,
            runCount: 1,
            ancestors: [ref("ACME-6")],
          };
        if (ticket.key === "ACME-3")
          return {
            ...ticket,
            lastRun: failedRun,
            runCount: 1,
            ancestors: [ref("ACME-5"), ref("ACME-6")],
          };
        return ticket.lastRun === failedRun ? { ...ticket, lastRun: null, runCount: 0 } : ticket;
      }),
    };
    const groupedRows = rowTexts(listOf(render(nested, { filter: "todo" })));
    expect(groupedRows.has("ACME-5")).toBe(false);
    expect(groupedRows.has("ACME-3")).toBe(true);
    const flatRows = rowTexts(listOf(render(nested, { filter: "todo", view: "flat" })));
    expect(flatRows.has("ACME-5")).toBe(true);
  });

  it("거르기 탭 개수가 0이 아니면 목록이 보이고, 0이면 빈 목록 문구가 보인다(0208)", async () => {
    const page = await grouped();
    const waiting = page.tickets
      .map((ticket) => ticket.lastRun ?? undefined)
      .find((run) => run?.state === "waiting-for-input");
    if (waiting === undefined) throw new Error("no waiting run");
    const parentOnlyTodo: TicketsPage = {
      ...page,
      tickets: page.tickets.map((ticket) => {
        if (ticket.key === "ACME-6") return { ...ticket, lastRun: waiting, runCount: 1 };
        return ticket.lastRun !== null && needsPerson(ticket.lastRun)
          ? { ...ticket, lastRun: null, runCount: 0 }
          : ticket;
      }),
    };
    const tabCount = (html: string, filter: TicketFilter) =>
      Number(
        new RegExp(`${ticketsMessages.tickets.filter[filter]}<span[^>]*>(\\d+)</span>`).exec(
          html,
        )?.[1],
      );

    const groupedTodo = render(parentOnlyTodo, { filter: "todo" });
    expect(tabCount(groupedTodo, "todo")).toBe(0);
    expect(text(listOf(groupedTodo))).toContain(ticketsMessages.tickets.empty);
    const flatTodo = render(parentOnlyTodo, { filter: "todo", view: "flat" });
    expect(tabCount(flatTodo, "todo")).toBe(1);
    expect(rowTexts(listOf(flatTodo)).has("ACME-6")).toBe(true);

    for (const view of ["grouped", "flat"] as const) {
      for (const filter of TICKET_FILTERS) {
        const html = render(parentOnlyTodo, { filter, view });
        const emptyShown = text(listOf(html)).includes(ticketsMessages.tickets.empty);
        expect({ view, filter, emptyShown }).toEqual({
          view,
          filter,
          emptyShown: tabCount(html, filter) === 0,
        });
      }
    }
  });

  it("할 일 칸은 테두리 버튼이고 노란 주 버튼을 쓰지 않는다", async () => {
    const list = listOf(render(await grouped(), { view: "flat" }));
    expect(text(list)).toContain("답하기");
    expect(variants(list)).not.toContain("primary");
  });

  it("모든 티켓 보기는 묶지 않고 제목 아래에 상위 이슈를 보인다", async () => {
    const html = listOf(render(await grouped(), { view: "flat" }));
    expect(text(html)).not.toContain("상위 이슈 없음");
    expect(text(html)).toContain("↳ ACME-6 ACME-6 제목");
    expect(html).not.toContain("aria-expanded");
  });

  it("보기 단추는 글자 없는 아이콘이고 고른 보기를 눌림으로 보인다", async () => {
    const html = render(await grouped(), { view: "flat" });
    expect(html).toMatch(/aria-label="티켓 하나씩 보기"[^>]*aria-pressed="true"/);
    expect(html).toMatch(/aria-label="상위 이슈로 묶어 보기"[^>]*aria-pressed="false"/);
  });

  it("좁은 화면용 런 줄이 제목 칸 안에 있고 런 칸과 같은 내용이다", async () => {
    const html = listOf(render(await grouped()));
    const row =
      html.split('role="listitem"').find((chunk) => chunk.includes("ACME-3 ACME-3")) ?? "";
    const below = /data-run-below=""[^>]*>([\s\S]*?)<\/span><\/span><\/span>/.exec(row)?.[1] ?? "";
    expect(text(below)).toContain("Running");
    expect(row).toContain("data-run-cell");
  });

  it("상위 이슈 패널은 진행, 하위 목록을 보이고 할당하지 않는다", async () => {
    const page = await grouped();
    const id = page.tickets.find((ticket) => ticket.key === "ACME-6")?.id ?? "";
    const panel = panelText(render(page, { selectedId: id }));
    expect(panel).toContain("ACME-6 · Web · 상위 이슈");
    expect(panel).toContain("2개 중 2개 남았어요");
    expect(panel).toContain("ACME-5 ACME-5 제목");
    expect(panel).toContain("티켓 정보");
    expect(panel).not.toContain("할당하기");
  });

  it("읽은 범위 밖 상위 이슈 패널은 안내와 Linear 링크만 둔다", async () => {
    const page = await grouped();
    const child = page.tickets.find((ticket) => ticket.key === "ACME-2");
    const html = render(page, { selectedId: ticketId(child?.connection ?? "", "EPIC-1") });
    const panel = panelText(html);
    expect(panel).toContain("읽은 범위 밖의 이슈예요");
    expect(panel).not.toContain("티켓 정보");
    expect(panel).not.toContain("하위 티켓");
    expect(html.split("<aside")[1]).toContain("issue/EPIC-1");
  });

  it("하위 티켓 패널은 상위 이슈 링크 줄을 더한다", async () => {
    const page = await grouped();
    const id = page.tickets.find((ticket) => ticket.key === "ACME-5")?.id ?? "";
    expect(panelText(render(page, { selectedId: id }))).toContain("상위 이슈 ACME-6 ACME-6 제목");
  });
});

describe("수동 할당 폼", () => {
  const choice = (id: string, overrides: Partial<RunnerChoice> = {}): RunnerChoice => ({
    id,
    name: id,
    online: true,
    assignmentBlocked: false,
    projects: ["p"],
    blockedProjects: [],
    usageLimits: [],
    free: 1,
    ...overrides,
  });
  const runners: RunnerChoice[] = [
    choice("runner-a"),
    choice("runner-b", { online: false }),
    choice("runner-c", { assignmentBlocked: true }),
    choice("runner-d", { projects: ["q"] }),
    choice("runner-e", { projects: ["p", "q"], blockedProjects: ["p"] }),
  ];
  const labels = {
    auto: "auto",
    offline: (n: string) => `${n} offline`,
    blocked: (n: string) => `${n} blocked`,
    repoBlocked: (n: string) => `${n} repo blocked`,
    limited: (n: string, limit: { provider: string; resetsInMs: number }) =>
      `${n} ${limit.provider} ${limit.resetsInMs}`,
  };

  const form = (props: {
    runners: RunnerChoice[];
    repo?: string;
    runner?: string;
    agent?: string;
    repos?: AssignDefaults["repos"];
  }) =>
    renderWithMessages(
      <AssignForm
        defaults={{
          runnerProject: props.repo ?? "p",
          agent: "claude",
          repos: props.repos ?? [
            { id: "p", name: "acme/p", isDefault: true, label: null },
            { id: "q", name: "acme/q", isDefault: false, label: "api" },
          ],
        }}
        runners={props.runners}
        agents={["codex", "claude"]}
        repo={props.repo ?? "p"}
        runner={props.runner ?? AUTO_RUNNER}
        agent={props.agent ?? "claude"}
        onRepoChange={noop}
        onRunnerChange={noop}
        onAgentChange={noop}
      />,
      ticketsMessages,
    );
  const rowButtons = (html: string) =>
    [...html.matchAll(/<button[^>]*aria-expanded="(true|false)"[^>]*>([\s\S]*?)<\/button>/g)].map(
      (m) => ({ expanded: m[1], text: text(m[2] ?? "").trim() }),
    );
  const assign = ticketsMessages.tickets.assign;
  const radioOf = (html: string, value: string) =>
    [...html.matchAll(/<button[^>]*role="radio"[^>]*>[\s\S]*?<\/button>/g)]
      .map((m) => m[0])
      .find((radio) => text(radio).trim().startsWith(value)) ?? "";

  it("저장소·러너·에이전트 세 줄을 접은 채 보이고 규칙 설명 문장은 보이지 않는다", () => {
    const html = form({ runners });
    const rows = rowButtons(html);
    expect(rows.map((row) => row.expanded)).toEqual(["false", "false", "false"]);
    expect(rows[0]?.text).toMatch(new RegExp(`^${assign.project} acme/p ${assign.repoDefault}$`));
    expect(rows[1]?.text).toBe(
      `${assign.runner} ${assign.runnerAuto} ${assign.runnerAutoPick.replace("{runner}", "runner-a")}`,
    );
    expect(assign.runnerAuto).toBe("자동");
    expect(rows[2]?.text).toBe(`${assign.agent} Claude Code`);
    const all = text(html);
    for (const gone of [
      "Mapping 기본값으로 채웠어요",
      "러너 4대에 있어요",
      "티켓 라벨에 맞는 저장소",
      "남은 capacity가 가장 많은",
    ]) {
      expect(all).not.toContain(gone);
    }
  });

  it("줄은 펼침 영역을 aria-controls 로 가리키고 접힌 목록은 inert 다", () => {
    const html = form({ runners });
    const controls = [...html.matchAll(/aria-controls="([^"]+)"/g)].map((m) => m[1] ?? "");
    expect(controls).toHaveLength(3);
    for (const id of controls) {
      const group = new RegExp(`<div[^>]*id="${id}"[^>]*>`).exec(html)?.[0] ?? "";
      expect(group).toContain('role="radiogroup"');
      expect(group).toContain("inert");
    }
  });

  it("라벨로 골라진 저장소는 저장소 줄에 이름과 「라벨 api」를 함께 보인다", () => {
    const html = form({ runners, repo: "q" });
    expect(rowButtons(html)[0]?.text).toBe(`${assign.project} acme/q 라벨 api`);
  });

  it("push가 막혀 맡길 러너가 없는 저장소는 이유와 함께 막고, 러너가 없는 저장소는 「러너 없음」을 붙인다", () => {
    const html = form({
      runners: [...runners, choice("runner-f", { projects: ["r"], blockedProjects: ["r"] })],
      repos: [
        { id: "p", name: "acme/p", isDefault: true, label: null },
        { id: "r", name: "acme/r", isDefault: false, label: "infra" },
        { id: "s", name: "acme/s", isDefault: false, label: null },
      ],
    });
    const blocked = radioOf(html, "acme/r");
    expect(blocked).toContain("disabled");
    expect(text(blocked)).toContain(assign.repoBlocked);
    const empty = radioOf(html, "acme/s");
    expect(empty).not.toContain("disabled");
    expect(text(empty)).toContain(assign.repoNoRunners);
    expect(radioOf(html, "acme/p")).toContain('aria-checked="true"');
    expect(text(radioOf(html, "acme/p"))).not.toContain(assign.repoNoRunners);
  });

  it("고른 러너가 고른 에이전트 공급자 한도면 러너 줄에 공급자와 풀리는 시간을 보이고, 다른 공급자면 보이지 않는다", () => {
    const limited = [
      choice("runner-a", { usageLimits: [{ provider: "claude", resetsInMs: 68 * 60_000 }] }),
    ];
    const claude = rowButtons(form({ runners: limited, runner: "runner-a" }))[1]?.text;
    expect(claude).toBe(`${assign.runner} runner-a Claude 한도에 닿아 1시간 8분 뒤 시작해요`);
    const codex = rowButtons(form({ runners: limited, runner: "runner-a", agent: "codex" }))[1]
      ?.text;
    expect(codex).toBe(`${assign.runner} runner-a`);
  });

  it("자동 줄은 지금 고를 러너 이름을 보이고, 고를 러너가 없으면 여유 설명으로 돌아간다(GAN-144 Q8)", () => {
    const offline = [choice("runner-a", { online: false }), choice("runner-b", { online: false })];
    expect(rowButtons(form({ runners: offline }))[1]?.text).toBe(
      `${assign.runner} ${assign.runnerAuto} ${assign.runnerAutoNote}`,
    );
    expect(rowButtons(form({ runners: [...offline, choice("runner-c")] }))[1]?.text).toBe(
      `${assign.runner} ${assign.runnerAuto} ${assign.runnerAutoPick.replace("{runner}", "runner-c")}`,
    );
  });

  it("러너 목록: 자동 고르기가 맨 앞, 그 프로젝트가 있는 러너만, 인증이 깨진 러너는 비활성+이유", () => {
    expect(runnerOptionsFor(runners, "p", "claude", labels)).toEqual([
      { value: AUTO_RUNNER, label: "auto" },
      { value: "runner-a", label: "runner-a" },
      { value: "runner-b", label: "runner-b offline", disabled: true },
      { value: "runner-c", label: "runner-c blocked", disabled: true },
      { value: "runner-e", label: "runner-e repo blocked", disabled: true },
    ]);
    expect(runnerOptionsFor(runners, "q", "claude", labels)).toContainEqual({
      value: "runner-e",
      label: "runner-e",
    });
  });

  it("고른 에이전트의 공급자 한도에 닿은 러너는 막지 않고 경고만 붙인다", () => {
    const limited = [
      choice("runner-a", { usageLimits: [{ provider: "claude", resetsInMs: 60_000 }] }),
    ];

    expect(runnerOptionsFor(limited, "p", "claude", labels)).toEqual([
      { value: AUTO_RUNNER, label: "auto" },
      { value: "runner-a", label: "runner-a claude 60000" },
    ]);
    expect(runnerOptionsFor(limited, "p", "codex", labels)).toEqual([
      { value: AUTO_RUNNER, label: "auto" },
      { value: "runner-a", label: "runner-a" },
    ]);
  });

  it("경고 한 줄: 고른 러너의 한도·Offline만, 자동은 러너 줄에 경고를 두지 않는다", () => {
    const limit = (resetsInMs: number) => ({ usageLimits: [{ provider: "claude", resetsInMs }] });
    const limited = [choice("runner-a", limit(120_000)), choice("runner-b", limit(60_000))];

    expect(runnerWarningFor(limited, "p", "runner-a", "claude")).toEqual({
      kind: "limited",
      limit: { provider: "claude", resetsInMs: 120_000 },
    });
    expect(runnerWarningFor(limited, "p", "runner-a", "codex")).toBeNull();
    expect(runnerWarningFor(runners, "p", "runner-b", "claude")).toEqual({ kind: "offline" });
    expect(runnerWarningFor(runners, "p", "runner-a", "claude")).toBeNull();
    expect(runnerWarningFor(runners, "p", AUTO_RUNNER, "claude")).toBeNull();
    expect(runnerWarningFor(limited, "p", AUTO_RUNNER, "claude")).toBeNull();
  });

  it("바로 시작할 러너가 없으면(모두 자리 참·한도·Offline) 차례를 기다린다고 알린다(GAN-144 Q8)", () => {
    const limit = { usageLimits: [{ provider: "claude", resetsInMs: 60_000 }] };
    expect(startWaits([choice("runner-a")], "p", AUTO_RUNNER, "claude")).toBe(false);
    expect(startWaits([choice("runner-a", { free: 0 })], "p", AUTO_RUNNER, "claude")).toBe(true);
    expect(startWaits([choice("runner-a", limit)], "p", AUTO_RUNNER, "claude")).toBe(true);
    expect(startWaits([choice("runner-a", limit)], "p", AUTO_RUNNER, "codex")).toBe(false);
    expect(startWaits([choice("runner-a", { online: false })], "p", AUTO_RUNNER, "claude")).toBe(
      true,
    );
    expect(
      startWaits([choice("runner-a", { free: 0 }), choice("runner-b")], "p", AUTO_RUNNER, "claude"),
    ).toBe(false);
    expect(startWaits([choice("runner-a", { free: 0 })], "p", "runner-a", "claude")).toBe(true);
    expect(startWaits([choice("runner-a")], "p", "runner-a", "claude")).toBe(false);
    expect(startWaits([choice("runner-a", limit)], "p", "runner-a", "claude")).toBe(false);
    expect(
      startWaits([choice("runner-a", { blockedProjects: ["p"] })], "p", AUTO_RUNNER, "claude"),
    ).toBe(false);
  });

  it("push가 막혀 맡길 러너가 없는 저장소는 이유와 함께 막고, 러너가 없는 저장소는 「러너 없음」을 붙인다", () => {
    const html = form({
      runners: [...runners, choice("runner-f", { projects: ["r"], blockedProjects: ["r"] })],
      repos: [
        { id: "p", name: "acme/p", isDefault: true, label: null },
        { id: "r", name: "acme/r", isDefault: false, label: "infra" },
        { id: "s", name: "acme/s", isDefault: false, label: null },
      ],
    });
    const blocked = radioOf(html, "acme/r");
    expect(blocked).toContain("disabled");
    expect(text(blocked)).toContain(assign.repoBlocked);
    const empty = radioOf(html, "acme/s");
    expect(empty).not.toContain("disabled");
    expect(text(empty)).toContain(assign.repoNoRunners);
    expect(radioOf(html, "acme/p")).toContain('aria-checked="true"');
    expect(text(radioOf(html, "acme/p"))).not.toContain(assign.repoNoRunners);
  });

  it("고른 러너가 고른 에이전트 공급자 한도면 러너 줄에 공급자와 풀리는 시간을 보이고, 다른 공급자면 보이지 않는다", () => {
    const limited = [
      choice("runner-a", { usageLimits: [{ provider: "claude", resetsInMs: 68 * 60_000 }] }),
    ];
    const claude = rowButtons(form({ runners: limited, runner: "runner-a" }))[1]?.text;
    expect(claude).toBe(`${assign.runner} runner-a Claude 한도에 닿아 1시간 8분 뒤 시작해요`);
    const codex = rowButtons(form({ runners: limited, runner: "runner-a", agent: "codex" }))[1]
      ?.text;
    expect(codex).toBe(`${assign.runner} runner-a`);
  });

  it("자동 줄은 지금 고를 러너 이름을 보이고, 고를 러너가 없으면 여유 설명으로 돌아간다(GAN-144 Q8)", () => {
    const offline = [choice("runner-a", { online: false }), choice("runner-b", { online: false })];
    expect(rowButtons(form({ runners: offline }))[1]?.text).toBe(
      `${assign.runner} ${assign.runnerAuto} ${assign.runnerAutoNote}`,
    );
    expect(rowButtons(form({ runners: [...offline, choice("runner-c")] }))[1]?.text).toBe(
      `${assign.runner} ${assign.runnerAuto} ${assign.runnerAutoPick.replace("{runner}", "runner-c")}`,
    );
  });

  it("러너 목록: 자동 고르기가 맨 앞, 그 프로젝트가 있는 러너만, 인증이 깨진 러너는 비활성+이유", () => {
    expect(runnerOptionsFor(runners, "p", "claude", labels)).toEqual([
      { value: AUTO_RUNNER, label: "auto" },
      { value: "runner-a", label: "runner-a" },
      { value: "runner-b", label: "runner-b offline", disabled: true },
      { value: "runner-c", label: "runner-c blocked", disabled: true },
      { value: "runner-e", label: "runner-e repo blocked", disabled: true },
    ]);
    expect(runnerOptionsFor(runners, "q", "claude", labels)).toContainEqual({
      value: "runner-e",
      label: "runner-e",
    });
  });

  it("고른 에이전트의 공급자 한도에 닿은 러너는 막지 않고 경고만 붙인다", () => {
    const limited = [
      choice("runner-a", { usageLimits: [{ provider: "claude", resetsInMs: 60_000 }] }),
    ];

    expect(runnerOptionsFor(limited, "p", "claude", labels)).toEqual([
      { value: AUTO_RUNNER, label: "auto" },
      { value: "runner-a", label: "runner-a claude 60000" },
    ]);
    expect(runnerOptionsFor(limited, "p", "codex", labels)).toEqual([
      { value: AUTO_RUNNER, label: "auto" },
      { value: "runner-a", label: "runner-a" },
    ]);
  });

  it("push가 막혀 맡길 러너가 없는 저장소는 러너 줄이 아니라 저장소 줄에서 알린다", () => {
    const blocked = [choice("runner-a", { blockedProjects: ["p"] })];
    expect(runnerWarningFor(blocked, "p", AUTO_RUNNER, "claude")).toBeNull();
    const html = form({ runners: blocked });
    expect(rowButtons(html)[0]?.text).toContain(assign.repoBlockedChosen);
  });
});
