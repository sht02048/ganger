import * as stylex from "@stylexjs/stylex";
import { ArrowUpRightIcon, PullRequestIcon, buttonStyles } from "@ganger/ui";
import { useTranslations } from "use-intl";

export function PrLink({
  url,
  displayId,
  repo,
  compact = false,
}: {
  url: string;
  displayId: string;
  repo?: string;
  compact?: boolean;
}) {
  const t = useTranslations("team.pullRequest");
  const name = t("name", { pr: displayId });
  const pr = repo === undefined ? displayId : t("idOfRepo", { pr: displayId, repo });
  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer"
      aria-label={`${t("open", { pr })} (${t("newTab")})`}
      data-variant="secondary"
      {...stylex.props(...buttonStyles("secondary"), styles.link)}
    >
      {compact ? null : (
        <span {...stylex.props(styles.icon)}>
          <PullRequestIcon />
        </span>
      )}
      <span {...stylex.props(styles.name)}>
        {repo === undefined ? name : t("ofRepo", { name, repo })}
      </span>
      {compact ? null : (
        <span {...stylex.props(styles.icon)}>
          <ArrowUpRightIcon />
        </span>
      )}
    </a>
  );
}

const styles = stylex.create({
  link: { minWidth: 0, maxWidth: "100%", flexShrink: 1, textDecoration: "none" },
  icon: { display: "inline-flex", flexShrink: 0 },
  name: { minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
});
