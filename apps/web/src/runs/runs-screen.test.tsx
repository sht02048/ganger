import { toPullRequestId, toRunId } from "@ganger/core";
import {
  changeRunState,
  getRun,
  recordGhAccounts,
  requestRunCancel,
  updateRunRecords,
} from "@ganger/db";
import { describe, expect, it } from "vitest";
import domain from "../../messages/ko/domain.json" with { type: "json" };
import runsJson from "../../messages/ko/runs.json" with { type: "json" };
import { labeledTimesOf } from "../testing/labeled-times";
import { renderWithMessages } from "../testing/render";
import {
  activeCases,
  addTitledRun,
  commerce,
  endedCases,
  labs,
  minutes,
  now,
  offlineQueuedKey,
  seedDatabase,
} from "../testing/seed";
import { loadRunsBoard } from "@ganger/app/runs/board-load";
import type { BoardRun, RunsBoardPage } from "@ganger/app/runs/board";
import { runsMessages } from "./messages";
import { RunPanelBody } from "./run-panel";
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
      onShowMoreEnded={noop}
      runHref={(id) => `/runs/${id}`}
    />,
    runsMessages,
  );
}

function panelHtml(run: BoardRun) {
  return renderWithMessages(
    <RunPanelBody run={run} detailHref={`/runs/${run.id}`} onOpenDetail={noop} />,
    runsMessages,
  );
}

const textOf = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();

