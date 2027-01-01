import * as stylex from "@stylexjs/stylex";
import {
  BoardIcon,
  FactCell,
  FactCells,
  StatusPill,
  Tab,
  TabPanel,
  Tabs,
  TeamIcon,
  Text,
  TextLink,
} from "@ganger/ui";
import { space } from "@ganger/ui/tokens.stylex";
import { useEffect, useRef } from "react";
import type { ReactNode, RefObject } from "react";
import { useTranslations } from "use-intl";
import type { HomeRun } from "@ganger/app/home/model";
import { useTime } from "../format/time";
import { useRunTeam, useTeamBoard } from "../team/queries";
import type { RunTeamQuery, TeamBoardQuery, TeamLoaders } from "../team/queries";
import { TeamAgents, agentStatesOf } from "../team/team-agents";
import { BoardUnreadNotice, TeamBoard } from "../team/team-board";
import type { AgentStates } from "../team/team-board";
import { TeamMissing } from "../team/team-missing";
import { TeamNotice } from "../team/team-notice";
import { TeamReportSection } from "../team/team-report";
import { runAgentHash } from "../navigation/back-target";
import { TEAM_SHEET_TABS } from "./sheet-tabs";
import type { SheetTab } from "./sheet-tabs";

export function TeamSheetTabs({
  run,
  open,
  tab,
  onTabChange,
  loaders,
  links,
  detailHref,
  prTab,
  pullRequests,
}: {
  run: HomeRun;
  open: boolean;
  tab: SheetTab;
  onTabChange: (tab: SheetTab) => void;
  loaders: TeamLoaders;
  links: ReactNode;
  detailHref: string;
  prTab: ReactNode;
  pullRequests: ReactNode;
}) {
  const t = useTranslations("home.sheet.tabs");
  const watched = { runId: run.id, ended: run.state === "ended", open };
  const team = useRunTeam(watched, loaders.onLoadTeam);
  const board = useTeamBoard(watched, loaders.onLoadBoard);
  const agentHref = (agent: string) => `${detailHref}#${runAgentHash(agent)}`;
  const shown = TEAM_SHEET_TABS.find((candidate) => candidate === tab) ?? "team";
  return (
    <Tabs<SheetTab>
      value={shown}
      onValueChange={onTabChange}
      label={t("label")}
      variant="icons"
      panels={
        <>
          <TabPanel value="team" keepMounted>
            <TeamTab run={run} query={team} board={board} links={links} agentHref={agentHref} />
          </TabPanel>
          <TabPanel value="board">
            <BoardTab board={board} states={agentStatesOf(team.team)} authorHref={agentHref} />
          </TabPanel>
          <TabPanel value="pr">{pullRequests}</TabPanel>
        </>
      }
    >
      <Tab value="team" icon={{ glyph: <TeamIcon />, label: t("team"), text: t("team") }} />
      <Tab value="board" icon={{ glyph: <BoardIcon />, label: t("board"), text: t("board") }} />
      {prTab}
    </Tabs>
  );
}

const MINUTE_MS = 60_000;

export function TeamSheetStatus({
  run,
  open,
  loaders,
  fallback,
}: {
  run: HomeRun;
  open: boolean;
  loaders: TeamLoaders;
  fallback: ReactNode;
}) {
  const t = useTranslations("home.sheet.team");
  const { elapsed } = useTime();
  const ended = run.state === "ended";
  const { team } = useRunTeam({ runId: run.id, ended, open }, loaders.onLoadTeam);
  if (run.state === "ended") {
    if (run.summary === "failed") return <StatusPill status="failed">{t("failed")}</StatusPill>;
    if (run.summary === "canceled") return fallback;
    return (
      <>
        <StatusPill status={run.summary}>{t("finished")}</StatusPill>
        {run.executionMs === null ? (
          run.summary === "needs-check" ? (
            <span>{t("needsCheck")}</span>
          ) : null
        ) : (
          <span>
            {t(run.summary === "needs-check" ? "tookNeedsCheck" : "took", {
              elapsed: elapsed(run.executionMs),
            })}
          </span>
        )}
      </>
    );
  }
  if (run.state !== "running") return fallback;
  if ((team?.state ?? run.team?.state) === "idle") {
    const minutes = Math.floor((team?.idleMs ?? 0) / MINUTE_MS);
    return (
      <>
        <StatusPill status="running">{t("idle")}</StatusPill>
        <span>{minutes === 0 ? t("idleNow") : t("idleFor", { minutes })}</span>
      </>
    );
  }
  return (
    <>
      <StatusPill status="running">{t("working")}</StatusPill>
      {run.executionMs === null ? null : (
        <span>{t("worked", { elapsed: elapsed(run.executionMs) })}</span>
      )}
    </>
  );
}

