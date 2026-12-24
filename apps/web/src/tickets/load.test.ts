import {
  toAgentId,
  toLabelId,
  toRunnerProjectId,
  toTicketKey,
  toTrackerConnectionId,
  toTrackerProjectId,
  toTrackerStateId,
} from "@ganger/core";
import { assignRun, listRuns } from "@ganger/db";
import type { FakeTracker } from "@ganger/core/testing";
import { describe, expect, it } from "vitest";
import {
  MAX_PAGES,
  PAGE_SIZE,
  loadFinishedTickets,
  loadTrackerTicketByKey,
  loadTicketBlockers,
  loadTicketRunHistory,
  loadTicketRuns,
  loadTicketsPage,
  loadTicketsWithRuns,
  loadTrackerTickets,
  ticketId,
} from "@ganger/app/tickets/load";
import { mergeTicketsPage } from "@ganger/app/tickets/merge";
import { TICKET_FILTERS, lastRun, matchesFilter } from "@ganger/app/tickets/model";
import type { TicketFilter, TicketView, TicketsPage } from "@ganger/app/tickets/model";
import { T0, connection, docsProject, labs, now, setupTickets } from "./test-fixtures";
import type { TicketsFixture } from "./test-fixtures";

function byKey(page: TicketsPage, key: string): TicketView {
  const found = page.tickets.find((t) => t.key === key);
  if (found === undefined) throw new Error(`no ticket ${key}`);
  return found;
}

function keysIn(page: TicketsPage, filter: TicketFilter): string[] {
  return page.tickets.filter((t) => matchesFilter(t, filter)).map((t) => t.key);
}

function addDocs(tracker: FakeTracker, total: number): void {
  for (let i = 2; i <= total; i += 1) {
    tracker.addTicket({
      key: toTicketKey(`DOC-${i}`),
      title: `DOC-${i} 제목`,
      body: "",
      url: `https://linear.example.com/acme/issue/DOC-${i}`,
      labels: [],
      project: { id: docsProject, name: "Docs" },
      state: { id: toTrackerStateId("st-todo"), name: "Todo", category: "unstarted" },
      updatedAt: T0,
    });
  }
}

