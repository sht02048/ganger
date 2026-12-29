import { toPermissionRequestId, toQuestionId } from "@ganger/core";
import type { RunId } from "@ganger/core";
import { answerRunQuestion, recordPermissionWaits, recordRunQuestions } from "@ganger/db";
import type { Database } from "@ganger/db";
import { describe, expect, it } from "vitest";
import domainJson from "../../messages/ko/domain.json" with { type: "json" };
import homeJson from "../../messages/ko/home.json" with { type: "json" };
import runJson from "../../messages/ko/run.json" with { type: "json" };
import runsJson from "../../messages/ko/runs.json" with { type: "json" };
import statsJson from "../../messages/ko/stats.json" with { type: "json" };
import { loadPanelRun } from "@ganger/app/home/load";
import { todoTagOf } from "@ganger/app/home/model";
import { loadRunDetail } from "@ganger/app/run-detail/load";
import type { BoardRun } from "@ganger/app/runs/board";
import { loadRunsBoard } from "@ganger/app/runs/board-load";
import { loadTicketRuns } from "@ganger/app/tickets/load";
import { cardStatus } from "../home/run-text";
import { RunDetailScreen } from "../run-detail/run-detail-screen";
import { runMessages } from "../run-detail/messages";
import { noPanelActions } from "../testing/panel-actions";
import { pillsOf } from "../testing/pills";
import { renderWithMessages } from "../testing/render";
import { commerce, minutes, now, seedDatabase } from "../testing/seed";
import { runDisplayStatus } from "../tickets/tickets-screen";
import { runsMessages } from "./messages";
import { boardRunStatus, RunsScreen } from "./runs-screen";

const noop = () => {};
const WAITING_KEY = "ACME-11";

function must(id: RunId | undefined): RunId {
  if (id === undefined) throw new Error("run not seeded");
  return id;
}

function boardRun(db: Database, key: string): BoardRun {
  const run = loadRunsBoard(db, commerce, now)
    .groups.flatMap((group) => group.runs)
    .find((candidate) => candidate.ticketKey === key);
  if (run === undefined) throw new Error(`${key} not on board`);
  return run;
}

function shownStatuses(db: Database, id: RunId) {
  const run = boardRun(db, WAITING_KEY);
  const panel = loadPanelRun(db, commerce, id, now);
  if (panel === null) throw new Error("no panel run");
  const ticketRun = Object.values(loadTicketRuns(db, commerce, now).runsByTicket)
    .map((facts) => facts.lastRun)
    .find((candidate) => candidate?.id === id);
  if (ticketRun === undefined || ticketRun === null) throw new Error("no ticket run");
  const page = loadRunsBoard(db, commerce, now);
  const row = renderWithMessages(
    <RunsScreen
      page={page}
      selectedId={undefined}
      onSelect={noop}
      onOpen={noop}
      panelActions={noPanelActions}
      runHref={(runId) => `/runs/${runId}`}
    />,
    runsMessages,
  );
  const rowHtml = row.slice(
    row.indexOf(`>${WAITING_KEY}<`) - 2000,
    row.indexOf(`>${WAITING_KEY}<`),
  );
  return {
    row: boardRunStatus(run),
    rendered: pillsOf(rowHtml).at(-1)?.status,
    panel: cardStatus(panel.run, panel.tagged ? todoTagOf(panel.run) : null),
    ticket: runDisplayStatus(ticketRun),
  };
}

describe("도는 런의 상태 이름(GAN-125 E1)", () => {
  it("무엇을 기다리는지 모르면 Runs 줄·패널 머리·Tickets 행이 모두 Waiting for Input 이다", () => {
    const { db, ids } = seedDatabase();
    const statuses = shownStatuses(db, must(ids.get(WAITING_KEY)));
    expect(statuses).toEqual({
      row: "waiting-for-input",
      rendered: "waiting-for-input",
      panel: "waiting-for-input",
      ticket: "waiting-for-input",
    });
  });

  it("질문을 기다리면 세 곳 모두 Dashboard 와 같은 Question 알약이다", () => {
    const { db, ids } = seedDatabase();
    const id = must(ids.get(WAITING_KEY));
    recordRunQuestions(db, id, [
      { id: toQuestionId("q-1"), body: "어느 쪽일까요?", options: [], askedAt: minutes(100) },
    ]);
    expect(shownStatuses(db, id)).toEqual({
      row: "question",
      rendered: "question",
      panel: "question",
      ticket: "question",
    });
  });

  it("Human Check 도 세 곳이 같은 알약이다", () => {
    const { db, ids } = seedDatabase();
    const id = must(ids.get(WAITING_KEY));
    recordRunQuestions(db, id, [
      {
        id: toQuestionId("q-check"),
        kind: "human-check",
        body: "화면을 확인해 주세요",
        options: [],
        askedAt: minutes(100),
      },
    ]);
    expect(new Set(Object.values(shownStatuses(db, id)))).toEqual(new Set(["human-check"]));
  });

  it("허용을 기다리면 세 곳이 Permission 이다", () => {
    const { db, ids } = seedDatabase();
    const id = must(ids.get(WAITING_KEY));
    recordPermissionWaits(db, id, [
      { id: toPermissionRequestId("perm-1"), detail: "rm -rf build", requestedAt: minutes(100) },
    ]);
    expect(new Set(Object.values(shownStatuses(db, id)))).toEqual(new Set(["permission"]));
  });

  it("답을 남겨 전하기를 기다리는 런은 세 곳이 다시 Waiting for Input 이다", () => {
    const { db, ids } = seedDatabase();
    const id = must(ids.get(WAITING_KEY));
    const questionId = toQuestionId("q-1");
    recordRunQuestions(db, id, [
      { id: questionId, body: "어느 쪽일까요?", options: [], askedAt: minutes(100) },
    ]);
    answerRunQuestion(db, { runId: id, questionId, answer: "왼쪽" }, minutes(110));
    expect(new Set(Object.values(shownStatuses(db, id)))).toEqual(new Set(["waiting-for-input"]));
  });
});

