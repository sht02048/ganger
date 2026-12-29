import { describe, expect, it } from "vitest";
import { PanelList, PanelListRow, ProgressRing } from "@ganger/ui";
import { renderToString } from "react-dom/server";
import run from "../../messages/ko/run.json" with { type: "json" };
import { renderWithMessages } from "../testing/render";
import { AssignForm, AUTO_RUNNER, runnerRowsFor } from "./assign-dialog";
import { loadTicketsPage } from "@ganger/app/tickets/load";
import { groupTickets } from "@ganger/app/tickets/groups";
import { ticketId } from "@ganger/app/tickets/merge";
import { countByFilter } from "@ganger/app/tickets/model";
import type {
  RunnerChoice,
  TicketFilter,
  TicketView,
  TicketsPage,
} from "@ganger/app/tickets/model";
import { ticketsMessages } from "./messages";
import { mapRun, now, setupTickets } from "./test-fixtures";
import { filterCounts } from "./ticket-rows";
import { WithRunHistories } from "./test-query";
import { TicketsScreen } from "./tickets-screen";

const messages = ticketsMessages.tickets;
const noop = () => {};

function render(
  page: TicketsPage,
  options: { selectedId?: string; filter?: TicketFilter; query?: string } = {},
) {
  return renderWithMessages(
    <WithRunHistories page={page}>
      <TicketsScreen
        page={page}
        filter={options.filter ?? "all"}
        view="grouped"
        selectedId={options.selectedId}
        query={options.query ?? ""}
        onQueryChange={noop}
        onFilterChange={noop}
        onSelect={noop}
        onOpenRun={noop}
        onOpenRuns={noop}
        onAssign={() => Promise.resolve({ ok: false, reason: "active-run" })}
        onAssignMany={() => Promise.resolve({ results: [] })}
        onAssigned={noop}
        onShowInProgress={noop}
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

function buttonsOf(html: string): string[] {
  return [...html.matchAll(/<button[^>]*>([\s\S]*?)<\/button>/g)].map((m) => text(m[1] ?? ""));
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

function waitingOn(page: TicketsPage, wait: "question" | "human-check"): TicketsPage {
  return change(page, "ACME-5", (ticket) => ({
    ...ticket,
    lastRun: mapRun(ticket.lastRun, (run) =>
      run.state === "waiting-for-input" ? { ...run, waitingOn: wait } : run,
    ),
  }));
}

function idOf(page: TicketsPage, key: string): string {
  return page.tickets.find((ticket) => ticket.key === key)?.id ?? "";
}

describe("행동 이름(GAN-124 D1·D2)", () => {
  it("질문을 기다리는 런은 행과 패널 모두 답하기, Human Check는 둘 다 확인하기다", async () => {
    const page = await loaded();
    const question = render(waitingOn(page, "question"), { selectedId: idOf(page, "ACME-5") });
    expect(buttonsOf(rowOf(question, "ACME-5"))).toContain(messages.row.answer);
    expect(buttonsOf(panelOf(question))).toContain(messages.panel.answer);
    expect(buttonsOf(panelOf(question))).not.toContain(messages.panel.openRun);

    const check = render(waitingOn(page, "human-check"), { selectedId: idOf(page, "ACME-5") });
    expect(buttonsOf(rowOf(check, "ACME-5"))).toContain(messages.row.check);
    expect(buttonsOf(panelOf(check))).toContain(messages.panel.check);
    expect(messages.row.check).toBe("확인하기");
    expect(messages.panel.answer).toBe(messages.row.answer);
  });

  it("처음 맡기기는 행·패널·대화상자 모두 할당하기, 새 런으로 다시 맡기기는 행·패널·런 패널·Run 상세 모두 처음부터 다시 맡기기다(GAN-144 Q1)", async () => {
    const page = await loaded();
    expect(messages.row.assign).toBe("할당하기");
    expect(messages.panel.assign).toBe(messages.row.assign);
    expect(messages.assign.submit).toBe(messages.row.assign);
    expect(messages.row.newRun).toBe("처음부터 다시 맡기기");
    expect(messages.panel.reassign).toBe(messages.row.newRun);
    expect(run.failedRun.retry).toBe(messages.row.newRun);

    const unassigned = render(page, { selectedId: idOf(page, "ACME-6") });
    expect(buttonsOf(rowOf(unassigned, "ACME-6"))).toContain(messages.row.assign);
    expect(buttonsOf(panelOf(unassigned))).toContain(messages.panel.assign);

    const failed = render(page, { selectedId: idOf(page, "ACME-2") });
    expect(buttonsOf(rowOf(failed, "ACME-2"))).toContain(messages.row.newRun);
    expect(buttonsOf(panelOf(failed))).toContain(messages.panel.reassign);
    expect(text(failed)).not.toContain("새 런");
  });
});

describe("Done·Canceled 티켓과 할당할 수 있음(GAN-124 D7)", () => {
  it("트래커에서 끝난 티켓은 할당할 수 있음 개수와 목록에 들지 않는다", async () => {
    const page = await loaded();
    const closed = ["completed", "canceled"] as const;
    for (const category of closed) {
      const changed = change(page, "ACME-6", (ticket) => ({
        ...ticket,
        trackerState: { name: category, category },
      }));
      expect(countByFilter(changed.tickets).assignable).toBe(
        countByFilter(page.tickets).assignable - 1,
      );
      expect(text(listOf(render(changed, { filter: "assignable" })))).not.toContain("ACME-6");
    }
  });
});

describe("하위 진행 표시(GAN-124 D8)", () => {
  it("하위를 모두 끝낸 진행 원은 체크를 그리고, 아니면 그리지 않는다", () => {
    const done = renderToString(<ProgressRing done={2} total={2} label="done" />);
    const partial = renderToString(<ProgressRing done={1} total={2} label="partial" />);
    expect(done).toContain("data-progress-done");
    expect(done).toContain("<path");
    expect(partial).not.toContain("data-progress-done");
    expect(partial).not.toContain("<path");
  });

  it("문장은 0인 항목을 빼고, 다 끝나면 모두 Done이라고 말한다", async () => {
    const page = await loaded();
    const parent = (children: Array<[string, "completed" | "started" | "unstarted"]>) => {
      const ref = {
        key: "ACME-6",
        title: "ACME-6 제목",
        url: null,
        state: { name: "Todo", category: "unstarted" as const },
      };
      let changed: TicketsPage = change(page, "ACME-6", (ticket) => ({
        ...ticket,
        isParentIssue: true,
      }));
      for (const [key, category] of children) {
        changed = change(changed, key, (ticket) => ({
          ...ticket,
          ancestors: [ref],
          trackerState: { name: category, category },
        }));
      }
      return panelOf(render(changed, { selectedId: idOf(page, "ACME-6") }));
    };
    const allDone = text(parent([["ACME-4", "completed"]]));
    expect(allDone).toContain("1개 모두 Done이에요");
    expect(allDone).not.toContain("0개");
    const mixed = text(
      parent([
        ["ACME-4", "completed"],
        ["ACME-3", "unstarted"],
      ]),
    );
    expect(mixed).not.toMatch(/\b0개/);
    expect(mixed).toContain("2개 중 1개 Done");
  });
});

describe("검색 0건(GAN-124 D9)", () => {
  it("빈 상태에 검색어 지우기 보조 버튼을 두고, 패널 자리는 고르기 안내를 보인다", async () => {
    const page = await loaded();
    const html = render(page, { query: "없는 티켓" });
    expect(text(listOf(html))).toContain("‘없는 티켓’와 맞는 티켓이 없어요.");
    expect(buttonsOf(listOf(html))).toContain(messages.search.clear);
    expect(text(`<aside${panelOf(html)}`)).toBe(messages.panel.empty);
  });

  it("탭 개수는 검색 결과를 센다", async () => {
    const page = await loaded();
    const grouping = groupTickets(page.tickets);
    const all = filterCounts("grouped", page.tickets, grouping);
    const searched = filterCounts("grouped", page.tickets, grouping, "ACME-6");
    expect(all.all).toBeGreaterThan(1);
    expect(searched.all).toBe(1);
    expect(filterCounts("flat", page.tickets, grouping, "없는 티켓").all).toBe(0);
    const html = render(page, { query: "ACME-6" });
    expect(html).toMatch(new RegExp(`${messages.filter.all}<span[^>]*>1</span>`));
  });
});

describe("패널 머리 한 틀(GAN-124 D11)", () => {
  function head(panel: string): string {
    return panel.slice(0, panel.indexOf("</h2>"));
  }

  it("티켓과 상위 이슈 모두 메타 줄 · 트래커 열기 아이콘 · 제목 순서이고 상태 칩이 제목 뒤에 온다", async () => {
    const page = await loaded();
    const parentPage = change(page, "ACME-6", (ticket) => ({ ...ticket, isParentIssue: true }));
    const ref = {
      key: "ACME-6",
      title: "ACME-6 제목",
      url: "https://linear.example.com/acme/issue/ACME-6",
      state: { name: "Todo", category: "unstarted" as const },
    };
    const grouped = change(parentPage, "ACME-4", (ticket) => ({ ...ticket, ancestors: [ref] }));
    const label = `${messages.panel.openInTracker} (${messages.panel.newTab})`;
    for (const panel of [
      panelOf(render(page, { selectedId: idOf(page, "ACME-4") })),
      panelOf(render(grouped, { selectedId: idOf(page, "ACME-6") })),
    ]) {
      const top = head(panel);
      expect(top).toContain(`aria-label="${label}"`);
      expect(top.indexOf("ACME-")).toBeLessThan(top.indexOf(label));
      const afterTitle = panel.slice(panel.indexOf("</h2>"), panel.indexOf("</h2>") + 600);
      expect(text(afterTitle)).toMatch(/^Todo/);
    }
  });
});

describe("하위 티켓 줄(GAN-124 D11)", () => {
  it("PR 링크가 있는 줄도 상태 칸이 줄 끝에 오고, 링크는 행 버튼 밖 상태 칸 앞에 둔다", () => {
    const html = renderToString(
      <PanelList>
        <PanelListRow ticketKey="ACME-1" title="plain" trailing="Failed" onClick={noop} />
        <PanelListRow
          ticketKey="ACME-2"
          title="linked"
          trailing="Succeeded"
          after={<a href="https://code.example.com/pr/1">PR #1</a>}
          onClick={noop}
        />
      </PanelList>,
    );
    const [, plain = "", linked = ""] = html.split("<li");
    const lastText = (row: string) => text(`<li${row}`).split(" ").at(-1);
    expect(lastText(plain)).toBe("Failed");
    expect(lastText(linked)).toBe("Succeeded");
    const button = /<button[\s\S]*?<\/button>/.exec(linked)?.[0] ?? "";
    expect(text(button)).toBe("ACME-2 linked");
    expect(linked.indexOf("PR #1")).toBeLessThan(linked.indexOf("Succeeded"));
  });
});

describe("범위 밖 상위 이슈 패널(GAN-124 D11)", () => {
  it("상위 이슈를 읽지 못해도 할당할 수 있는 하위가 있으면 한 번에 할당 버튼을 둔다", async () => {
    const page = await loaded();
    const ref = {
      key: "EPIC-1",
      title: "범위 밖 상위",
      url: null,
      state: { name: "Todo", category: "unstarted" as const },
    };
    const grouped = change(page, "ACME-6", (ticket) => ({ ...ticket, ancestors: [ref] }));
    const child = grouped.tickets.find((ticket) => ticket.key === "ACME-6");
    const panel = panelOf(
      render(grouped, { selectedId: ticketId(child?.connection ?? "", "EPIC-1") }),
    );
    expect(buttonsOf(panel).join(" ")).toContain("하위 1개 할당");
  });
});

describe("할당 대화상자의 러너(GAN-124 D12)", () => {
  const runner = (id: string, overrides: Partial<RunnerChoice> = {}): RunnerChoice => ({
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

  function form(runners: RunnerChoice[], chosen = AUTO_RUNNER) {
    return renderWithMessages(
      <AssignForm
        defaults={{
          runnerProject: "p",
          agent: "claude",
          repos: [{ id: "p", name: "acme/p", isDefault: true, label: null }],
        }}
        runners={runners}
        agents={["claude"]}
        repo="p"
        runner={chosen}
        agent="claude"
        onRepoChange={noop}
        onRunnerChange={noop}
        onAgentChange={noop}
      />,
      ticketsMessages,
    );
  }

  it("Offline 러너는 고를 수 없고 이유를 보인다", () => {
    const runners = [runner("runner-a"), runner("runner-b", { online: false })];
    expect(runnerRowsFor(runners, "p", "claude").find((row) => row.id === "runner-b")).toEqual({
      id: "runner-b",
      name: "runner-b",
      note: { kind: "offline" },
      disabled: true,
    });
    const radio = [...form(runners).matchAll(/<button[^>]*role="radio"[^>]*>[\s\S]*?<\/button>/g)]
      .map((m) => m[0])
      .find((html) => text(html).startsWith("runner-b"));
    expect(radio).toMatch(/aria-disabled="true"|disabled=""/);
    expect(text(radio ?? "")).toContain(messages.assign.runnerOffline);
  });

  it("한도에 닿은 러너를 고르면 … 뒤 시작해요 경고를 보인다", () => {
    const limited = runner("runner-a", {
      usageLimits: [{ provider: "claude", resetsInMs: 3_600_000 }],
    });
    expect(text(form([limited], "runner-a"))).toMatch(/한도에 닿아 .+ 뒤 시작해요/);
  });
});

describe("할당 뒤 흐름(GAN-124 D6)", () => {
  it("할당 토스트의 행동 이름은 진행 중에서 보기다", () => {
    expect(messages.assign.showInProgress).toBe("진행 중에서 보기");
  });
});