function find(page: RunsBoardPage, id: string | undefined): BoardRun {
  const run = page.groups.flatMap((g) => g.runs).find((r) => r.id === id);
  if (run === undefined) throw new Error("run not on page");
  return run;
}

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
    const tabs = [...html.matchAll(/role="tab"[^>]*>([\s\S]*?)<\/button>/g)].map(([, inner]) =>
      textOf(inner ?? ""),
    );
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
    expect(figures).toContain(`${page.summary.merged} 머지`);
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

  it("걸린 조건은 지울 수 있는 칩이고 Stats 의 Failed 조건도 칩이다", () => {
    const { db } = seedDatabase();
    const page = loadRunsBoard(db, undefined, now, {
      conditions: { runner: "runner-a", agent: "codex", days: 7 },
      failedOnly: true,
    });
    const html = render(page);
    expect(html).toContain(`role="group" aria-label="${runsJson.conditions.label}"`);
    expect(html).toContain(">러너: runner-a<");
    expect(html).toContain('aria-label="러너: runner-a 조건 지우기"');
    expect(html).toContain(">기간: 최근 7일<");
    expect(html).toContain(`>${runsJson.conditions.failed}<`);
    expect(html).toContain(`>${runsJson.conditions.clearAll}<`);
    expect(html).toContain(runsJson.list.emptyWithConditions);
    expect(render(loadRunsBoard(db, undefined, now))).not.toContain(runsJson.conditions.label);
  });

  it("끝난 런이 더 있으면 더 불러오는 버튼을 둔다", () => {
    const { db } = seedDatabase();
    const page = loadRunsBoard(db, undefined, now, { endedLimit: 2 });
    expect(render(page)).toContain(`>${runsJson.list.loadMore}<`);
    expect(render({ ...page, moreEnded: false })).not.toContain(runsJson.list.loadMore);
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

describe("Runs 패널(0173)", () => {
  it("PR CI 실패면 처리할 일 상자에 실패한 검사 보기와 이어서 맡기기를 둔다", () => {
    const { page, id } = endWithPr("open");
    const html = panelHtml({ ...find(page, id), canContinue: true });
    const text = textOf(html);
    expect(text).toContain(runsJson.panel.todoTitle);
    expect(text).toContain(runsJson.panel.prSection.failedChecks);
    expect(text).toContain(runsJson.panel.continue);
    expect(html).toContain(`href="${pullRequest.url}/checks"`);
    expect(text).toContain("7개 중 2개 실패");
    expect(text).toContain("3커밋 뒤");
    expect(html.match(/data-variant="primary"/g)).toHaveLength(1);
  });

  it("끝난 때와 PR 을 읽은 때는 시간만 보이고 뜻은 숨긴 글과 툴팁에 둔다(0216)", () => {
    const { page, id } = endWithPr("open");
    const html = panelHtml(find(page, id));
    const times = labeledTimesOf(html);
    const ended = times.find((time) => time.title === runsJson.panel.endedLabel);
    const read = times.find((time) => time.title === runsJson.panel.prSection.readLabel);
    expect(ended).toMatchObject({ hidden: runsJson.panel.endedLabel });
    expect(read).toMatchObject({ hidden: runsJson.panel.prSection.readLabel });
    const text = textOf(html);
    expect(text).toMatch(
      new RegExp(`${runsJson.panel.endedLabel} ${ended?.visible ?? "?"} · \\S.* 걸림`),
    );
    expect(text).not.toMatch(/ (끝남|읽음)( |$)/);
  });

  it("이어서 맡길 수 없는 런에는 이어서 맡기기를 두지 않는다", () => {
    const { page, id } = endWithPr("open");
    const html = panelHtml({ ...find(page, id), canContinue: false });
    expect(textOf(html)).not.toContain(runsJson.panel.continue);
  });

  it("런 상세로 가는 버튼은 이동임을 문구로 드러낸다", () => {
    const { db, ids } = seedDatabase();
    const run = find(loadRunsBoard(db, undefined, now), ids.get("ACME-10"));
    const text = textOf(panelHtml({ ...run, nextStep: "paused" }));
    expect(text).toContain(runsJson.panel.inDetail.paused);
  });

  it("Merged PR 은 처리할 일 없이 CI 줄만 둔다", () => {
    const { page, id } = endWithPr("merged", "success");
    const html = panelHtml(find(page, id));
    const text = textOf(html);
    expect(text).not.toContain(runsJson.panel.todoTitle);
    expect(text).toContain(runsJson.panel.prSection.state.merged);
    expect(text).not.toContain(runsJson.panel.prSection.conflict);
  });

  it("런 정보는 에이전트와 결과이고 런 상세 열기 링크를 둔다", () => {
    const { page, id } = endWithPr("open");
    const html = panelHtml(find(page, id));
    expect(textOf(html)).toContain(domain.agent.claude);
    expect(textOf(html)).toContain(domain.agentResult["reported-success"]);
    expect(html).toMatch(new RegExp(`href="/runs/${id}"[^>]*data-variant="primary"`));
    expect(textOf(html)).toContain(runsJson.panel.openDetail);
  });

  it("Queued 런은 기다리는 이유를 보인다", () => {
    const { db, ids } = seedDatabase();
    const page = loadRunsBoard(db, undefined, now);
    expect(textOf(panelHtml(find(page, ids.get(offlineQueuedKey))))).toContain(
      domain.queuedReason["runner-offline"],
    );
    expect(textOf(panelHtml(find(page, ids.get("ACME-13"))))).toContain(
      domain.queuedReason.starting,
    );
  });

  it("처리되지 않은 취소 요청이 있으면 취소 중을 보인다", () => {
    const { db, ids } = seedDatabase();
    const id = ids.get("ACME-10");
    if (id === undefined) throw new Error("seed");
    expect(requestRunCancel(db, id, minutes(110)).ok).toBe(true);
    const text = textOf(panelHtml(find(loadRunsBoard(db, undefined, now), id)));
    expect(text).toContain(runsJson.panel.cancelling);
    expect(text).toContain(runsJson.panel.cancellingReason);
  });

  it("못 읽은 PR 은 이유를 보인다", () => {
    const { db, ids } = seedDatabase();
    const id = ids.get("ACME-10");
    if (id === undefined) throw new Error("seed");
    changeRunState(
      db,
      id,
      {
        to: "ended",
        agentResult: "reported-success",
        prState: "unknown",
        prReadError: "no-access",
      },
      minutes(110),
    );
    const page = loadRunsBoard(db, undefined, now, { view: "all" });
    expect(textOf(panelHtml(find(page, id)))).toContain(runsJson.panel.prUnread["no-access"]);
  });

  it("저장소를 볼 수 없어 못 읽은 PR 은 러너와 서버의 gh 계정 진단을 함께 보인다(0207)", () => {
    const { db, ids } = seedDatabase();
    const id = ids.get("ACME-10");
    if (id === undefined) throw new Error("seed");
    changeRunState(
      db,
      id,
      {
        to: "ended",
        agentResult: "reported-success",
        prState: "unknown",
        prReadError: "no-access",
      },
      minutes(110),
    );
    const runnerId = getRun(db, toRunId(id))?.runnerId;
    if (runnerId === null || runnerId === undefined) throw new Error("runner");
    recordGhAccounts(db, {
      runnerId,
      readAt: now,
      reading: {
        kind: "logged-in",
        accounts: [{ host: "github.com", login: "acme-dev", active: true, expired: false }],
      },
    });
    const serverGitHub = { ghLogins: ["my-personal"], tokenSaved: false, tokenOnly: false };
    const text = (server: typeof serverGitHub | null) =>
      textOf(
        panelHtml(
          find(loadRunsBoard(db, undefined, now, { view: "all", serverGitHub: server }), id),
        ),
      );
    const shown = text(serverGitHub);
    expect(shown).toContain(runsJson.panel.prUnread["no-access"]);
    expect(shown).toContain("는 acme-dev, 서버는 my-personal 계정으로 읽어요.");
    expect(text({ ...serverGitHub, ghLogins: ["acme-dev"] })).not.toContain("서버는");
    expect(text(null)).not.toContain("서버는");
  });

  it("제목 있는 런도 패널을 그린다", () => {
    const { db } = seedDatabase();
    const id = addTitledRun(db, "ACME-30", "결제 실패 재시도");
    const page = loadRunsBoard(db, undefined, now);
    expect(textOf(panelHtml(find(page, id)))).toContain(runsJson.panel.openDetail);
  });
});
