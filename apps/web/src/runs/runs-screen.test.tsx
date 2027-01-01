import { toPullRequestId, toQuestionId } from "@ganger/core";
import { changeRunState, recordRunQuestions, updateRunRecords } from "@ganger/db";
import { describe, expect, it } from "vitest";
import domain from "../../messages/ko/domain.json" with { type: "json" };
import runsJson from "../../messages/ko/runs.json" with { type: "json" };
import { noPanelActions } from "../testing/panel-actions";
import { renderWithMessages } from "../testing/render";
import {
  activeCases,
  commerce,
  endedCases,
  labs,
  minutes,
  now,
  offlineQueuedKey,
  seedDatabase,
} from "../testing/seed";
import { loadPanelRun } from "@ganger/app/home/load";
import { loadRunDetail } from "@ganger/app/run-detail/load";
import { loadRunsBoard } from "@ganger/app/runs/board-load";
import type { RunsBoardPage } from "@ganger/app/runs/board";
import { runsMessages } from "./messages";
import { RunsScreen } from "./runs-screen";
import type { WorkspacePick } from "../shell/workspace-picker";

const noop = () => {};

function render(page: RunsBoardPage, options: { runnerId?: string; allView?: WorkspacePick } = {}) {
  return renderWithMessages(
    <RunsScreen
      page={page}
      {...(options.allView === undefined ? {} : { allView: options.allView })}
      selectedId={undefined}
      runnerId={options.runnerId}
      onSelect={noop}
      onOpen={noop}
      panelActions={noPanelActions}
      onShowMoreEnded={noop}
      runHref={(id) => `/runs/${id}`}
    />,
    runsMessages,
  );
}

const textOf = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const pullRequest = {
  id: toPullRequestId("12"),
  displayId: "#12",
  url: "https://code.example.com/acme/web/pull/12",
  ci: "failure",
  checkedAt: minutes(111),
};
const signals = {
  open: true,
  headCommit: "abc",
  ciFailed: true,
  checkTotal: 7,
  failedCount: 2,
  failedChecks: ["lint", "static"],
  checksTruncated: false,
  conflict: true,
  behindBy: 3,
};

function endWithPr(prState: "open" | "merged" | "closed", ci = "failure") {
  const { db, ids } = seedDatabase();
  const id = ids.get("ACME-10");
  if (id === undefined) throw new Error("seed");
  expect(
    changeRunState(db, id, { to: "ended", agentResult: "reported-success", prState }, minutes(110))
      .ok,
  ).toBe(true);
  updateRunRecords(db, id, {
    pullRequest: {
      ...pullRequest,
      ci,
      signals: { ...signals, ciFailed: ci === "failure", open: prState === "open" },
    },
  });
  return { db, id, page: loadRunsBoard(db, undefined, now) };
}

const rows = (html: string) => html.split('role="option"').slice(1);
const rowOf = (html: string, key: string) =>
  rows(html).find((chunk) => chunk.includes(`>${key}<`)) ?? "";
const resultOf = (row: string) => {
  const cell = /data-run-result="(\w+)">([\s\S]*?)<\/span><\/span>/.exec(row);
  return { text: textOf(cell?.[2] ?? ""), problem: cell?.[1] === "problem" };
};
const groupHeads = (html: string) =>
  [...html.matchAll(/<h2[^>]*>([^<]*)<span[^>]*> <!-- -->(\d+)<\/span><\/h2>/g)].map(
    ([, title, count]) => `${title} ${count}`,
  );

