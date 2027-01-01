// @vitest-environment jsdom
import { QueryClientProvider } from "@tanstack/react-query";
import type { RunDetail } from "@ganger/app/run-detail/model";
import { runTeamViewOf, teamBoardReadOf } from "@ganger/app/team/model";
import { DEFAULT_TIME_ZONE } from "@ganger/app/time-zone";
import { DEFAULT_SWARM_LIMITS, teamStatusSummary, toRunnerId, toTeamName } from "@ganger/core";
import type { TeamPost } from "@ganger/core";
import { FAKE_TEAM_SITUATIONS, fakeTeamSituation } from "@ganger/core/testing";
import type { FakeTeamSituation } from "@ganger/core/testing";
import { act } from "react";
import { createRoot } from "react-dom/client";
import type { Root } from "react-dom/client";
import { IntlProvider } from "use-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import runJson from "../../messages/ko/run.json" with { type: "json" };
import teamJson from "../../messages/ko/team.json" with { type: "json" };
import { appMessages, defaultLocale } from "../i18n";
import { createQueryClient } from "../query/query-client";
import { BOARD_READ_INTERVAL_MS } from "../team/queries";
import type { TeamLoaders } from "../team/queries";
import { runMessages } from "./messages";
import { RunDetailScreen } from "./run-detail-screen";
import { setTeamPaneOpen } from "./team-pane-memory";

Object.assign(globalThis, {
  IS_REACT_ACT_ENVIRONMENT: true,
  ResizeObserver: class {
    observe() {}
    disconnect() {}
  },
});
Object.assign(Element.prototype, { getAnimations: () => [], scrollTo: () => {} });

const now = new Date("2026-12-01T03:00:00.000Z");
const labels = runJson.team;
const resolved = () => Promise.resolve();

let root: Root;
let host: HTMLElement;
let queryClient: ReturnType<typeof createQueryClient>;
let reducedMotion: boolean;
let animated: Element[];
let posts: TeamPost[];

beforeEach(() => {
  vi.useFakeTimers({ now });
  reducedMotion = false;
  animated = [];
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query.includes("reduced-motion") && reducedMotion,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  Object.assign(Element.prototype, {
    animate(this: Element) {
      animated.push(this);
      return { cancel: () => {}, finished: new Promise(() => {}) };
    },
  });
  setTeamPaneOpen(true);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  queryClient = createQueryClient();
});

