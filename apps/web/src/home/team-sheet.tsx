import * as stylex from "@stylexjs/stylex";
import {
  BoardIcon,
  Button,
  FactCell,
  FactCells,
  Tab,
  TabPanel,
  Tabs,
  TeamIcon,
  Text,
} from "@ganger/ui";
import { space } from "@ganger/ui/tokens.stylex";
import { useEffect, useRef } from "react";
import type { ReactNode, RefObject } from "react";
import { useTranslations } from "use-intl";
import type { HomeRun } from "@ganger/app/home/model";
import { useTime } from "../format/time";
import { useRunTeam, useTeamBoard } from "../team/queries";
import type { RunTeamQuery, TeamBoardQuery, TeamLoaders } from "../team/queries";
import { TeamAgents } from "../team/team-agents";
import { BoardUnreadNotice, TeamBoard } from "../team/team-board";
import { TeamNotice } from "../team/team-notice";
import { TeamReportSection } from "../team/team-report";
import { TEAM_SHEET_TABS } from "./sheet-tabs";
import type { SheetTab } from "./sheet-tabs";

export function TeamSheetTabs({
  run,
  open,
  tab,
  onTabChange,
  loaders,
  links,
  prTab,
  pullRequests,
}: {
  run: HomeRun;
  open: boolean;
  tab: SheetTab;
  onTabChange: (tab: SheetTab) => void;
  loaders: TeamLoaders;
  links: ReactNode;
  prTab: ReactNode;
  pullRequests: ReactNode;
}) {
  const t = useTranslations("home.sheet.tabs");
  const watched = { runId: run.id, ended: run.state === "ended", open };
  const team = useRunTeam(watched, loaders.onLoadTeam);
  const board = useTeamBoard(watched, loaders.onLoadBoard);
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
            <TeamTab run={run} query={team} board={board} links={links} />
          </TabPanel>
          <TabPanel value="board">
            <BoardTab board={board} />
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

function TeamTab({
  run,
  query,
  board,
  links,
}: {
  run: HomeRun;
  query: RunTeamQuery;
  board: TeamBoardQuery;
  links: ReactNode;
}) {
  const t = useTranslations("home.team");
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
      {team == null ? null : <TeamAgents agents={team.agents} board={board.board ?? null} />}
      <BoardUnreadNotice {...board} />
    </div>
  );
}

function TeamMissing({ query, ended }: { query: RunTeamQuery; ended: boolean }) {
  const t = useTranslations("home.team");
  if (query.failed)
    return (
      <div {...stylex.props(styles.failed)}>
        <Text variant="ui" tone="muted" role="status">
          {t("failed")}
        </Text>
        <Button variant="ghost" compact onClick={query.retry}>
          {t("retry")}
        </Button>
      </div>
    );
  if (query.team === undefined) return null;
  return (
    <Text variant="ui" as="p" tone="muted">
      {ended ? t("report.none") : t("starting")}
    </Text>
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

function BoardTab({ board }: { board: TeamBoardQuery }) {
  const ref = useRef<HTMLDivElement>(null);
  useNewestInView(ref, board.board?.lastSeq ?? 0);
  return (
    <div ref={ref} {...stylex.props(styles.tab)}>
      <TeamBoard query={board} />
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
  failed: { display: "flex", alignItems: "center", flexWrap: "wrap", gap: space.s2 },
});
