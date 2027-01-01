import * as stylex from "@stylexjs/stylex";
import { Button, Text } from "@ganger/ui";
import { space } from "@ganger/ui/tokens.stylex";
import { useTranslations } from "use-intl";
import type { RunTeamQuery } from "./queries";

export function TeamMissing({ query, ended }: { query: RunTeamQuery; ended: boolean }) {
  const t = useTranslations("team");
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

const styles = stylex.create({
  failed: { display: "flex", alignItems: "center", flexWrap: "wrap", gap: space.s2 },
});