afterEach(async () => {
  await act(async () => {
    root.unmount();
    await Promise.resolve();
  });
  queryClient.clear();
  document.body.replaceChildren();
  Reflect.deleteProperty(Element.prototype, "animate");
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function agentRun(): RunDetail {
  const startedAt = new Date(now.getTime() - 72 * 60_000).toISOString();
  return {
    id: "run-study",
    now: now.toISOString(),
    ticketId: "ticket-ACME-301",
    ticketKey: "ACME-301",
    ticketTitle: "공부 사이트 만들기",
    trackerProject: "Web",
    workspace: { id: "ws-commerce", name: "Commerce" },
    branch: "acme/study",
    worktree: null,
    runner: { id: toRunnerId("runner-a"), name: "runner-a", online: true },
    agent: "claude",
    model: null,
    assignedAt: startedAt,
    startedAt,
    endedAt: null,
    waitMs: 0,
    executionMs: 72 * 60_000,
    status: { state: "running" },
    pullRequest: null,
    report: null,
    brief: null,
    startError: null,
    cancelPending: false,
    control: null,
    agentMessage: { accepting: false, latest: null },
    timeline: [],
    exchangeCount: 0,
    log: { kind: "none" },
    otherRuns: [],
    continuedFrom: null,
    continuedBy: null,
    prHandedOver: false,
    continuePlace: null,
    continueOffer: null,
    lastAnswer: null,
    chain: { runs: [], executionMs: 0, exchangeCount: 0, pullRequest: null },
  };
}

function swarmRun(situation: FakeTeamSituation = "working"): RunDetail {
  const run = agentRun();
  return {
    ...run,
    kind: "swarm",
    branch: "swarm/study-team",
    team: {
      name: toTeamName("study-team"),
      repo: "acme/study-site",
      baseBranch: "main",
      limits: DEFAULT_SWARM_LIMITS,
      pullRequests: [{ url: "https://github.com/acme/study-site/pull/3", displayId: "#3" }],
    },
    ...(situation === "finished"
      ? {
          endedAt: now.toISOString(),
          status: {
            state: "ended" as const,
            agentResult: "reported-success" as const,
            prState: "open" as const,
            summary: "succeeded" as const,
            prReadError: null,
            keptWorktree: null,
            laterPrState: null,
          },
        }
      : {}),
  };
}

function loadersOf(situation: FakeTeamSituation): TeamLoaders {
  const fake = fakeTeamSituation(situation, now);
  posts = [...fake.board.posts];
  return {
    onLoadTeam: () =>
      Promise.resolve(
        runTeamViewOf(teamStatusSummary(fake.status), fake.status.report, new Date()),
      ),
    onLoadBoard: (_id, after) =>
      Promise.resolve(
        teamBoardReadOf(
          { ...fake.board, posts: posts.filter(({ seq }) => seq > after) },
          new Date(),
        ),
      ),
  };
}

async function show(
  run: RunDetail,
  loaders: TeamLoaders,
  openAgent: string | null = null,
): Promise<void> {
  await act(async () => {
    root.render(
      <QueryClientProvider client={queryClient}>
        <IntlProvider
          locale={defaultLocale}
          messages={{ ...appMessages, ...runMessages }}
          timeZone={DEFAULT_TIME_ZONE}
          now={now}
        >
          <RunDetailScreen
            page={{ kind: "found", run }}
            runsHref="/runs"
            runHref={(id) => `/runs/${id}`}
            runnerHref={(id) => `/runs?runner=${id}`}
            teamLoaders={loaders}
            openAgent={openAgent}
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
          />
        </IntlProvider>
      </QueryClientProvider>,
    );
    await vi.advanceTimersByTimeAsync(0);
  });
  await pass(0);
}

async function pass(ms: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

async function press(target: Element | null | undefined): Promise<void> {
  if (!(target instanceof HTMLElement)) throw new Error("nothing to press");
  await act(async () => {
    target.focus();
    target.click();
    await vi.advanceTimersByTimeAsync(0);
  });
}

const all = (selector: string) => [...host.querySelectorAll<HTMLElement>(selector)];
const tabs = () => all('[role="tab"]');
const tabNamed = (name: string) => tabs().find((tab) => tab.textContent.startsWith(name));
const row = (name: string) => host.querySelector(`[data-side-row="${name}"]`);
const shownPosts = () => all("[data-post]").map((post) => Number(post.dataset["post"]));
const pane = () => host.querySelector<HTMLElement>("#rd-pane");
const toggle = () => host.querySelector<HTMLElement>('[aria-controls="rd-pane"]');
const measure = () =>
  host.querySelector<HTMLElement>("[data-board-measure]")?.dataset["boardMeasure"];
const stops = () =>
  all("button").filter((button) => button.textContent.includes(runJson.stop.trigger));

describe("스웜 팀 런 상세(MIN-264)", () => {
  it("게시판·지도 탭과 팀 칸을 두고, 에이전트 런에는 두지 않는다", async () => {
    await show(swarmRun(), loadersOf("working"));
    expect(tabs().map((tab) => tab.textContent)).toEqual([
      `${labels.tabs.board}${posts.length}`,
      labels.tabs.map,
    ]);
    expect(pane()?.textContent).toContain("acme/study-site");
    expect(pane()?.textContent).toContain("main ← swarm/study-team");
    expect(pane()?.textContent).toContain(labels.moments.title);
    expect(host.querySelector("h1")?.parentElement?.textContent).toContain(`글 ${posts.length}개`);
    expect(
      host.querySelector('a[href="https://github.com/acme/study-site/pull/3"]'),
    ).not.toBeNull();

    await show(agentRun(), loadersOf("working"));
    expect(pane()).toBeNull();
    expect(tabNamed(labels.tabs.map)).toBeUndefined();
  });

  it("방을 누르면 그 방의 글만, 모든 방을 누르면 전부 보인다", async () => {
    await show(swarmRun(), loadersOf("working"));
    const everything = posts.map(({ seq }) => seq);
    expect(shownPosts()).toEqual(everything);
    await press(row("#review"));
    expect(shownPosts()).toEqual(
      posts.filter(({ room }) => room === "#review").map(({ seq }) => seq),
    );
    expect(row("#review")?.getAttribute("aria-pressed")).toBe("true");
    await press(row("all-rooms"));
    expect(shownPosts()).toEqual(everything);
  });

  it("에이전트를 누르면 그 에이전트가 쓰거나 받은 글만 남고 팀 칸이 그 에이전트 정보가 된다", async () => {
    await show(swarmRun(), loadersOf("working"));
    await press(row("web"));
    const expected = posts
      .filter(({ author, to }) => author === "web" || to.includes("web"))
      .map(({ seq }) => seq);
    expect(expected.length).toBeGreaterThan(0);
    expect(shownPosts()).toEqual(expected);
    expect(pane()?.querySelector('[data-agent-info="web"]')).not.toBeNull();
    const back = [...(pane()?.querySelectorAll("button") ?? [])].find(
      (button) => button.textContent === labels.agent.back,
    );
    await press(back);
    expect(pane()?.querySelector("[data-agent-info]")).toBeNull();
    expect(document.activeElement).toBe(row("web"));
  });

  it("쓴 이나 팀 칸의 방을 눌러 그 버튼이 사라져도 포커스는 고른 줄에 남는다", async () => {
    await show(swarmRun(), loadersOf("working"));
    const author = all("[data-post] button").find((button) => button.textContent === "reader");
    await press(author);
    expect(document.activeElement).toBe(row("reader"));
    await press(pane()?.querySelector('[data-side-row="#general"]'));
    expect(pane()?.querySelector("[data-agent-info]")).toBeNull();
    expect(document.activeElement).toBe(row("#general"));
  });

  it("이미 고른 모든 방을 다시 눌러도 나중에 온 새 글이 포커스를 옮기지 않는다", async () => {
    await show(swarmRun(), loadersOf("working"));
    await press(row("all-rooms"));
    toggle()?.focus();
    const last = posts.at(-1);
    if (last === undefined) throw new Error("no posts");
    posts.push({ ...last, seq: last.seq + 1 });
    await pass(BOARD_READ_INTERVAL_MS + 1);
    expect(shownPosts().at(-1)).toBe(last.seq + 1);
    expect(document.activeElement).toBe(toggle());
  });

  it("글이 80개를 넘어도 새 글이 오면 읽던 글을 지우지 않는다", async () => {
    const loaders = loadersOf("working");
    const last = posts.at(-1);
    if (last === undefined) throw new Error("no posts");
    const add = (count: number) => {
      const from = posts.length;
      for (let index = 1; index <= count; index += 1)
        posts.push({ ...last, seq: from + index, body: `Page ${index}` });
    };
    add(90 - posts.length);
    await show(swarmRun(), loaders);
    expect(shownPosts()).toHaveLength(80);
    const first = shownPosts()[0];
    add(3);
    await pass(BOARD_READ_INTERVAL_MS + 1);
    expect(shownPosts()).toHaveLength(83);
    expect(shownPosts()[0]).toBe(first);
    await press(all("button").find((button) => button.textContent.includes("10")));
    expect(shownPosts()).toHaveLength(93);
  });

  it("팀 접기는 칸을 닫고 게시판을 넓히며, 새 글이 와도 접힌 채로 있다", async () => {
    await show(swarmRun(), loadersOf("working"));
    expect(toggle()?.getAttribute("aria-expanded")).toBe("true");
    expect(measure()).toBe("normal");
    await press(toggle());
    expect(toggle()?.getAttribute("aria-expanded")).toBe("false");
    expect(toggle()?.textContent).toBe(labels.pane.open);
    expect(pane()?.dataset["paneOpen"]).toBe("false");
    expect(measure()).toBe("wide");

    const moved = animated.length;
    const last = posts.at(-1);
    if (last === undefined) throw new Error("no posts");
    posts.push({ ...last, seq: last.seq + 1, body: "One more page is up." });
    await pass(BOARD_READ_INTERVAL_MS + 1);
    expect(shownPosts().at(-1)).toBe(last.seq + 1);
    expect(pane()?.dataset["paneOpen"]).toBe("false");
    expect(document.activeElement).toBe(toggle());
    expect(animated).toHaveLength(moved);

    await press(toggle());
    expect(toggle()?.getAttribute("aria-expanded")).toBe("true");
    expect(pane()?.dataset["paneOpen"]).toBe("true");
    expect(measure()).toBe("normal");
  });

  it("접힌 채 지도에서 에이전트를 누르면 칸이 열린다", async () => {
    await show(swarmRun(), loadersOf("working"));
    await press(toggle());
    await press(tabNamed(labels.tabs.map));
    await press(host.querySelector('[data-map-agent="reader"]'));
    expect(pane()?.dataset["paneOpen"]).toBe("true");
    expect(pane()?.querySelector('[data-agent-info="reader"]')).not.toBeNull();
    expect(row("reader")?.getAttribute("aria-pressed")).toBe("true");
  });

  it("에이전트를 골라 들어오면 접혀 있던 칸도 연다", async () => {
    setTeamPaneOpen(false);
    await show(swarmRun(), loadersOf("working"), "reader");
    expect(pane()?.dataset["paneOpen"]).toBe("true");
    expect(pane()?.querySelector('[data-agent-info="reader"]')).not.toBeNull();
  });

  it("칸은 들어오고 나갈 때 움직이고, 움직임 줄이기에서는 움직이지 않는다", async () => {
    await show(swarmRun(), loadersOf("working"));
    await press(toggle());
    expect(document.querySelectorAll("[data-leaving-pane]")).toHaveLength(1);
    await press(toggle());
    expect(document.querySelectorAll("[data-leaving-pane]")).toHaveLength(0);
    expect(animated.at(-1)).toBe(pane());

    reducedMotion = true;
    const before = animated.length;
    await press(toggle());
    await press(toggle());
    expect(document.querySelectorAll("[data-leaving-pane]")).toHaveLength(0);
    expect(animated).toHaveLength(before);
  });

  it("죽은 에이전트는 칸에서 알리고, 끝난 팀은 런 멈추기 없이 결과 보고를 보인다", async () => {
    await show(swarmRun("dead"), loadersOf("dead"));
    expect(pane()?.textContent).toContain("web이 죽었어요");
    expect(stops().length).toBeGreaterThan(0);

    queryClient.clear();
    await show({ ...swarmRun("finished"), id: "run-finished" }, loadersOf("finished"));
    expect(stops()).toHaveLength(0);
    expect(pane()?.textContent).toContain(teamJson.report.title);
    const chip = pane()?.querySelector('[data-team-report] a[href$="/pull/3"]');
    expect(chip?.textContent).toBe("PR #3 · acme/study-site");
    expect(chip?.getAttribute("aria-label")).toContain("acme/study-site");
  });

  it.each(FAKE_TEAM_SITUATIONS)(
    "%s: 에이전트 목록과 글에 아바타와 상태 점이 있고 lead 에 배지가 있다",
    async (situation) => {
      await show(swarmRun(situation), loadersOf(situation));
      for (const { name, state } of fakeTeamSituation(situation, now).status.agents) {
        const avatar = row(name)?.querySelector<HTMLElement>(`[data-avatar="${name}"]`);
        expect(avatar?.textContent).toBe(name.slice(0, 2).toUpperCase());
        expect(
          avatar?.querySelector<HTMLElement>("[data-avatar-state]")?.dataset["avatarState"],
        ).toBe(state);
      }
      expect(row("lead")?.querySelector("[data-agent-badge]")?.textContent).toBe(teamJson.lead);
      expect(row("web")?.querySelector("[data-agent-badge]")).toBeNull();
      const written = all("[data-post]:not([data-board-event])");
      expect(written.length).toBeGreaterThan(0);
      for (const post of written) {
        expect(post.querySelector("[data-avatar] [data-avatar-state]")).not.toBeNull();
      }
    },
  );

  it("게시판의 죽음 글은 죽음 표시와 이유 한 줄이다", async () => {
    await show(swarmRun("dead"), loadersOf("dead"));
    const dead = host.querySelector('[data-board-event="dead"]');
    expect(dead?.textContent).toContain(teamJson.board.supervisor.dead.replace("{name}", "web"));
    expect(dead?.textContent).toContain("exit code 1");
  });
});