describe("Tickets 읽기", () => {
  it("가짜 Tracker 의 티켓을 Workspace 트래커 프로젝트마다 읽고 마지막 런의 요약 결과를 붙인다", async () => {
    const { context } = setupTickets();
    const page = await loadTicketsPage(context, undefined, now);

    expect(page.workspace.kind).toBe("one");
    expect(page.tickets.map((t) => t.key)).toEqual([
      "ACME-6",
      "ACME-5",
      "ACME-4",
      "ACME-3",
      "ACME-2",
      "ACME-1",
      "DOC-1",
    ]);
    expect(lastRun(byKey(page, "ACME-1"))).toMatchObject({
      state: "ended",
      agentResult: "reported-success",
      prState: "merged",
      pullRequest: null,
      summary: "succeeded",
    });
    expect(lastRun(byKey(page, "ACME-2"))).toMatchObject({
      state: "ended",
      prState: "open",
      summary: "failed",
    });
    expect(lastRun(byKey(page, "ACME-3"))).toMatchObject({ state: "running" });
    expect(lastRun(byKey(page, "ACME-4"))).toMatchObject({ state: "queued" });
    expect(lastRun(byKey(page, "ACME-6"))).toBeUndefined();
  });

  it("티켓 식별값은 주소(sel)를 거쳐도 그대로다(0054)", () => {
    const id = ticketId(connection, "ACME-6");
    const url = new URL("https://factory.example.com/tickets");
    url.searchParams.set("sel", id);
    expect(new URL(url.href).searchParams.get("sel")).toBe(id);
    expect(ticketId("a", "b-c")).not.toBe(ticketId("a-b", "c"));
  });

  it("목록은 티켓마다 최근 런 하나와 런 개수만 담고, 런 목록은 그 티켓 것만 새 것부터 읽는다(GAN-173 C1)", () => {
    const { db } = setupTickets();
    const ticket = { connection, key: toTicketKey("ACME-1") };
    const third = assignRun(db, {
      ticket,
      trackerProject: toTrackerProjectId("tp-web"),
      runnerProject: toRunnerProjectId("github:acme/web"),
      agent: toAgentId("claude"),
      now,
    });
    if (!third.ok) throw new Error(third.reason);
    const stored = listRuns(db, { ticket }).map((run) => run.id);
    expect(stored).toHaveLength(3);

    const facts = loadTicketRuns(db, undefined, now).runsByTicket[ticketId(connection, "ACME-1")];
    expect(facts?.lastRun).toMatchObject({ id: third.run.id, state: "queued" });
    expect(facts?.runCount).toBe(3);
    expect(JSON.stringify(facts)).not.toContain(stored[0]);

    const history = loadTicketRunHistory(db, { ws: undefined, connection, key: "ACME-1" }, now);
    expect(history.map((run) => run.id)).toEqual(stored.toReversed());
    expect(history[0]).toEqual(facts?.lastRun);
    expect(history[2]).toMatchObject({ summary: "failed", agentResult: "timed-out" });
  });

  it("런 목록은 고른 Workspace의 런만 읽고, 전체 보기나 런 없는 티켓이면 비어 있다(GAN-173)", () => {
    const { db } = setupTickets();
    const read = (ws: string | undefined, key: string) =>
      loadTicketRunHistory(db, { ws, connection, key }, now);
    expect(read(undefined, "ACME-1")).toHaveLength(2);
    expect(read(labs, "ACME-1")).toEqual([]);
    expect(read("all", "ACME-1")).toEqual([]);
    expect(read(undefined, "ACME-6")).toEqual([]);
  });

  it("MCP 목록에 쓰는 티켓별 런은 티켓마다 읽은 런 목록과 같다(GAN-173)", async () => {
    const { context } = setupTickets();
    const { page, runsByTicket } = await loadTicketsWithRuns(context, undefined, now);
    expect(page).toEqual(await loadTicketsPage(context, undefined, now));
    for (const ticket of page.tickets) {
      const history = loadTicketRunHistory(
        context.db,
        { ws: undefined, connection: ticket.connection, key: ticket.key },
        now,
      );
      expect(runsByTicket.get(ticket.id) ?? []).toEqual(history);
      expect(ticket.runCount).toBe(history.length);
      expect(lastRun(ticket)).toEqual(history[0]);
    }
  });

  it("티켓 정보와 자동 할당 라벨, Mapping 기본값을 담는다", async () => {
    const { context } = setupTickets();
    const page = await loadTicketsPage(context, undefined, now);
    const ticket = byKey(page, "ACME-6");
    expect(ticket).toMatchObject({
      id: ticketId(connection, "ACME-6"),
      title: "ACME-6 제목",
      url: "https://linear.example.com/acme/issue/ACME-6",
      trackerProject: { id: "tp-web", name: "Web" },
      trackerState: { name: "Todo", category: "unstarted" },
      labels: [
        { name: "factory", autoAssign: true },
        { name: "bug", autoAssign: false },
      ],
      assignability: {
        kind: "ready",
        defaults: { runnerProject: "github:acme/web", agent: "claude" },
      },
    });
    expect(byKey(page, "DOC-1").assignability).toEqual({ kind: "no-mapping" });
  });

  it("진행 중이거나 Queued 인 런이 있는 티켓은 할당할 수 없다고 표시한다", async () => {
    const { context, ids } = setupTickets();
    const page = await loadTicketsPage(context, undefined, now);
    for (const key of ["ACME-3", "ACME-4", "ACME-5"]) {
      expect(byKey(page, key).assignability).toEqual({ kind: "active-run", runId: ids.get(key) });
    }
    expect(byKey(page, "ACME-1").assignability.kind).toBe("ready");
  });

  it("한 트래커 프로젝트를 읽지 못해도 나머지는 보이고 이유를 남긴다", async () => {
    const { context } = setupTickets();
    const page = await loadTicketsPage(context, undefined, now);
    expect(page.errors).toEqual([{ trackerProject: "Broken", reason: "unauthorized" }]);
    expect(page.tickets.length).toBe(7);
  });

  it("상한보다 많은 트래커 프로젝트는 상한까지만 읽고 잘렸다고 남긴다(0054)", async () => {
    const { context, tracker } = setupTickets();
    const limit = MAX_PAGES * PAGE_SIZE;
    addDocs(tracker, limit + 1);
    const page = await loadTicketsPage(context, undefined, now);
    expect(page.truncated).toEqual([{ trackerProject: "Docs", limit }]);
    expect(page.tickets.filter((t) => t.trackerProject.name === "Docs")).toHaveLength(limit);
    expect(page.tickets.filter((t) => t.trackerProject.name === "Web")).toHaveLength(6);
  });

  it("상한에 꼭 맞으면 잘렸다고 하지 않는다", async () => {
    const { context, tracker } = setupTickets();
    addDocs(tracker, MAX_PAGES * PAGE_SIZE);
    const page = await loadTicketsPage(context, undefined, now);
    expect(page.truncated).toEqual([]);
    expect(page.tickets.filter((t) => t.trackerProject.name === "Docs")).toHaveLength(
      MAX_PAGES * PAGE_SIZE,
    );
  });

  it("필터: 마지막 런으로 할당할 수 있음·처리할 일·진행 중·끝남을 가른다(GLOSSARY Tickets 필터)", async () => {
    const { context } = setupTickets();
    const page = await loadTicketsPage(context, undefined, now);
    expect(Object.fromEntries(TICKET_FILTERS.map((f) => [f, keysIn(page, f)]))).toEqual({
      all: ["ACME-6", "ACME-5", "ACME-4", "ACME-3", "ACME-2", "ACME-1", "DOC-1"],
      assignable: ["ACME-6", "ACME-2", "DOC-1"],
      todo: ["ACME-5", "ACME-2"],
      "in-progress": ["ACME-4", "ACME-3"],
      done: ["ACME-1"],
    });
  });

  it("러너는 Workspace 와 상관없이 모두, 에이전트는 모든 Mapping 에서 모은다", async () => {
    const { context } = setupTickets();
    const page = await loadTicketsPage(context, labs, now);
    expect(page.tickets.map((t) => t.key)).toEqual(["LAB-1"]);
    expect(page.runners.map((r) => [r.id, r.online, r.assignmentBlocked])).toEqual([
      ["runner-a", true, false],
      ["runner-b", false, false],
      ["runner-c", true, true],
      ["runner-d", true, false],
    ]);
    expect(page.agents).toEqual(["claude", "codex"]);
  });

  it("러너마다 지금 비어 있는 자리 수를 싣는다: capacity 에서 끝나지 않은 런을 뺀다(GAN-144 Q8)", async () => {
    const { context, db } = setupTickets();
    const page = await loadTicketsPage(context, labs, now);
    const active = listRuns(db).filter((run) => run.state !== "ended");
    expect(page.runners.map((r) => [r.id, r.free])).toEqual(
      ["runner-a", "runner-b", "runner-c", "runner-d"].map((id) => [
        id,
        Math.max(0, 2 - active.filter((run) => run.runnerId === id).length),
      ]),
    );
    expect(page.runners.some((r) => r.free < 2)).toBe(true);
  });

  it('"전체"에서는 트래커를 읽지 않는다', async () => {
    const { context, tracker } = setupTickets();
    let calls = 0;
    const original = tracker.listProjectTickets.bind(tracker);
    tracker.listProjectTickets = (...args) => {
      calls += 1;
      return original(...args);
    };
    const page = await loadTicketsPage(context, "all", now);
    expect(page.workspace.kind).toBe("all");
    expect(page.tickets).toEqual([]);
    expect(calls).toBe(0);
  });
});

