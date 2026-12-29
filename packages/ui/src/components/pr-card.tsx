import * as stylex from "@stylexjs/stylex";
import type { ReactNode } from "react";
import { colors, fonts, fontSize, fontWeight, lineHeight, size, space } from "../tokens.stylex";
import { surfaceStyles } from "./card";
import { CheckFailedIcon, CheckPassedIcon, MergeIcon, NoticeIcon } from "./icons";
import { Spinner } from "./spinner";
import { ExternalIconLink } from "./tooltip";

export type PrCardTone = "ready" | "problem" | "waiting" | "notice" | "merged";

export interface PrCardStatus {
  tone: PrCardTone;
  title: string;
  detail?: string | null;
}

export interface PrCardProps {
  title: string;
  number: string;
  branches: string | null;
  href: string;
  linkLabel: string;
  status: PrCardStatus;
  clear?: string | null;
  note?: string | null;
  action?: ReactNode;
  help?: ReactNode;
}

export function PrCard({
  title,
  number,
  branches,
  href,
  linkLabel,
  status,
  clear = null,
  note = null,
  action,
  help,
}: PrCardProps) {
  const hasFoot = clear !== null || note !== null || action !== undefined;
  return (
    <div data-pr-card="" {...stylex.props(surfaceStyles("raised"), styles.card)}>
      <div {...stylex.props(styles.head)}>
        <div {...stylex.props(styles.text)}>
          <p title={title} {...stylex.props(styles.title)}>
            {title}
          </p>
          <p
            {...(branches === null ? {} : { title: branches })}
            {...stylex.props(styles.meta, styles.numeric)}
          >
            {number}
            {branches === null ? null : (
              <>
                {" · "}
                <span {...stylex.props(styles.branches)}>{branches}</span>
              </>
            )}
          </p>
        </div>
        <ExternalIconLink href={href} label={linkLabel} surface="raised" />
      </div>
      <div data-pr-status={status.tone} {...stylex.props(styles.status)}>
        <span aria-hidden="true" {...stylex.props(styles.icon, iconTones[status.tone])}>
          <StatusIcon tone={status.tone} />
        </span>
        <div {...stylex.props(styles.text)}>
          <p {...stylex.props(styles.statusTitle, status.tone === "problem" && styles.problem)}>
            {status.title}
          </p>
          {status.detail == null ? null : (
            <p title={status.detail} {...stylex.props(styles.statusDetail)}>
              {status.detail}
            </p>
          )}
        </div>
      </div>
      {hasFoot ? (
        <div {...stylex.props(styles.foot)}>
          <span {...stylex.props(styles.facts)}>
            {clear === null ? null : (
              <span {...stylex.props(styles.fact)}>
                <CheckPassedIcon />
                {clear}
              </span>
            )}
            {clear === null || note === null ? null : <span>·</span>}
            {note === null ? null : <span>{note}</span>}
          </span>
          {action === undefined ? null : <span {...stylex.props(styles.action)}>{action}</span>}
        </div>
      ) : null}
      {help === undefined ? null : <div {...stylex.props(styles.help)}>{help}</div>}
    </div>
  );
}

function StatusIcon({ tone }: { tone: PrCardTone }) {
  switch (tone) {
    case "ready":
      return <CheckPassedIcon />;
    case "problem":
      return <CheckFailedIcon />;
    case "waiting":
      return <Spinner tone="accent" />;
    case "notice":
      return <NoticeIcon />;
    case "merged":
      return <MergeIcon />;
  }
}

const iconTones = stylex.create({
  ready: { color: colors.progress },
  problem: { color: colors.problem },
  waiting: { color: colors.textPrimary },
  notice: { color: colors.textPrimary },
  merged: { color: colors.textPrimary },
});

const styles = stylex.create({
  card: { display: "flex", flexDirection: "column", minWidth: 0 },
  head: { display: "flex", alignItems: "flex-start", gap: space.s2, minWidth: 0 },
  text: { flexGrow: 1, flexBasis: 0, minWidth: 0 },
  title: {
    display: "-webkit-box",
    WebkitBoxOrient: "vertical",
    WebkitLineClamp: 2,
    overflow: "hidden",
    margin: 0,
    color: colors.textPrimary,
    fontSize: fontSize.body,
    fontWeight: fontWeight.medium,
    lineHeight: lineHeight.normal,
    overflowWrap: "anywhere",
    textWrap: "pretty",
  },
  meta: {
    margin: 0,
    marginTop: space.px6,
    overflow: "hidden",
    color: colors.textTertiary,
    fontSize: fontSize.small,
    lineHeight: lineHeight.normal,
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  numeric: { fontVariantNumeric: "tabular-nums" },
  branches: { fontFamily: fonts.mono },
  status: {
    display: "flex",
    alignItems: "flex-start",
    gap: space.s2,
    marginTop: space.s3,
    paddingTop: space.s3,
    borderTopWidth: 1,
    borderTopStyle: "solid",
    borderTopColor: colors.borderDefault,
  },
  icon: {
    display: "inline-flex",
    flexShrink: 0,
    alignItems: "center",
    justifyContent: "center",
    width: size.checkRunIcon,
    height: `calc(${fontSize.ui} * ${lineHeight.normal})`,
  },
  statusTitle: {
    margin: 0,
    color: colors.textPrimary,
    fontSize: fontSize.ui,
    fontWeight: fontWeight.medium,
    lineHeight: lineHeight.normal,
    fontVariantNumeric: "tabular-nums",
  },
  problem: { color: colors.problem },
  statusDetail: {
    display: "-webkit-box",
    WebkitBoxOrient: "vertical",
    WebkitLineClamp: 2,
    overflow: "hidden",
    margin: 0,
    marginTop: space.px2,
    color: colors.textTertiary,
    fontSize: fontSize.small,
    lineHeight: lineHeight.normal,
    fontVariantNumeric: "tabular-nums",
    overflowWrap: "anywhere",
  },
  foot: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    gap: space.s2,
    marginTop: space.s3,
  },
  facts: {
    display: "inline-flex",
    alignItems: "center",
    gap: space.px6,
    color: colors.textTertiary,
    fontSize: fontSize.small,
    fontVariantNumeric: "tabular-nums",
    whiteSpace: "nowrap",
  },
  fact: { display: "inline-flex", alignItems: "center", gap: space.px6 },
  action: { display: "inline-flex", marginInlineStart: "auto" },
  help: { marginTop: space.s2 },
});
