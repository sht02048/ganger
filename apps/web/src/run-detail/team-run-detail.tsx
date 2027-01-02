import * as stylex from "@stylexjs/stylex";
import {
  BoardScroller,
  Button,
  SideGroup,
  SidePaneIcon,
  SideRow,
  StackedOnly,
  Tab,
  TabPanel,
  TeamDetailFrame,
  TeamDetailMain,
  TeamMap,
  Text,
} from "@ganger/ui";
import type { StackedView } from "@ganger/ui";
import { isTeamLead, postsIn, roomLabel, teamDeathsOf, teamLinksOf } from "@ganger/app/team/model";
import type { BoardFilter, RunTeamView, TeamBoardView } from "@ganger/app/team/model";
import type { RunDetail, RunDetailTeam } from "@ganger/app/run-detail/model";
import { toRunId } from "@ganger/core";
import type { TeamRoom } from "@ganger/core";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useTranslations } from "use-intl";
import { useRunTeam, useTeamBoard } from "../team/queries";
import type { RunTeamQuery, TeamBoardQuery, TeamLoaders } from "../team/queries";
import { AgentLastActivity, AgentNow, agentRowState, agentStatesOf } from "../team/team-agents";
import { BoardUnreadNotice, PostList } from "../team/team-board";
import type { AgentStates } from "../team/team-board";
import { setTeamPaneOpen, useTeamPaneOpen } from "./team-pane-memory";
import { AgentInfo, TeamInfo } from "./team-run-info";

const PANE_ID = "rd-pane";
const SHOWN_POSTS = 80;
const RECENT_MS = 30 * 60_000;
const ALL: BoardFilter = { kind: "all" };

type TeamTab = "board" | "map";

export interface TeamRun {
  query: RunTeamQuery;
  board: TeamBoardQuery;
}

export function useTeamRun(run: RunDetail, loaders: TeamLoaders): TeamRun {
  const watched = { runId: toRunId(run.id), ended: run.status.state === "ended", open: true };
  return {
    query: useRunTeam(watched, loaders.onLoadTeam),
    board: useTeamBoard(watched, loaders.onLoadBoard),
  };
}

export function TeamRunBody({
  run,
  detail,
  teamRun: { query, board: boardQuery },
  openAgent,
  state,
  stop,
}: {
  run: RunDetail;
  detail: RunDetailTeam;
  teamRun: TeamRun;
  openAgent: string | null;
  state: ReactNode;
  stop: ((size: "compact" | "block") => ReactNode) | null;
}) {
  const t = useTranslations("run.team");
  const [tab, setTab] = useState<TeamTab>("board");
  const [filter, setFilter] = useState<BoardFilter>(
    openAgent === null ? ALL : { kind: "agent", agent: openAgent },
  );
  const [stackedView, setStackedView] = useState<StackedView>("main");
  const paneOpen = useTeamPaneOpen();
  const frame = useRef<HTMLDivElement>(null);
  const [chosenRow, setChosenRow] = useState<{ row: string } | null>(null);
  useLayoutEffect(() => {
    if (chosenRow !== null) keepFocus(frame.current, chosenRow.row);
  }, [chosenRow]);
  useEffect(() => {
    if (openAgent === null) return;
    setFilter({ kind: "agent", agent: openAgent });
    setTeamPaneOpen(true);
  }, [openAgent]);

  const team = query.team ?? null;
  const board = boardQuery.board ?? null;
  const chosen = filter.kind === "agent" ? filter.agent : null;
  const agent = team?.agents.find(({ name }) => name === chosen) ?? null;
  const showPosts = (next: BoardFilter) => {
    setChosenRow({ row: rowOf(next) });
    setFilter(next);
    setTab("board");
    setStackedView("main");
  };
  const showAgent = (name: string) => {
    setChosenRow({ row: name });
    setFilter({ kind: "agent", agent: name });
    setTeamPaneOpen(true);
    setStackedView("info");
  };
  const backToTeam = () => {
    if (chosen !== null) setChosenRow({ row: chosen });
    setFilter(ALL);
  };

  return (
    <div ref={frame} {...stylex.props(styles.frame)}>
      <TeamDetailFrame<TeamTab>
        tab={tab}
        onTabChange={setTab}
        tabsLabel={t("tabs.label")}
        tabs={
          <>
            <Tab value="board" {...(board === null ? {} : { count: board.posts.length })}>
              {t("tabs.board")}
            </Tab>
            <Tab value="map">{t("tabs.map")}</Tab>
          </>
        }
        paneToggle={
          <Button
            variant="ghost"
            compact
            aria-expanded={paneOpen}
            aria-controls={PANE_ID}
            onClick={() => setTeamPaneOpen(!paneOpen)}
          >
            <SidePaneIcon />
            {t(paneOpen ? "pane.close" : "pane.open")}
          </Button>
        }
        stop={stop?.("compact") ?? null}
        stackedStop={stop?.("block") ?? null}
        sideLabel={t("side.label")}
        side={
          <Side
            team={team}
            board={board}
            filter={filter}
            onRoom={(room) => showPosts(room === null ? ALL : { kind: "room", room })}
            onAgent={(name) => {
              showPosts({ kind: "agent", agent: name });
              setTeamPaneOpen(true);
            }}
          />
        }
        paneId={PANE_ID}
        paneLabel={t("pane.label")}
        paneOpen={paneOpen}
        pane={
          agent === null ? (
            <TeamInfo
              run={run}
              detail={detail}
              query={query}
              posts={board?.posts ?? []}
              state={state}
            />
          ) : (
            <AgentInfo
              agent={agent}
              board={board}
              state={state}
              onRoom={(room) => showPosts({ kind: "room", room })}
              onBack={backToTeam}
            />
          )
        }
        stackedView={stackedView}
        onStackedViewChange={setStackedView}
        stackedLabels={{
          label: t("stacked.label"),
          main: t("stacked.main"),
          info: t("stacked.info"),
        }}
      >
        <TabPanel value="board" fill keepMounted>
          <Board
            query={boardQuery}
            states={agentStatesOf(team)}
            filter={filter}
            ended={run.status.state === "ended"}
            wide={!paneOpen}
            onAuthor={showAgent}
            onAll={() => showPosts(ALL)}
          />
        </TabPanel>
        <TabPanel value="map" fill>
          <TeamDetailMain title={t("tabs.map")} meta={t("map.meta")}>
            <MapView team={team} board={board} selected={chosen} onAgent={showAgent} />
          </TeamDetailMain>
        </TabPanel>
      </TeamDetailFrame>
    </div>
  );
}