describe("읽는 범위(GAN-172)", () => {
  const longAgo = new Date(now.getTime() - 15 * 24 * 60 * 60_000);
  const parent = {
    id: "issue-doc-parent",
    key: toTicketKey("DOC-100"),
    title: "상위",
    url: "https://linear.example.com/acme/issue/DOC-100",
    state: { name: "Todo", category: "unstarted" },
  };

  function addChild(tracker: FakeTracker, key: string, category: string, updatedAt: Date): void {
    tracker.addTicket({
      key: toTicketKey(key),
      title: `${key} 제목`,
      body: "",
      url: `https://linear.example.com/acme/issue/${key}`,
      labels: [],
      project: { id: docsProject, name: "Docs" },
      state: { id: toTrackerStateId(`st-${category}`), name: category, category },
      updatedAt,
      ancestors: [parent],
    });
  }

  function setupFamily() {
    const fixture = setupTickets();
    addChild(fixture.tracker, "DOC-101", "unstarted", longAgo);
    addChild(fixture.tracker, "DOC-102", "started", now);
    for (const key of ["DOC-103", "DOC-104", "DOC-105"])
      addChild(fixture.tracker, key, "completed", longAgo);
    return fixture;
  }

  it("안 끝난 티켓과 최근 끝난 티켓만 읽고, 진행 숫자는 읽지 않은 하위까지 센다", async () => {
    const { context, tracker } = setupFamily();
    addChild(tracker, "DOC-106", "canceled", now);
    const page = await loadTicketsPage(context, undefined, now);

    const keys = page.tickets.map((t) => t.key).filter((key) => key.startsWith("DOC-10"));
    expect(keys.toSorted()).toEqual(["DOC-101", "DOC-102", "DOC-106"]);
    expect(page.childProgress[ticketId(connection, "DOC-100")]).toEqual({
      done: 3,
      inProgress: 1,
      remaining: 1,
      total: 5,
    });
  });

  it("목록에 없는 오래된 끝난 티켓도 키로 읽고, 다른 Workspace 의 티켓은 주지 않는다", async () => {
    const { context } = setupFamily();
    const keysOf = async (ws: string) =>
      (await loadTrackerTicketByKey(context, ws, "DOC-103")).tickets.map(({ key }) => key);
    expect(await keysOf("ws-commerce")).toEqual(["DOC-103"]);
    expect(await keysOf(labs)).toEqual([]);
  });

  it("오래된 끝난 티켓은 커서로 이어 읽고, 다 읽으면 커서를 남기지 않는다", async () => {
    const { context, tracker } = setupTickets();
    for (let i = 0; i < PAGE_SIZE + 1; i += 1)
      addChild(tracker, `DOC-${1000 + i}`, "completed", longAgo);

    const first = await loadFinishedTickets(context, { ws: undefined, cursors: null });
    expect(first.tickets).toHaveLength(PAGE_SIZE);
    expect(first.errors).toEqual([{ trackerProject: "Broken", reason: "unauthorized" }]);
    expect(first.next.toSorted((a, b) => a.projectId.localeCompare(b.projectId))).toEqual([
      { connection, projectId: "tp-broken", after: null },
      { connection, projectId: docsProject, after: String(PAGE_SIZE) },
    ]);

    const second = await loadFinishedTickets(context, {
      ws: undefined,
      cursors: first.next.filter((cursor) => cursor.projectId === docsProject),
    });
    expect(second.tickets).toHaveLength(1);
    expect(second.next).toEqual([]);
  });
});

