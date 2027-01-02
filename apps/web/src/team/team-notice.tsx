import * as stylex from "@stylexjs/stylex";
import { Card, ClockIcon, CloseIcon, Text } from "@ganger/ui";
import { space } from "@ganger/ui/tokens.stylex";
import { teamDeathsOf } from "@ganger/app/team/model";
import type { BoardPostView, RunTeamView } from "@ganger/app/team/model";
import { useTranslations } from "use-intl";
import { useTime } from "../format/time";
import { subjectParticle } from "../home/particle";

const MINUTE_MS = 60_000;

export function TeamNotice({
  team,
  posts,
}: {
  team: RunTeamView;
  posts: ReadonlyArray<BoardPostView>;
}) {
  const t = useTranslations("team");
  const { stamp } = useTime();
  const deaths = teamDeathsOf(posts);
  const minutes = team.idleMs === null ? 0 : Math.floor(team.idleMs / MINUTE_MS);
  return (
    <>
      {team.state === "idle" ? (
        <Card surface="inset">
          <div data-idle-notice="" {...stylex.props(styles.line)}>
            <span {...stylex.props(styles.icon)}>
              <ClockIcon />
            </span>
            <Text variant="ui" as="p" tone="strong" role="status">
              {minutes === 0 ? t("idleNow") : t("idleFor", { minutes })}
            </Text>
          </div>
        </Card>
      ) : null}
      {deaths.map(({ agent, reason, at }) => {
        const died = t("died", { name: agent, particle: subjectParticle(agent) });
        const time = stamp(at, new Date());
        return (
          <Card key={agent} surface="problem">
            <div {...stylex.props(styles.line)}>
              <Text variant="ui" tone="problem">
                <span {...stylex.props(styles.icon)}>
                  <CloseIcon />
                </span>
              </Text>
              <Text variant="ui" as="p" tone="problem" role="status" wrap="anywhere">
                {reason === ""
                  ? t("diedLineNoReason", { died, time })
                  : t("diedLine", { died, reason, time })}
              </Text>
            </div>
          </Card>
        );
      })}
    </>
  );
}

const styles = stylex.create({
  icon: { display: "flex", flexShrink: 0 },
  line: { display: "flex", alignItems: "center", gap: space.s2, minWidth: 0 },
});