const ALL_ROW = "all-rooms";

function rowOf(filter: BoardFilter): string {
  switch (filter.kind) {
    case "all":
      return ALL_ROW;
    case "room":
      return filter.room;
    case "agent":
      return filter.agent;
  }
}

function keepFocus(frame: HTMLElement | null, name: string): void {
  const focused = document.activeElement;
  if (focused instanceof HTMLElement && focused !== document.body && isShown(focused)) return;
  const rows = frame?.querySelectorAll<HTMLElement>("[data-team-side] [data-side-row]") ?? [];
  const row = [...rows].find((candidate) => candidate.dataset["sideRow"] === name);
  const target =
    row !== undefined && isShown(row)
      ? row
      : frame?.querySelector<HTMLElement>("[data-board-scroller]");
  target?.focus({ preventScroll: true });
}

function isShown(element: HTMLElement): boolean {
  return typeof element.checkVisibility !== "function" || element.checkVisibility();
}

function Side({
  team,
  board,
  filter,
  onRoom,
  onAgent,
}: {
  team: RunTeamView | null;
  board: TeamBoardView | null;
  filter: BoardFilter;
  onRoom: (room: string | null) => void;
  onAgent: (agent: string) => void;
}) {
  const t = useTranslations("run.team.side");
  const states = useTranslations("team.state");
  const teamText = useTranslations("team");
  const deaths = new Map(teamDeathsOf(board?.posts ?? []).map((one) => [one.agent, one.reason]));
  const rooms = board?.rooms ?? [];
  const since = board === null ? 0 : Date.parse(board.readAt) - RECENT_MS;
  const counts = new Map(
    rooms.map(({ name }) => {
      const posts = board === null ? [] : postsIn(board, { kind: "room", room: name });
      const recent = posts.filter(({ createdAt }) => Date.parse(createdAt) >= since).length;
      return [name, { posts: posts.length, recent }];
    }),
  );
  const busiest = Math.max(1, ...[...counts.values()].map(({ recent }) => recent));
  const isSelected = (room: string) => filter.kind === "room" && filter.room === room;
  const row = ({ name }: TeamRoom) => {
    const { posts, recent } = counts.get(name) ?? { posts: 0, recent: 0 };
    return (
      <SideRow
        key={name}
        rowKey={name}
        name={roomLabel(name)}
        selected={isSelected(name)}
        trailing={posts}
        activity={{ share: recent / busiest, label: t("recent", { count: recent }) }}
        onClick={() => onRoom(name)}
      />
    );
  };
  const groups = rooms.filter(({ kind }) => kind === "group");
  const dms = rooms.filter(({ kind }) => kind === "dm");
  return (
    <>
      {team === null ? null : (
        <SideGroup title={t("agents")} count={`${team.runningAgents}/${team.agents.length}`}>
          {team.agents.map((agent) => {
            const state = agentRowState(agent.state);
            return (
              <SideRow
                key={agent.name}
                name={agent.name}
                badge={isTeamLead(agent.name) ? teamText("lead") : undefined}
                state={{ value: state, label: states(state) }}
                selected={filter.kind === "agent" && filter.agent === agent.name}
                trailing={<AgentLastActivity agent={agent} />}
                detail={<AgentNow agent={agent} reason={deaths.get(agent.name) ?? ""} />}
                onClick={() => onAgent(agent.name)}
              />
            );
          })}
        </SideGroup>
      )}
      <SideGroup title={t("rooms")}>
        <SideRow
          rowKey={ALL_ROW}
          name={t("all")}
          selected={filter.kind === "all"}
          trailing={board?.posts.length ?? null}
          onClick={() => onRoom(null)}
        />
        {rooms.filter(({ kind }) => kind !== "group" && kind !== "dm").map(row)}
      </SideGroup>
      {groups.length === 0 ? null : (
        <SideGroup title={t("groups")} count={String(groups.length)}>
          {groups.map(row)}
        </SideGroup>
      )}
      {dms.length === 0 ? null : (
        <SideGroup title={t("dms")} count={String(dms.length)}>
          {dms.map(row)}
        </SideGroup>
      )}
    </>
  );
}