describe("Runs 한 목록(GAN-43)", () => {
  it("도는 중·기다리는 중·날짜 묶음 머리에 개수를 보인다", () => {
    const { db } = seedDatabase();
    const html = render(loadRunsBoard(db, undefined, now, { timeZone: "UTC" }));
    expect(groupHeads(html)).toEqual([
      `${runsJson.groups.live} 3`,
      `${runsJson.groups.queued} 2`,
      `${runsJson.groups.today} ${endedCases.length}`,
    ]);
  });

  it("오늘·어제가 아닌 날은 날짜로 묶는다", () => {
    const { db } = seedDatabase();
    const page = loadRunsBoard(db, undefined, now, { view: "ended", timeZone: "UTC" });
    const html = render({
      ...page,
      groups: [
        ...page.groups,
        { kind: "day", day: Date.UTC(2026, 10, 14), relative: null, count: 1, runs: [] },
        { kind: "day", day: Date.UTC(2026, 10, 16), relative: "yesterday", count: 2, runs: [] },
      ],
    });
    expect(groupHeads(html)).toEqual([
      `${runsJson.groups.today} ${endedCases.length}`,
      "11월 14일 1",
      `${runsJson.groups.yesterday} 2`,
    ]);
  });

  it("줄마다 영어 상태 이름의 알약을 단다", () => {
    const { db } = seedDatabase();
    const html = render(loadRunsBoard(db, undefined, now));
    const pills = rows(html).map((row) => /data-status="[^"]+"[^>]*>([\s\S]*?)<\/span>/.exec(row));
    expect(pills.every((pill) => pill !== null)).toBe(true);
    const text = textOf(html);
    for (const name of [
      domain.runState.running,
      domain.runState["waiting-for-input"],
      domain.runState.disconnected,
      domain.runState.queued,
      domain.summary.succeeded,
      domain.summary.failed,
    ])
      expect(text).toContain(name);
  });

  it("끝난 런 결과는 PR 머지·열림·CI 실패·PR 없음, 실패는 에이전트 결과 문장이다", () => {
    const { db } = seedDatabase();
    const html = render(loadRunsBoard(db, undefined, now));
    expect(resultOf(rowOf(html, "ACME-1"))).toEqual({
      text: runsJson.result.merged.replace("{pr}", "#1"),
      problem: false,
    });
    expect(resultOf(rowOf(html, "ACME-7")).text).toBe(runsJson.result.closed.replace("{pr}", "#7"));
    expect(resultOf(rowOf(html, "ACME-3"))).toEqual({
      text: domain.agentResult["timed-out"],
      problem: true,
    });
    const open = endWithPr("open", "success");
    expect(resultOf(rowOf(render(open.page), "ACME-10")).text).toBe(
      runsJson.result.open.replace("{pr}", pullRequest.displayId),
    );
    const failing = endWithPr("open");
    expect(resultOf(rowOf(render(failing.page), "ACME-10"))).toEqual({
      text: runsJson.result["ci-failed"].replace("{pr}", pullRequest.displayId),
      problem: true,
    });
    const merged = endWithPr("merged");
    expect(resultOf(rowOf(render(merged.page), "ACME-10")).text).toBe(
      runsJson.result.merged.replace("{pr}", pullRequest.displayId),
    );
  });

  it("PR 이 없는 성공은 PR 없음이다", () => {
    const { db, ids } = seedDatabase();
    const id = ids.get("ACME-10");
    if (id === undefined) throw new Error("seed");
    changeRunState(
      db,
      id,
      { to: "ended", agentResult: "reported-success", prState: "none" },
      minutes(110),
    );
    const html = render(loadRunsBoard(db, undefined, now));
    expect(resultOf(rowOf(html, "ACME-10"))).toEqual({
      text: runsJson.result.noPr,
      problem: false,
    });
  });

  it("도는 런은 일하는 중·답을 기다려요, 기다리는 런은 이유를 쓴다", () => {
    const { db } = seedDatabase();
    const html = render(loadRunsBoard(db, undefined, now));
    expect(resultOf(rowOf(html, "ACME-10")).text).toBe(runsJson.word.running);
    expect(resultOf(rowOf(html, "ACME-11")).text).toBe(runsJson.word.question);
    expect(resultOf(rowOf(html, offlineQueuedKey)).text).toBe(
      runsJson.queueReason["runner-offline"],
    );
  });

  it("필터는 전체·지금·끝남·문제와 개수다", () => {
    const { db } = seedDatabase();
    const page = loadRunsBoard(db, undefined, now);
    const html = render(page);
    expect(html).toContain(`aria-label="${runsJson.views.label}"`);
    const viewTabs = html.slice(html.indexOf(`aria-label="${runsJson.views.label}"`));
    const tabs = [
      ...viewTabs
        .slice(0, viewTabs.indexOf("</div>"))
        .matchAll(/role="tab"[^>]*>([\s\S]*?)<\/button>/g),
    ].map(([, inner]) => textOf(inner ?? ""));
    expect(tabs).toEqual([
      `${runsJson.views.all} ${page.counts.all}`,
      `${runsJson.views.now} ${page.counts.now}`,
      `${runsJson.views.ended} ${page.counts.ended}`,
      `${runsJson.views.problem} ${page.counts.problem}`,
    ]);
  });

  it("머리 오른쪽에 끝남·머지·문제 수와 일한 시간 중앙값을 두고 문제가 있으면 문제 색이다", () => {
    const { db } = seedDatabase();
    const page = loadRunsBoard(db, undefined, now);
    const header = /<header[^]*?<\/header>/.exec(render(page))?.[0] ?? "";
    const figures = textOf(header);
    expect(figures).toContain(`${page.summary.ended} 끝남`);
    expect(figures).toContain(`${page.summary.merged} ${domain.prMerged}`);
    expect(figures).toContain(`${page.summary.problem} 문제`);
    expect(figures).toContain("중앙값 29분");
    expect(page.summary.problem).toBeGreaterThan(0);
    expect(header).toContain('data-figure="problem" data-problem=""');
    expect(header).not.toContain("<p");
    const none = render(loadRunsBoard(db, labs, now));
    expect(/<header[^]*?<\/header>/.exec(none)?.[0]).not.toContain("data-figure");
  });

  it("런이 없을 때와 조건에 맞는 런이 없을 때 문장이 다르다", () => {
    const { db } = seedDatabase();
    const page = loadRunsBoard(db, labs, now, { view: "ended" });
    const empty = render({ ...page, view: "all", groups: [] });
    expect(textOf(empty)).toContain(runsJson.list.empty);
    const conditioned = render(
      loadRunsBoard(db, undefined, now, { conditions: { agent: "codex" } }),
    );
    expect(textOf(conditioned)).toContain(runsJson.list.emptyWithConditions);
    const inView = textOf(render({ ...page, groups: [] }));
    expect(inView).toContain(runsJson.list.emptyInView);
    expect(inView).not.toContain(runsJson.list.emptyWithConditions);
  });

  it("러너 카드·자리 표시·다른 Workspace 줄·확인 필요 토글이 없다", () => {
    const { db } = seedDatabase();
    const html = render(loadRunsBoard(db, undefined, now));
    expect(html).not.toContain("data-runner-card");
    expect(html).not.toContain('data-cells="meter"');
    expect(textOf(html)).not.toContain("다른 Workspace에서");
    expect(textOf(html)).not.toContain("확인 필요");
  });

  it("걸린 조건은 지울 수 있는 칩이고, 러너 조건은 칩 없이 러너 고르기 칸 하나로만 보인다(GAN-146 S5)", () => {
    const { db } = seedDatabase();
    const page = loadRunsBoard(db, undefined, now, {
      conditions: { runner: "runner-a", agent: "nobody", days: 14 },
    });
    const html = render(page, { runnerId: "runner-a" });
    expect(html).toContain(`role="group" aria-label="${runsJson.conditions.label}"`);
    expect(html).toContain(">에이전트: nobody<");
    expect(html).toContain('aria-label="에이전트: nobody 조건 지우기"');
    expect(html).not.toContain('data-condition="runner"');
    expect(html).not.toContain(">러너: runner-a<");
    expect(html).not.toContain(">기간: 최근 14일<");
    expect(html).not.toContain('data-condition="days"');
    expect(html).not.toContain(`>${runsJson.conditions.clearAll}<`);
    expect(html).toContain(runsJson.list.emptyWithConditions);
    const runnerOnly = render(
      loadRunsBoard(db, undefined, now, { conditions: { runner: "runner-a" } }),
      { runnerId: "runner-a" },
    );
    expect(runnerOnly).not.toContain(runsJson.conditions.label);
    expect(runnerOnly).toMatch(
      new RegExp(`aria-label="${runsJson.list.runnerLabel}"[^]*?runner-a`),
    );
    expect(render(loadRunsBoard(db, undefined, now))).not.toContain(runsJson.conditions.label);
  });

  it("끝난 런이 더 있으면 더 불러오는 버튼을 둔다", () => {
    const { db } = seedDatabase();
    const page = loadRunsBoard(db, undefined, now, { endedLimit: 2 });
    expect(render(page)).toContain(`>${runsJson.list.loadMore}<`);
    expect(render({ ...page, moreEnded: false })).not.toContain(runsJson.list.loadMore);
  });
});

