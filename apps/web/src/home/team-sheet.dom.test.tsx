// @vitest-environment jsdom
import { QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import { createRoot } from "react-dom/client";
import type { Root } from "react-dom/client";
import { IntlProvider } from "use-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HomeRun } from "@ganger/app/home/model";
import { runTeamViewOf, teamBoardReadOf } from "@ganger/app/team/model";
import type { TeamBoardRead } from "@ganger/app/team/model";
import { DEFAULT_TIME_ZONE } from "@ganger/app/time-zone";
import { teamStatusSummary, toRunId, toTicketKey } from "@ganger/core";
import type { RunId } from "@ganger/core";
import { FAKE_TEAM_SITUATIONS, fakeTeamSituation } from "@ganger/core/testing";
import type { FakeTeamSituation } from "@ganger/core/testing";
import homeJson from "../../messages/ko/home.json" with { type: "json" };
import team from "../../messages/ko/team.json" with { type: "json" };
import runJson from "../../messages/ko/run.json" with { type: "json" };
import { followRead } from "../change-events/subscription";
import { appMessages, defaultLocale } from "../i18n";
import { createQueryClient } from "../query/query-client";
import { BOARD_READ_INTERVAL_MS } from "../team/queries";
import type { TeamLoaders } from "../team/queries";
import { noPanelActions } from "../testing/panel-actions";
import { homeMessages } from "./messages";
import { RunSheet } from "./run-sheet";
import type { SheetTab } from "./sheet-tabs";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
Object.assign(Element.prototype, { getAnimations: () => [] });
Object.assign(globalThis, {
  ResizeObserver: class {
    observe() {}
    disconnect() {}
  },
});

const now = new Date("2026-12-01T03:00:00.000Z");
const RENDER_MS = 1;
const runId = toRunId("run-team");

const base = {
  id: runId,
  kind: "swarm" as const,
  ticketId: "ticket-ACME-301",
  ticketKey: toTicketKey("ACME-301"),
  ticketTitle: "공부 사이트 만들기",
  trackerProject: "Web",
  workspace: { id: "ws-commerce", name: "Commerce" },
  runner: { name: "runner-a", online: true },
  agent: "swarmpost",
  repo: "study-site",
  waitMs: 0,
  executionMs: 72 * 60_000,
  pullRequest: null,
  teamPullRequests: ["3", "4"].map((number) => ({
    url: `https://github.com/acme/study-site/pull/${number}`,
    displayId: `#${number}`,
    readError: null,
    pullRequest: null,
  })),
  cancelling: false,
  control: null,
};

const running: HomeRun = { ...base, state: "running" };
const ended: HomeRun = {
  ...base,
  state: "ended",
  agentResult: "reported-success",
  prState: "open",
  prReadError: null,
  summary: "succeeded",
  endedAt: now.toISOString(),
  endedAgoMs: 0,
};

let root: Root;
let host: HTMLElement;
let queryClient: ReturnType<typeof createQueryClient>;

beforeEach(() => {
  vi.useFakeTimers({ now });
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
  vi.useRealTimers();
});

function loadersOf(situation: FakeTeamSituation) {
  const fake = fakeTeamSituation(situation, now);
  const onLoadBoard = vi.fn<(id: RunId, after: number) => Promise<TeamBoardRead>>((_id, after) =>
    Promise.resolve(
      teamBoardReadOf(
        { ...fake.board, posts: fake.board.posts.filter((post) => post.seq > after) },
        new Date(),
      ),
    ),
  );
  const loaders: TeamLoaders = {
    onLoadTeam: () =>
      Promise.resolve(
        runTeamViewOf(teamStatusSummary(fake.status), fake.status.report, new Date()),
      ),
    onLoadBoard,
  };
  return { fake, loaders, onLoadBoard };
}

async function show(
  run: HomeRun,
  loaders: TeamLoaders | undefined,
  { tab = "team", open = true }: { tab?: SheetTab; open?: boolean } = {},
): Promise<void> {
  await act(async () => {
    root.render(
      <QueryClientProvider client={queryClient}>
        <IntlProvider
          locale={defaultLocale}
          messages={{ ...appMessages, ...homeMessages }}
          timeZone={DEFAULT_TIME_ZONE}
          now={now}
        >
          <RunSheet
            {...noPanelActions}
            target={{ run, tagged: false, mode: "summary" }}
            open={open}
            onOpenChange={() => {}}
            finalFocus={() => null}
            tab={tab}
            onTabChange={() => {}}
            onSent={() => {}}
            onControl={() => Promise.resolve(true)}
            teamLoaders={loaders}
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

const sheet = (): HTMLElement => {
  const found = document.querySelector<HTMLElement>('[role="dialog"]');
  if (found === null) throw new Error("no sheet");
  return found;
};
const text = () => sheet().textContent;
const tabNames = () => [...sheet().querySelectorAll('[role="tab"]')].map((tab) => tab.textContent);
const idleNotice = team.idleFor.replace("{minutes, number}", "18");
const deathNotice = "web이 죽었어요 · exit code 1 · 02:54";

describe("스웜 팀 런 시트(MIN-263)", () => {
  it.each(FAKE_TEAM_SITUATIONS)(
    "%s: 탭은 팀 / 게시판 / PR이고 팀 탭에 지나온 일이 없으며 상황에 맞는 안내만 보인다",
    async (situation) => {
      const { loaders } = loadersOf(situation);
      await show(situation === "finished" ? ended : running, loaders);
      expect(tabNames()).toEqual([
        homeJson.sheet.tabs.team,
        homeJson.sheet.tabs.board,
        homeJson.sheet.tabs.pr,
      ]);
      expect(sheet().querySelector("[data-run-timeline]")).toBeNull();
      expect(text()).not.toContain(homeJson.sheet.timeline.title);
      expect(text().includes(idleNotice)).toBe(situation === "idle");
      expect(text().includes(deathNotice)).toBe(situation === "dead");
      expect(sheet().querySelector("[data-team-report]") !== null).toBe(situation === "finished");
      const stop = sheet().querySelectorAll("[data-sheet-footer] [data-cancel-run]");
      expect(stop).toHaveLength(situation === "finished" ? 0 : 1);
    },
  );

  it.each([
    ["working", homeJson.sheet.team.working, "1시간 12분 일하고 있어요"],
    ["idle", homeJson.sheet.team.idle, "모두 18분째 쉬고 있어요"],
    ["dead", homeJson.sheet.team.working, "1시간 12분 일하고 있어요"],
    ["finished", homeJson.sheet.team.finished, "1시간 12분 걸렸어요"],
  ] as const)("%s: 시트 머리는 런이 아니라 팀 상태를 보인다", async (situation, name, since) => {
    await show(situation === "finished" ? ended : running, loadersOf(situation).loaders);
    const head = sheet().querySelector("[data-sheet-status]")?.textContent ?? "";
    expect(head).toContain(name);
    expect(head).toContain(since);
    expect(text().includes(homeJson.sheet.since.running.replace("{elapsed} ", ""))).toBe(
      situation === "working" || situation === "dead",
    );
  });

  it("확인이 필요한 채 끝난 팀은 걸린 시간 옆에 확인 필요를 보인다", async () => {
    await show({ ...ended, summary: "needs-check" }, loadersOf("finished").loaders);
    expect(sheet().querySelector("[data-sheet-status]")?.textContent).toBe(
      homeJson.sheet.team.finished +
        homeJson.sheet.team.tookNeedsCheck.replace("{elapsed}", "1시간 12분"),
    );
  });

  it("실패한 팀의 시트 머리는 실패다", async () => {
    await show({ ...ended, summary: "failed" }, loadersOf("finished").loaders);
    expect(sheet().querySelector("[data-sheet-status]")?.textContent).toBe(
      homeJson.sheet.team.failed,
    );
  });

  it.each(FAKE_TEAM_SITUATIONS)(
    "%s: 에이전트 행마다 이니셜 아바타와 상태 점이 있고 lead 에만 배지가 있다",
    async (situation) => {
      const { fake, loaders } = loadersOf(situation);
      await show(situation === "finished" ? ended : running, loaders);
      const avatars = [...sheet().querySelectorAll<HTMLElement>("[data-avatar]")];
      expect(
        avatars.map((avatar) => [
          avatar.dataset["avatar"],
          avatar.textContent,
          avatar.querySelector<HTMLElement>("[data-avatar-state]")?.dataset["avatarState"],
        ]),
      ).toEqual(
        fake.status.agents.map(({ name, state }) => [name, name.slice(0, 2).toUpperCase(), state]),
      );
      const badges = [...sheet().querySelectorAll("[data-agent-badge]")];
      expect(badges.map((badge) => badge.textContent)).toEqual([team.lead]);
    },
  );

  it("런 멈추기는 아래 줄의 마지막 단추다. 연결이 끊긴 런도 같다", async () => {
    const disconnected: HomeRun = { ...base, state: "disconnected", unreachableMs: 60_000 };
    for (const run of [running, disconnected]) {
      await show(run, loadersOf("working").loaders);
      const controls = [...sheet().querySelectorAll("[data-sheet-footer] :is(a, button)")];
      expect(controls.at(-1)?.closest("[data-cancel-run]")).not.toBeNull();
    }
  });

  it("supervisor 의 죽음 글은 죽음 표시와 이유 한 줄, 나감 글은 나감 표시다", async () => {
    await show(running, loadersOf("dead").loaders, { tab: "board" });
    const dead = sheet().querySelector('[data-board-event="dead"]');
    expect(dead?.textContent).toContain(team.board.supervisor.dead.replace("{name}", "web"));
    expect(dead?.textContent).toContain("exit code 1");
    expect(dead?.querySelector("svg")?.classList.contains("lucide-x")).toBe(true);
    expect(sheet().querySelectorAll('[data-board-event="joined"]').length).toBeGreaterThan(0);

    queryClient.clear();
    await show(ended, loadersOf("finished").loaders, { tab: "board" });
    const left = sheet().querySelector('[data-board-event="left"]');
    expect(left?.textContent).toContain(team.board.supervisor.done.replace("{name}", "web"));
    expect(left?.textContent).toContain("site built from the notes");
  });

  it("머리 줄에 PR 칩을 모두 두고 에이전트 수를 지금과 동시 한도로 보인다", async () => {
    await show(running, loadersOf("working").loaders);
    for (const pr of base.teamPullRequests) {
      expect(sheet().querySelector(`a[href="${pr.url}"]`)?.textContent).toBe(`PR ${pr.displayId}`);
    }
    expect(text()).toContain(team.agentsNow.replace("{count, number}", "4"));
    expect(text()).toContain(team.agentsLimit.replace("{max, number}", "4"));
  });

  it("에이전트 행에 상태·도구·역할이 보이고, 누르면 도구 목록과 들어간 방이 펼쳐진다", async () => {
    await show(running, loadersOf("working").loaders);
    const row = sheet().querySelector<HTMLElement>('[data-agent="reader"]');
    const button = row?.querySelector("button");
    expect(row?.textContent).toContain(team.state.working);
    expect(row?.textContent).toContain("WebFetch");
    expect(row?.textContent).toContain("Who: reader.");
    expect(button?.getAttribute("aria-expanded")).toBe("false");
    expect(row?.textContent).not.toContain("#general");
    await act(async () => {
      button?.click();
      await Promise.resolve();
    });
    expect(button?.getAttribute("aria-expanded")).toBe("true");
    for (const shown of [team.tools, "board", "web", team.rooms, "#general", "lead, reader"]) {
      expect(row?.textContent).toContain(shown);
    }
    expect(row?.textContent).not.toContain("#review");
  });

  it("끝난 팀은 요약, 항목별 결과, 벗어난 점, PR을 보인다", async () => {
    const { fake, loaders } = loadersOf("finished");
    await show(ended, loaders);
    const report = sheet().querySelector("[data-team-report]");
    expect(report?.textContent).toContain(fake.status.report?.summary);
    const states = [...(report?.querySelectorAll("[data-check]") ?? [])].map((item) =>
      item.getAttribute("data-check"),
    );
    expect(states).toEqual(["ok", "ok", "partial", "broken"]);
    for (const status of [team.report.status.partial, team.report.status.not_done]) {
      expect(report?.textContent).toContain(status);
    }
    for (const line of fake.status.report?.deviations ?? []) {
      expect(report?.textContent).toContain(line);
    }
    expect(report?.querySelectorAll("a")).toHaveLength(2);
  });

  it("게시판은 글을 시간 순서로 두고 supervisor 글을 따로 구분하며 입력란이 없다", async () => {
    const { fake, loaders } = loadersOf("dead");
    await show(running, loaders, { tab: "board" });
    const posts = [...sheet().querySelectorAll<HTMLElement>("[data-post]")];
    expect(posts.map((post) => Number(post.dataset["post"]))).toEqual(
      fake.board.posts.map(({ seq }) => seq),
    );
    expect(sheet().querySelectorAll("[data-board-event]")).toHaveLength(4);
    const reply = posts[5]?.textContent ?? "";
    for (const part of ["lead", "#general", "→ reader", "reader의 글에 답글: Lessons 1-20"]) {
      expect(reply).toContain(part);
    }
    expect(sheet().querySelector("textarea, input")).toBeNull();
    expect(text()).toContain(runJson.stop.trigger);
  });

  it("대시보드가 아닌 곳처럼 팀 로더가 없으면 보통 런 시트 그대로다", async () => {
    await show(running, undefined, { tab: "run" });
    expect(sheet().querySelector("[data-run-timeline]")).not.toBeNull();
    expect(text()).not.toContain(team.agentsHint);
  });
});

describe("게시판 읽기(MIN-263)", () => {
  it("열려 있을 때만 4초마다 마지막 번호 다음을 읽고, 닫으면 멈춘다", async () => {
    const { fake, loaders, onLoadBoard } = loadersOf("working");
    const last = fake.board.posts.length;
    const afters = () => onLoadBoard.mock.calls.map(([, after]) => after);
    await show(running, loaders, { open: false });
    await pass(BOARD_READ_INTERVAL_MS * 2);
    expect(afters()).toEqual([]);
    await show(running, loaders);
    expect(afters()).toEqual([0]);
    await pass(BOARD_READ_INTERVAL_MS - 1);
    expect(afters()).toEqual([0]);
    await pass(1);
    expect(afters()).toEqual([0, last]);
    await pass(BOARD_READ_INTERVAL_MS);
    expect(afters()).toEqual([0, last, last]);
    await show(running, loaders, { open: false });
    await pass(BOARD_READ_INTERVAL_MS * 3);
    expect(afters()).toHaveLength(3);
  });

  it("러너에 닿지 않으면 읽은 글을 그대로 두고 마지막으로 읽은 시각을 알리며, 다시 닿으면 안내를 지운다", async () => {
    const { fake, loaders, onLoadBoard } = loadersOf("working");
    const notice = team.board.unreadSince.replace("{time}", "03:00");
    await show(running, loaders, { tab: "board" });
    onLoadBoard.mockResolvedValueOnce({ kind: "unreadable" });
    await pass(BOARD_READ_INTERVAL_MS + RENDER_MS);
    expect(text()).toContain(notice);
    expect(sheet().querySelectorAll("[data-post]")).toHaveLength(fake.board.posts.length);
    await pass(BOARD_READ_INTERVAL_MS + RENDER_MS);
    expect(text()).not.toContain(notice);
    expect(sheet().querySelectorAll("[data-post]")).toHaveLength(fake.board.posts.length);
  });

  it("게시판을 읽지 못해도 Ganger 서버가 실패한 것으로 알리지 않는다", async () => {
    const { loaders, onLoadBoard } = loadersOf("working");
    const channel = { readSucceeded: vi.fn<() => void>(), readFailed: vi.fn<() => void>() };
    const stop = queryClient.getQueryCache().subscribe((event) => followRead(channel, event));
    onLoadBoard.mockResolvedValue({ kind: "unreadable" });
    await show(running, loaders, { tab: "board" });
    await pass(BOARD_READ_INTERVAL_MS + RENDER_MS);
    stop();
    expect(text()).toContain(team.board.unread);
    expect(channel.readFailed).not.toHaveBeenCalled();
  });

  it("한 번도 읽지 못했으면 시각 없이 알리고, 다시 읽는 동안에도 안내를 지우지 않는다", async () => {
    const { loaders, onLoadBoard } = loadersOf("working");
    onLoadBoard.mockResolvedValue({ kind: "unreadable" });
    await show(running, loaders, { tab: "board" });
    expect(text()).toContain(team.board.unread);
    expect(text()).not.toContain(team.board.reading);
    onLoadBoard.mockReturnValue(new Promise(() => {}));
    await pass(BOARD_READ_INTERVAL_MS + RENDER_MS);
    expect(text()).toContain(team.board.unread);
    expect(text()).not.toContain(team.board.reading);
  });

  it("끝난 팀은 끝난 뒤 한 번 읽고 더 읽지 않는다", async () => {
    const { loaders, onLoadBoard } = loadersOf("finished");
    await show(running, loaders);
    await show(ended, loaders);
    await pass(BOARD_READ_INTERVAL_MS * 4);
    expect(onLoadBoard).toHaveBeenCalledTimes(2);
  });
});
