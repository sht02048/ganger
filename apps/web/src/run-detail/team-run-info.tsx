import * as stylex from "@stylexjs/stylex";
import {
  AgentAvatar,
  Button,
  DefinitionItem,
  DefinitionList,
  EventList,
  PaneHeading,
  PanelSection,
  SideGroup,
  SideRow,
  Text,
} from "@ganger/ui";
import type { EventEntry } from "@ganger/ui";
import { space } from "@ganger/ui/tokens.stylex";
import {
  postsIn,
  roomLabel,
  roomsOfAgent,
  teamDeathsOf,
  teamMomentsOf,
} from "@ganger/app/team/model";
import type {
  BoardPostView,
  RunTeamView,
  TeamAgentView,
  TeamBoardView,
  TeamMoment,
} from "@ganger/app/team/model";
import type { RunDetail, RunDetailTeam } from "@ganger/app/run-detail/model";
import type { ReactNode } from "react";
import { useTranslations } from "use-intl";
import { LabeledTime } from "../format/labeled-time";
import { useTime } from "../format/time";
import type { RunTeamQuery } from "../team/queries";
import { AgentLastActivity, AgentNow, Chips, agentRowState } from "../team/team-agents";
import { useTeamEventText } from "../team/team-board";
import { TeamMissing } from "../team/team-missing";
import { TeamNotice } from "../team/team-notice";
import { TeamReportSection } from "../team/team-report";

const HOUR_MS = 60 * 60_000;

export function TeamInfo({
  run,
  detail,
  query,
  posts,
  state,
}: {
  run: RunDetail;
  detail: RunDetailTeam;
  query: RunTeamQuery;
  posts: ReadonlyArray<BoardPostView>;
  state: ReactNode;
}) {
  const t = useTranslations("run.team.info");
  const { team } = query;
  const ended = run.status.state === "ended";
  return (
    <>
      <div {...stylex.props(styles.head)}>
        <PaneHeading title={t("title")} detail={detail.name} mono />
        {state}
      </div>
      {team == null || ended ? null : <TeamNotice team={team} posts={posts} />}
      <RunFacts run={run} detail={detail} team={team ?? null} />
      {team == null ? (
        <TeamMissing query={query} ended={ended} />
      ) : ended ? (
        <TeamReportSection team={team} />
      ) : null}
      <Moments posts={posts} />
    </>
  );
}

function RunFacts({
  run,
  detail,
  team,
}: {
  run: RunDetail;
  detail: RunDetailTeam;
  team: RunTeamView | null;
}) {
  const t = useTranslations("run.team.info");
  const head = useTranslations("run");
  const { duration, stamp } = useTime();
  const { limits } = detail;
  const limitText = [
    t("limitAgents", { max: limits.maxAgents }),
    t("limitTotal", { max: limits.maxTotal }),
    limits.hours === null ? t("noHours") : t("limitHours", { hours: limits.hours }),
    t("limitIdle", { minutes: limits.idleMinutes }),
  ].join(head("metaSeparator"));
  const deadline =
    run.startedAt === null || limits.hours === null || run.endedAt !== null
      ? null
      : new Date(Date.parse(run.startedAt) + limits.hours * HOUR_MS);
  return (
    <DefinitionList>
      {run.startedAt === null ? null : (
        <DefinitionItem label={t("started")}>
          {stamp(run.startedAt, run.now)}
          {deadline === null ? null : (
            <Text variant="meta">
              {head("metaSeparator")}
              {t("deadline", { time: stamp(deadline, run.now) })}
            </Text>
          )}
        </DefinitionItem>
      )}
      {run.endedAt === null ? null : (
        <DefinitionItem label={t("ended")}>{stamp(run.endedAt, run.now)}</DefinitionItem>
      )}
      {run.executionMs === null ? null : (
        <DefinitionItem label={t("worked")}>{duration(run.executionMs)}</DefinitionItem>
      )}
      {team === null ? null : (
        <DefinitionItem label={t("agents")}>
          {t("agentsNow", { count: team.runningAgents })}
        </DefinitionItem>
      )}
      <DefinitionItem label={t("runner")}>
        {run.runner?.name ?? head("props.noRunner")}
      </DefinitionItem>
      <DefinitionItem label={t("repo")}>{detail.repo}</DefinitionItem>
      {run.branch === null ? null : (
        <DefinitionItem label={t("branch")}>
          <Text variant="ui" mono>
            {t("branches", {
              base: detail.baseBranch ?? t("defaultBranch"),
              team: run.branch,
            })}
          </Text>
        </DefinitionItem>
      )}
      <DefinitionItem label={t("limits")}>{limitText}</DefinitionItem>
    </DefinitionList>
  );
}

