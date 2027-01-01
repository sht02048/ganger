import * as stylex from "@stylexjs/stylex";
import {
  AGENT_ROW_STATES,
  BoardPost,
  BoardPosts,
  BoardScroller,
  Button,
  PaneHeading,
  Section,
  SideGroup,
  SideRow,
  StackedOnly,
  Tab,
  TabPanel,
  TeamDetailFrame,
  TeamDetailMain,
  TeamMap,
} from "@ganger/ui";
import type { StackedView } from "@ganger/ui";
import { colors, radius } from "@ganger/ui/tokens.stylex";
import { useState } from "react";
import { useTranslations } from "use-intl";

export const teamSectionIds = ["teamDetail"] as const;

const AGENTS = ["lead", "reader", "writer", "web"] as const;
const SAMPLE_POSTS = [1, 2, 3, 4, 5, 6] as const;
const PANE_ID = "ds-team-pane";

const agentsWithState = AGENTS.map((name, index) => ({
  name,
  state: AGENT_ROW_STATES[index] ?? "working",
}));

export function TeamSections() {
  const t = useTranslations("ds");
  const [tab, setTab] = useState<"board" | "map">("board");
  const [open, setOpen] = useState(true);
  const [view, setView] = useState<StackedView>("main");
  const [selected, setSelected] = useState<string | null>(null);
  return (
    <div id="teamDetail">
      <Section title={t("nav.teamDetail")} note={t("teamDetail.note")}>
        <div {...stylex.props(styles.frame)}>
          <TeamDetailFrame
            tab={tab}
            onTabChange={setTab}
            tabsLabel={t("teamDetail.tabs")}
            tabs={
              <>
                <Tab value="board" count={SAMPLE_POSTS.length}>
                  {t("teamDetail.board")}
                </Tab>
                <Tab value="map">{t("teamDetail.map")}</Tab>
              </>
            }
            paneToggle={
              <Button
                variant="ghost"
                compact
                aria-expanded={open}
                aria-controls={PANE_ID}
                onClick={() => setOpen(!open)}
              >
                {t(open ? "teamDetail.close" : "teamDetail.open")}
              </Button>
            }
            stop={null}
            stackedStop={null}
            sideLabel={t("teamDetail.side")}
            side={
              <SideGroup title={t("teamDetail.agents")} count={String(AGENTS.length)}>
                {agentsWithState.map(({ name, state }) => (
                  <SideRow
                    key={name}
                    name={name}
                    state={{ value: state, label: t(`agentRows.${state}`) }}
                    selected={selected === name}
                    trailing={t("agentRows.time")}
                    detail={t("agentRows.now")}
                    onClick={() => setSelected(name)}
                  />
                ))}
                <SideRow
                  name="#general"
                  trailing={SAMPLE_POSTS.length}
                  activity={{ share: 0.6, label: t("teamDetail.activity") }}
                  onClick={() => setSelected(null)}
                />
              </SideGroup>
            }
            paneId={PANE_ID}
            paneLabel={t("teamDetail.pane")}
            paneOpen={open}
            pane={
              <PaneHeading title={selected ?? t("teamDetail.pane")} detail={t("agentRows.role")} />
            }
            stackedView={view}
            onStackedViewChange={setView}
            stackedLabels={{
              label: t("teamDetail.stacked"),
              main: t("teamDetail.board"),
              info: t("teamDetail.info"),
            }}
          >
            <TabPanel value="board" fill>
              <TeamDetailMain
                title={t("teamDetail.board")}
                meta={t("teamDetail.meta")}
                aside={<StackedOnly>{selected}</StackedOnly>}
              >
                <BoardScroller
                  label={t("boardPosts.label")}
                  newest={SAMPLE_POSTS.length}
                  jumpLabel={t("teamDetail.jump")}
                >
                  <BoardPosts label={t("boardPosts.label")} measure={open ? "normal" : "wide"}>
                    {SAMPLE_POSTS.map((seq) => (
                      <BoardPost
                        key={seq}
                        seq={seq}
                        author="lead"
                        room="#general"
                        to={t("boardPosts.to")}
                        time={t("boardPosts.time")}
                        labels={{
                          expand: t("boardPosts.expand"),
                          collapse: t("boardPosts.collapse"),
                        }}
                        onAuthor={() => setSelected("lead")}
                      >
                        {t("boardPosts.body")}
                      </BoardPost>
                    ))}
                  </BoardPosts>
                </BoardScroller>
              </TeamDetailMain>
            </TabPanel>
            <TabPanel value="map" fill>
              <TeamMap
                label={t("teamDetail.map")}
                caption={t("teamDetail.caption")}
                nodes={agentsWithState.map(({ name, state }) => ({
                  name,
                  state,
                  stateLabel: t(`agentRows.${state}`),
                }))}
                links={[
                  { between: ["lead", "reader"], count: 9, recent: true, label: "lead, reader" },
                  { between: ["lead", "web"], count: 2, recent: false, label: "lead, web" },
                ]}
                selected={selected}
                onSelect={setSelected}
              />
            </TabPanel>
          </TeamDetailFrame>
        </div>
      </Section>
    </div>
  );
}

const styles = stylex.create({
  frame: {
    height: 480,
    overflow: "hidden",
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: colors.borderSubtle,
    borderRadius: radius.card,
  },
});
