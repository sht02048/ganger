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
import { roomLabel, roomsOfAgent, teamDeathsOf } from "@ganger/app/team/model";
import type { TeamAgentView, TeamBoardView } from "@ganger/app/team/model";
import { useTranslations } from "use-intl";
import { LabeledTime } from "../format/labeled-time";
import { useTime } from "../format/time";

export function agentRowState(state: TeamAgentView["state"]): AgentRowState {
  return AGENT_ROW_STATES.find((known) => known === state) ?? "idle";
}

export function TeamAgents({
  agents,
  board,
}: {
  agents: ReadonlyArray<TeamAgentView>;
  board: TeamBoardView | null;
}) {
  const t = useTranslations("home.team");
  const { ago } = useTime();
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
              state={state}
              stateLabel={t(`state.${state}`)}
              now={
                state === "working" ? (
                  agent.currentTool === null ? (
                    t("now.thinking")
                  ) : (
                    <Text variant="ui" mono>
                      {agent.currentTool}
                    </Text>
                  )
                ) : state === "dead" && reason !== "" ? (
                  reason
                ) : (
                  t(`now.${state}`)
                )
              }
              role={agent.role}
              lastActivity={
                agent.lastActivity === null ? (
                  t("noActivity")
                ) : (
                  <LabeledTime dateTime={agent.lastActivity.at} label={t("lastActivity")}>
                    {ago(agent.lastActivity.at, agent.lastActivity.agoMs)}
                  </LabeledTime>
                )
              }
            >
              <AgentDetail agent={agent} board={board} />
            </AgentRow>
          );
        })}
      </AgentRows>
    </PanelSection>
  );
}

function AgentDetail({ agent, board }: { agent: TeamAgentView; board: TeamBoardView | null }) {
  const t = useTranslations("home.team");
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

function Chips({ values, empty }: { values: ReadonlyArray<string>; empty: string }) {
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