function momentMark({ kind, how }: TeamMoment): Pick<EventEntry, "icon" | "tone"> {
  if (kind === "joined") return { icon: "started", tone: "progress" };
  if (how === "dead") return { icon: "failed", tone: "problem" };
  return { icon: how === "done" ? "succeeded" : "stopped", tone: "neutral" };
}

function Moments({ posts }: { posts: ReadonlyArray<BoardPostView> }) {
  const t = useTranslations("run.team.moments");
  const eventText = useTeamEventText();
  const { stamp } = useTime();
  const now = new Date();
  const events = teamMomentsOf(posts).map((moment): EventEntry => {
    const agent = moment.agents.join(", ");
    return {
      id: String(moment.seq),
      ...momentMark(moment),
      title: eventText(
        moment.kind === "joined"
          ? { kind: "joined", agent, detail: "" }
          : { kind: "left", agent, how: moment.how, detail: "" },
      ),
      time: (
        <LabeledTime dateTime={moment.at} label={t("time")}>
          {stamp(moment.at, now)}
        </LabeledTime>
      ),
      ...(moment.detail === "" ? {} : { body: moment.detail }),
    };
  });
  return (
    <div data-team-moments="">
      <PanelSection title={t("title")}>
        {events.length === 0 ? (
          <Text variant="ui" as="p" tone="muted">
            {t("none")}
          </Text>
        ) : (
          <EventList
            events={events}
            labels={{ more: (count) => t("more", { count }), collapse: t("collapse") }}
          />
        )}
      </PanelSection>
    </div>
  );
}

export function AgentInfo({
  agent,
  board,
  state: runState,
  onRoom,
  onBack,
}: {
  agent: TeamAgentView;
  board: TeamBoardView | null;
  state: ReactNode;
  onRoom: (room: string) => void;
  onBack: () => void;
}) {
  const t = useTranslations("run.team.agent");
  const team = useTranslations("team");
  const state = agentRowState(agent.state);
  const posts = board?.posts ?? [];
  const reason = teamDeathsOf(posts).find((death) => death.agent === agent.name)?.reason ?? "";
  const rooms = roomsOfAgent(board?.rooms ?? [], agent.name);
  return (
    <div data-agent-info={agent.name} {...stylex.props(styles.info)}>
      <PaneHeading
        title={agent.name}
        avatar={<AgentAvatar name={agent.name} size="pane" state={{ value: state }} />}
        detail={agent.role}
        aside={
          <Button variant="ghost" compact onClick={onBack}>
            {t("back")}
          </Button>
        }
      />
      {runState}
      <DefinitionList>
        <DefinitionItem label={t("state")}>
          <Text
            variant="ui"
            {...(state === "dead"
              ? { tone: "problem" as const }
              : state === "working"
                ? { tone: "progress" as const }
                : {})}
          >
            {team(`state.${state}`)}
          </Text>
        </DefinitionItem>
        <DefinitionItem label={team("lastActivity")}>
          <AgentLastActivity agent={agent} />
        </DefinitionItem>
        <DefinitionItem label={t("now")}>
          {state === "working" && agent.currentTool === null ? (
            t("noTool")
          ) : (
            <AgentNow agent={agent} reason={reason} />
          )}
        </DefinitionItem>
        <DefinitionItem label={t("tools")}>
          <Chips values={agent.tools} empty={team("noTools")} />
        </DefinitionItem>
        <DefinitionItem label={t("sent")}>
          {t("sentCount", { count: posts.filter(({ author }) => author === agent.name).length })}
        </DefinitionItem>
      </DefinitionList>
      {board === null || rooms.length === 0 ? (
        <Text variant="ui" as="p" tone="muted">
          {team(board === null ? "roomsUnread" : "noRooms")}
        </Text>
      ) : (
        <SideGroup title={t("rooms")}>
          {rooms.map(({ name }) => (
            <SideRow
              key={name}
              name={roomLabel(name)}
              trailing={postsIn(board, { kind: "room", room: name }).length}
              onClick={() => onRoom(name)}
            />
          ))}
        </SideGroup>
      )}
    </div>
  );
}

const styles = stylex.create({
  head: { display: "flex", flexDirection: "column", minWidth: 0 },
  info: { display: "flex", flexDirection: "column", gap: space.s5, minWidth: 0 },
});