function TeamTab({
  run,
  query,
  board,
  links,
  agentHref,
}: {
  run: HomeRun;
  query: RunTeamQuery;
  board: TeamBoardQuery;
  links: ReactNode;
  agentHref: (agent: string) => string;
}) {
  const t = useTranslations("team");
  const sheet = useTranslations("home.sheet");
  const { elapsed } = useTime();
  const { team } = query;
  const ended = run.state === "ended";
  return (
    <div {...stylex.props(styles.tab)}>
      <div {...stylex.props(styles.top)}>
        {links}
        {team == null || ended ? null : <TeamNotice team={team} posts={board.board?.posts ?? []} />}
        <FactCells>
          <FactCell label={sheet("runner")} empty={run.runner === null}>
            {run.runner?.name ?? sheet("noRunner")}
          </FactCell>
          <FactCell label={t("agents")} empty={team == null}>
            {team == null ? (
              sheet("notStarted")
            ) : (
              <>
                {t("agentsNow", { count: team.runningAgents })}{" "}
                <Text variant="meta">{t("agentsLimit", { max: team.maxAgents })}</Text>
              </>
            )}
          </FactCell>
          <FactCell label={sheet("worked")} empty={run.executionMs === null}>
            {run.executionMs === null ? sheet("notStarted") : elapsed(run.executionMs)}
          </FactCell>
        </FactCells>
      </div>
      {team == null ? <TeamMissing query={query} ended={ended} /> : null}
      {team != null && ended ? <TeamReportSection team={team} /> : null}
      {team == null ? null : (
        <TeamAgents
          agents={team.agents}
          board={board.board ?? null}
          detailLink={(agent) => (
            <TextLink href={agentHref(agent)}>{t("agentPosts", { name: agent })}</TextLink>
          )}
        />
      )}
      <BoardUnreadNotice {...board} />
    </div>
  );
}

const FOLLOW_WITHIN_PX = 48;

function useNewestInView(ref: RefObject<HTMLElement | null>, newest: number): void {
  const following = useRef(true);
  useEffect(() => {
    const scroller = ref.current?.closest<HTMLElement>('[role="dialog"]') ?? null;
    if (scroller === null) return undefined;
    const remember = () => {
      following.current =
        scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < FOLLOW_WITHIN_PX;
    };
    scroller.addEventListener("scroll", remember, { passive: true });
    return () => scroller.removeEventListener("scroll", remember);
  }, [ref]);
  useEffect(() => {
    const scroller = ref.current?.closest<HTMLElement>('[role="dialog"]') ?? null;
    if (scroller !== null && following.current) scroller.scrollTop = scroller.scrollHeight;
  }, [ref, newest]);
}

function BoardTab({
  board,
  states,
  authorHref,
}: {
  board: TeamBoardQuery;
  states: AgentStates;
  authorHref: (agent: string) => string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useNewestInView(ref, board.board?.lastSeq ?? 0);
  return (
    <div ref={ref} {...stylex.props(styles.tab)}>
      <TeamBoard query={board} states={states} authorHref={authorHref} />
    </div>
  );
}

const styles = stylex.create({
  tab: {
    display: "flex",
    flexDirection: "column",
    gap: space.s5,
    minWidth: 0,
    paddingTop: space.s3,
  },
  top: { display: "flex", flexDirection: "column", gap: space.s3, minWidth: 0 },
});