describe("고른 티켓의 선행 티켓 읽기(0160)", () => {
  const read = (context: TicketsFixture["context"], key: string, ws = "ws-commerce") =>
    loadTicketBlockers(context, { ws, connection, key });

  it("관계를 읽으면 선행 티켓을 돌려주고 없으면 빈 목록이다", async () => {
    const { context, tracker } = setupTickets();
    tracker.relations.set(toTicketKey("ACME-3"), {
      priority: "high",
      blockers: [
        {
          key: toTicketKey("ACME-9"),
          title: "앞 티켓",
          state: { id: toTrackerStateId("done"), name: "Done", category: "completed" },
        },
      ],
    });

    expect(await read(context, "ACME-3")).toEqual({
      ok: true,
      blockers: [
        { key: "ACME-9", title: "앞 티켓", stateName: "Done", stateCategory: "completed" },
      ],
    });
    expect(await read(context, "ACME-2")).toEqual({ ok: true, blockers: [] });
  });

  it("트래커가 티켓을 찾지 못하거나 읽기에 실패하면 없음이 아니라 실패다", async () => {
    const { context, tracker } = setupTickets();

    expect(await read(context, "ACME-404")).toEqual({ ok: false, reason: "not-found" });
    tracker.relationsError = new Error("network");
    expect(await read(context, "ACME-3")).toEqual({ ok: false, reason: "failed" });
  });
});