const NAMED_KINDS = ["channel", "group", "dm"] as const;

function namedKind(kind: TeamRoom["kind"] | undefined) {
  return NAMED_KINDS.find((named) => named === kind) ?? "other";
}

function useBoardHead(board: TeamBoardView | null, filter: BoardFilter, ended: boolean) {
  const t = useTranslations("run.team");
  if (filter.kind === "all")
    return {
      title: t("side.all"),
      meta: ended ? t("posts", { count: board?.posts.length ?? 0 }) : t("board.allMeta"),
    };
  if (filter.kind === "agent")
    return { title: t("board.agent", { name: filter.agent }), meta: t("board.agentMeta") };
  const room = board?.rooms.find(({ name }) => name === filter.room);
  return {
    title: roomLabel(filter.room),
    meta: t("board.room", {
      kind: t(`board.kind.${namedKind(room?.kind)}`),
      members: room?.members.length ?? 0,
      count: board === null ? 0 : postsIn(board, filter).length,
    }),
  };
}

function Board({
  query,
  states,
  filter,
  ended,
  wide,
  onAuthor,
  onAll,
}: {
  query: TeamBoardQuery;
  filter: BoardFilter;
  states: AgentStates;
  ended: boolean;
  wide: boolean;
  onAuthor: (author: string) => void;
  onAll: () => void;
}) {
  const t = useTranslations("run.team");
  const text = useTranslations("team.board");
  const view = JSON.stringify(filter);
  const [start, setStart] = useState<{ view: string; seq: number } | null>(null);
  const board = query.board ?? null;
  const posts = board === null ? [] : postsIn(board, filter);
  const firstShown = posts[Math.max(0, posts.length - SHOWN_POSTS)];
  if (firstShown !== undefined && start?.view !== view) setStart({ view, seq: firstShown.seq });
  const startSeq = start?.view === view ? start.seq : (firstShown?.seq ?? 0);
  const from = Math.max(
    0,
    posts.findIndex(({ seq }) => seq >= startSeq),
  );
  const message =
    query.board === null
      ? text("none")
      : query.board === undefined
        ? query.unreadable
          ? null
          : text("reading")
        : posts.length > 0
          ? null
          : filter.kind === "all"
            ? text("empty")
            : t("board.none");
  return (
    <TeamDetailMain
      {...useBoardHead(board, filter, ended)}
      aside={
        filter.kind === "all" ? null : (
          <StackedOnly>
            <Button variant="ghost" compact onClick={onAll}>
              {t("side.all")}
            </Button>
          </StackedOnly>
        )
      }
    >
      <BoardScroller
        key={view}
        label={text("label")}
        newest={posts.at(-1)?.seq ?? 0}
        jumpLabel={t("board.jump")}
        notice={query.unreadable ? <BoardUnreadNotice {...query} /> : null}
      >
        {from === 0 ? null : (
          <div>
            <Button
              variant="ghost"
              compact
              onClick={(event) => {
                event.currentTarget
                  .closest<HTMLElement>("[data-board-scroller]")
                  ?.focus({ preventScroll: true });
                setStart({ view, seq: 0 });
              }}
            >
              {text("older", { count: from })}
            </Button>
          </div>
        )}
        {message === null ? null : (
          <Text variant="ui" as="p" tone="muted">
            {message}
          </Text>
        )}
        {board === null || posts.length === 0 ? null : (
          <PostList
            posts={posts}
            all={board.posts}
            states={states}
            from={from}
            measure={wide ? "wide" : "normal"}
            onAuthor={onAuthor}
          />
        )}
      </BoardScroller>
    </TeamDetailMain>
  );
}

function MapView({
  team,
  board,
  selected,
  onAgent,
}: {
  team: RunTeamView | null;
  board: TeamBoardView | null;
  selected: string | null;
  onAgent: (agent: string) => void;
}) {
  const t = useTranslations("run.team.map");
  const states = useTranslations("team.state");
  const agents = team?.agents ?? [];
  return (
    <TeamMap
      label={t("label")}
      caption={t("caption")}
      nodes={agents.map(({ name, state }) => ({
        name,
        state: agentRowState(state),
        stateLabel: states(agentRowState(state)),
      }))}
      links={(board === null ? [] : teamLinksOf(board, agents)).map((link) => ({
        ...link,
        label: t("link", { from: link.between[0], to: link.between[1], count: link.count }),
      }))}
      selected={selected}
      onSelect={onAgent}
    />
  );
}

const styles = stylex.create({
  frame: { display: "contents" },
});
