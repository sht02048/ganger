import * as stylex from "@stylexjs/stylex";
import {
  AGENT_ROW_STATES,
  AgentRow,
  AgentRows,
  Chip,
  DefinitionItem,
  DefinitionList,
  PanelSection,
  Text,
} from "@ganger/ui";
import type { AgentRowState } from "@ganger/ui";
import { space } from "@ganger/ui/tokens.stylex";
import { isTeamLead, roomLabel, roomsOfAgent, teamDeathsOf } from "@ganger/app/team/model";
import type { TeamAgentView, TeamBoardView } from "@ganger/app/team/model";
import type { ReactNode } from "react";
import { useTranslations } from "use-intl";
import { LabeledTime } from "../format/labeled-time";
import { useTime } from "../format/time";

export function agentRowState(state: TeamAgentView["state"]): AgentRowState {
  return AGENT_ROW_STATES.find((known) => known === state) ?? "idle";
}

export function agentStatesOf(
  team: { agents: ReadonlyArray<Pick<TeamAgentView, "name" | "state">> } | null | undefined,
): ReadonlyMap<string, AgentRowState> {
  return new Map((team?.agents ?? []).map(({ name, state }) => [name, agentRowState(state)]));
}

export function TeamAgents({
  agents,
  board,
  detailLink,
}: {
  agents: ReadonlyArray<TeamAgentView>;
  board: TeamBoardView | null;
  detailLink?: (agent: string) => ReactNode;
}) {
  const t = useTranslations("team");
  const deaths = new Map(teamDeathsOf(board?.posts ?? []).map((death) => [death.agent, death]));
  return (
    <PanelSection title={t("agents")} meta={t("agentsHint")}>
      <AgentRows>
        {agents.map((agent) => {
          const state = agentRowState(agent.state);
          const reason = deaths.get(agent.name)?.reason ?? "";
          return (
            <AgentRow
              key={agent.name}
              name={agent.name}
              badge={isTeamLead(agent.name) ? t("lead") : undefined}
              state={state}
              stateLabel={t(`state.${state}`)}
              now={<AgentNow agent={agent} reason={reason} />}
              role={agent.role}
              lastActivity={<AgentLastActivity agent={agent} />}
            >
              <AgentDetail agent={agent} board={board} />
              {detailLink?.(agent.name)}
            </AgentRow>
          );
        })}
      </AgentRows>
    </PanelSection>
  );
}

export function AgentNow({ agent, reason }: { agent: TeamAgentView; reason: string }) {
  const t = useTranslations("team.now");
  const state = agentRowState(agent.state);
  if (state === "dead" && reason !== "") return reason;
  if (state !== "working") return t(state);
  if (agent.currentTool === null) return t("thinking");
  return (
    <Text variant="ui" mono>
      {agent.currentTool}
    </Text>
  );
}

export function AgentLastActivity({ agent }: { agent: TeamAgentView }) {
  const t = useTranslations("team");
  const { ago } = useTime();
  if (agent.lastActivity === null) return t("noActivity");
  return (
    <LabeledTime dateTime={agent.lastActivity.at} label={t("lastActivity")}>
      {ago(agent.lastActivity.at, agent.lastActivity.agoMs)}
    </LabeledTime>
  );
}

function AgentDetail({ agent, board }: { agent: TeamAgentView; board: TeamBoardView | null }) {
  const t = useTranslations("team");
  const rooms = roomsOfAgent(board?.rooms ?? [], agent.name).map(({ name }) => roomLabel(name));
  return (
    <DefinitionList>
      <DefinitionItem label={t("tools")}>
        <Chips values={agent.tools} empty={t("noTools")} />
      </DefinitionItem>
      <DefinitionItem label={t("rooms")}>
        <Chips values={rooms} empty={t(board === null ? "roomsUnread" : "noRooms")} />
      </DefinitionItem>
    </DefinitionList>
  );
}

export function Chips({ values, empty }: { values: ReadonlyArray<string>; empty: string }) {
  if (values.length === 0)
    return (
      <Text variant="ui" tone="muted">
        {empty}
      </Text>
    );
  return (
    <span {...stylex.props(styles.chips)}>
      {values.map((value) => (
        <Chip key={value} wrapText>
          {value}
        </Chip>
      ))}
    </span>
  );
}

const styles = stylex.create({
  chips: { display: "flex", flexWrap: "wrap", gap: space.s1, minWidth: 0 },
});