describe("Runs 문제 탭 내역(GAN-146 S1)", () => {
  it("문제 탭은 내역이 없어도 같은 툴팁 트리거로 그려, 내역이 생기고 없어질 때 탭을 다시 만들지 않는다", () => {
    const { db } = seedDatabase();
    const page = loadRunsBoard(db, undefined, now);
    const problemTab = (html: string) =>
      /<button[^>]*role="tab"[^>]*id="[^"]*-tab-problem"[^>]*>/.exec(html)?.[0] ?? "";
    expect(page.summary.problem).toBeGreaterThan(0);
    const withKinds = problemTab(render(page));
    const none = problemTab(
      render({
        ...page,
        summary: {
          ...page.summary,
          problemKinds: { failed: 0, needsCheck: 0, canceled: 0, ciFailed: 0 },
        },
      }),
    );
    expect(withKinds).toContain("aria-describedby");
    expect(none).toContain("aria-describedby");
  });
});

describe("Runs 자리 기다림 순서(GAN-146 S6)", () => {
  it("같은 러너에 걸린 Queued 런은 이유 문구가 같고 순서를 붙인다", () => {
    const { db } = seedDatabase();
    const page = loadRunsBoard(db, undefined, now);
    const queued = page.groups.find((group) => group.kind === "queued");
    if (queued === undefined) throw new Error("no queued group");
    const [first] = queued.runs;
    if (first === undefined || first.state !== "queued") throw new Error("no queued run");
    const line = [first, { ...first, id: `${first.id}-2`, ticketKey: "ACME-QUEUED-2" }].map(
      (run, index) => ({
        ...run,
        queuedReason: {
          kind: "no-capacity" as const,
          runner: "runner-a",
          position: index + 1,
          waiting: 2,
        },
      }),
    );
    const html = render({
      ...page,
      groups: page.groups.map((group) =>
        group.kind === "queued" ? { ...group, count: line.length, runs: line } : group,
      ),
    });
    const results = [...html.matchAll(/data-run-result="plain"[^>]*>([^]*?)<\/span>/g)].map(
      ([, inner]) => textOf(inner ?? "").trim(),
    );
    expect(results).toContain("자리를 기다려요 · 1번째");
    expect(results).toContain("자리를 기다려요 · 2번째");
    expect(results).not.toContain(runsJson.queueReason.behind);

    const alone = render({
      ...page,
      groups: page.groups.map((group) =>
        group.kind === "queued"
          ? {
              ...group,
              count: 1,
              runs: [{ ...first, queuedReason: { ...line[0]!.queuedReason, waiting: 1 } }],
            }
          : group,
      ),
    });
    expect(textOf(alone)).toContain(runsJson.queueReason["no-capacity"]);
    expect(textOf(alone)).not.toContain("1번째");
  });
});