describe("Tickets 를 DB 부분과 트래커 부분으로 나눠 읽기(0127)", () => {
  function countTrackerReads(tracker: FakeTracker): () => number {
    let calls = 0;
    const tickets = tracker.listProjectTickets.bind(tracker);
    const labels = tracker.listLabels.bind(tracker);
    tracker.listProjectTickets = (...args) => {
      calls += 1;
      return tickets(...args);
    };
    tracker.listLabels = (...args) => {
      calls += 1;
      return labels(...args);
    };
    return () => calls;
  }

  it("DB 부분은 트래커를 읽지 않는다", () => {
    const { context, tracker } = setupTickets();
    const calls = countTrackerReads(tracker);
    const runs = loadTicketRuns(context.db, undefined, now);
    expect(calls()).toBe(0);
    expect(runs.projects.map((p) => p.name).toSorted()).toEqual(["Broken", "Docs", "Web"]);
  });

  it("두 부분을 합치면 MCP 가 쓰는 loadTicketsPage 와 같은 모양이다", async () => {
    const { context } = setupTickets();
    const merged = mergeTicketsPage(
      loadTicketRuns(context.db, undefined, now),
      await loadTrackerTickets(context, undefined),
    );
    expect(merged).toEqual(await loadTicketsPage(context, undefined, now));
  });

  it("트래커 부분은 트래커 프로젝트마다 라벨을 함께 돌려준다", async () => {
    const { context, tracker } = setupTickets();
    tracker.labels.set(toTrackerProjectId("tp-web"), [
      { id: toLabelId("label-z"), name: "zeta" },
      { id: toLabelId("label-a"), name: "alpha" },
    ]);
    const data = await loadTrackerTickets(context, undefined);
    expect(data.labels.find((p) => p.projectId === "tp-web")?.labels).toEqual({
      ok: true,
      items: [
        { id: "label-a", name: "alpha" },
        { id: "label-z", name: "zeta" },
      ],
    });
  });

  it("런이 바뀌면 트래커를 다시 읽지 않고 DB 부분만으로 할당할 수 있음을 다시 계산한다", async () => {
    const { context, tracker } = setupTickets();
    const trackerData = await loadTrackerTickets(context, undefined);
    const calls = countTrackerReads(tracker);
    const before = mergeTicketsPage(loadTicketRuns(context.db, undefined, now), trackerData);
    expect(byKey(before, "ACME-6").assignability.kind).toBe("ready");

    const assigned = assignRun(context.db, {
      ticket: { connection: toTrackerConnectionId(connection), key: toTicketKey("ACME-6") },
      trackerProject: toTrackerProjectId("tp-web"),
      runnerProject: toRunnerProjectId("github:acme/web"),
      agent: toAgentId("claude"),
      now,
    });
    if (!assigned.ok) throw new Error(assigned.reason);
    const after = mergeTicketsPage(loadTicketRuns(context.db, undefined, now), trackerData);

    expect(byKey(after, "ACME-6").assignability).toEqual({
      kind: "active-run",
      runId: assigned.run.id,
    });
    expect(calls()).toBe(0);
  });
});