describe("실패 원인 낱말(GAN-125 E2)", () => {
  const causes = [
    "reported-failure",
    "ended-without-report",
    "timed-out",
    "stopped-waiting-for-input",
    "runner-disconnected",
    "worktree-missing",
    "could-not-start",
  ] as const;
  const words: Record<(typeof causes)[number], string> = {
    "reported-failure": "실패 보고",
    "ended-without-report": "보고 없이 멈춤",
    "timed-out": "시간 초과",
    "stopped-waiting-for-input": domainJson.agentResult["stopped-waiting-for-input"],
    "runner-disconnected": domainJson.agentResult["runner-disconnected"],
    "worktree-missing": domainJson.agentResult["worktree-missing"],
    "could-not-start": domainJson.agentResult["could-not-start"],
  };

  it.each(causes)(
    "%s 는 Runs 결과 칸·런 패널이 같은 짧은 꼴을 쓰고 Stats 문장은 그 낱말로 시작한다",
    (cause) => {
      const word = words[cause];
      expect(domainJson.agentResult[cause]).toBe(word);
      expect(homeJson.sheet.timeline.ended[cause]).toBe(word);
      expect(statsJson.failures.reasons[cause].startsWith(`${word}:`)).toBe(true);
    },
  );

  it("Runs 결과 칸에 실패 원인의 짧은 꼴이 보인다", () => {
    const { db } = seedDatabase();
    const html = renderWithMessages(
      <RunsScreen
        page={loadRunsBoard(db, commerce, now, { conditions: { days: 7 } })}
        selectedId={undefined}
        onSelect={noop}
        onOpen={noop}
        panelActions={noPanelActions}
        runHref={(runId) => `/runs/${runId}`}
      />,
      runsMessages,
    );
    const results = [...html.matchAll(/data-run-result="problem"[^>]*>(?:<[^>]+>)*([^<]+)</g)].map(
      (match) => match[1],
    );
    expect(results).toEqual(
      expect.arrayContaining([words["reported-failure"], words["timed-out"]]),
    );
  });
});

describe("터미널 끝부분으로 바로 가기(GAN-125 E3)", () => {
  it("#log 로 연 런 상세는 로그 탭을 고른 채로 연다", () => {
    const { db, ids } = seedDatabase();
    const page = loadRunDetail(db, must(ids.get("ACME-2")), now);
    if (page.kind !== "found") throw new Error("detail not found");
    const resolved = () => Promise.resolve();
    const render = (openAtLog: boolean) =>
      renderWithMessages(
        <RunDetailScreen
          page={page}
          runsHref="/runs"
          runHref={(run) => `/runs/${run}`}
          runnerHref={(runner) => `/runs?runner=${runner}`}
          onAnswer={resolved}
          onHumanCheck={resolved}
          onDeny={resolved}
          onCancel={resolved}
          onRemoveWorktree={resolved}
          onContinue={resolved}
          onStopPreviousAgent={resolved}
          onControl={() => Promise.resolve("requested" as const)}
          onStartWithoutWaiting={resolved}
          onSendAgentMessage={() => Promise.resolve("requested" as const)}
          onRefreshLog={resolved}
          openAtLog={openAtLog}
        />,
        runMessages,
      );
    const selected = (html: string) =>
      /aria-selected="true"[^>]*>([^<]+)</.exec(html.slice(html.indexOf('role="tablist"')))?.[1];
    expect(selected(render(true))).toBe(runJson.tabs.log);
    expect(selected(render(false))).toBe(runJson.tabs.exchange);
  });
});

describe("기간 고르기(GAN-125 E4)", () => {
  it("Runs 는 Stats 와 같은 7·14·30일 기간 고르기를 도구 줄 오른쪽 끝에 두고, 넘어온 기간은 칩 없이 값에만 들어간다", () => {
    const { db } = seedDatabase();
    const html = renderWithMessages(
      <RunsScreen
        page={loadRunsBoard(db, commerce, now, { conditions: { days: 14 } })}
        selectedId={undefined}
        onSelect={noop}
        onOpen={noop}
        panelActions={noPanelActions}
        runHref={(runId) => `/runs/${runId}`}
      />,
      runsMessages,
    );
    const tools = html.slice(html.indexOf("data-list-tools"));
    const picker = tools.slice(tools.indexOf("data-period-picker"));
    expect(picker).toContain(`aria-label="${domainJson.period.label}"`);
    expect([...picker.matchAll(/role="tab"[^>]*>([^<]+)</g)].map((match) => match[1])).toEqual([
      "7일",
      "14일",
      "30일",
    ]);
    expect(/aria-selected="true"[^>]*>([^<]+)</.exec(picker)?.[1]).toBe("14일");
    expect(html).not.toContain('data-condition="days"');
    expect(html).not.toContain(`aria-label="${runsJson.conditions.label}"`);
  });
});