describe("Runs 머리(GAN-29)", () => {
  it("도는 런·끊긴 런이 있어도 머리에 상황 문장이 없다", () => {
    const { db } = seedDatabase();
    const page = loadRunsBoard(db, undefined, now);
    const header = /<header[^]*?<\/header>/.exec(render(page))?.[0] ?? "";
    expect(header).toMatch(/<h1[^>]*>Runs<\/h1>/);
    expect(header).not.toContain("<p");
    for (const sentence of ["러너와 끊긴 런이", "지금 1개가 돌고", "시작을 기다려요"])
      expect(textOf(header)).not.toContain(sentence);
  });
});

describe("전체 보기의 Workspace 탭(GAN-31)", () => {
  const twoWorkspaces = [
    { id: commerce, name: "Acme Commerce" },
    { id: labs, name: "Acme Labs" },
  ];
  const pick = (overrides: Partial<WorkspacePick> = {}): WorkspacePick => ({
    workspaces: twoWorkspaces,
    workspaceId: commerce,
    todo: {},
    onPick: noop,
    ...overrides,
  });
  const header = (html: string) => /<header[^]*?<\/header>/.exec(html)?.[0] ?? "";

  it("h1 Runs 바로 옆에 Workspace 고르기 탭 묶음을 두고 고른 Workspace 의 지금·끝난 런을 보인다", () => {
    const { db } = seedDatabase();
    const html = render(loadRunsBoard(db, commerce, now), { allView: pick() });
    expect(header(html)).toMatch(
      /<h1[^>]*>Runs<\/h1><div[^>]*>(<div[^>]*>)?<div aria-label="Workspace 고르기"[^>]*role="tablist"/,
    );
    const selected = /<button[^>]*aria-selected="true"[^>]*>([\s\S]*?)<\/button>/.exec(
      header(html),
    );
    expect(textOf(selected?.[1] ?? "")).toContain("Acme Commerce");
    expect(html).toContain(activeCases[0].key);
    expect(html).toContain(endedCases[0]?.key);
    expect(textOf(html)).not.toContain("런은 Workspace를 골라야 보여요");
  });

  it("단일 Workspace 에서는 탭 묶음이 없다", () => {
    const { db } = seedDatabase();
    expect(render(loadRunsBoard(db, commerce, now))).not.toContain("Workspace 고르기");
    expect(
      render(loadRunsBoard(db, commerce, now), {
        allView: pick({ workspaces: [twoWorkspaces[0]!] }),
      }),
    ).not.toContain("Workspace 고르기");
  });
});

describe("Runs 답을 기다리는 줄의 기다린 시간(GAN-140 M5)", () => {
  it("'답을 기다려요 · N분'으로 쓰고, 그 값이 런 패널 머리·Run 상세 폼과 같다", () => {
    const { db, ids } = seedDatabase();
    const runId = ids.get("ACME-11");
    if (runId === undefined) throw new Error("ACME-11 not seeded");
    recordRunQuestions(db, runId, [
      {
        id: toQuestionId("q-wait"),
        body: "Which format?",
        options: [],
        askedAt: new Date(now.getTime() - 6 * 60_000),
      },
    ]);

    const boardRun = loadRunsBoard(db, undefined, now)
      .groups.flatMap((group) => group.runs)
      .find((run) => run.id === runId);
    const panel = loadPanelRun(db, undefined, runId, now)?.run;
    const detail = loadRunDetail(db, runId, now);
    const detailWaited =
      detail.kind === "found" &&
      detail.run.status.state === "waiting-for-input" &&
      detail.run.status.inputSince !== null
        ? now.getTime() - Date.parse(detail.run.status.inputSince)
        : null;

    expect(boardRun?.waitingMs).toBe(6 * 60_000);
    expect(panel?.state === "waiting-for-input" ? panel.waitingMs : null).toBe(boardRun?.waitingMs);
    expect(detailWaited).toBe(boardRun?.waitingMs);

    const row = textOf(render(loadRunsBoard(db, undefined, now)));
    expect(row).toContain(runsJson.waited.question.replace("{elapsed}", "6분"));
  });
});
