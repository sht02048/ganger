import * as stylex from "@stylexjs/stylex";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { useId, useState } from "react";
import type { ReactNode } from "react";
import { cx } from "../cx";
import { colors, fontSize, fontWeight, lineHeight, size, space } from "../tokens.stylex";
import { AgentAvatar, AgentBadge } from "./agent-avatar";
import type { AgentRowState } from "./agent-avatar";
import { surfaceStyles } from "./card";
import { Expand } from "./expand";
import { focusStyles } from "./focus";

export function AgentRows({ children }: { children: ReactNode }) {
  return <ul {...stylex.props(surfaceStyles("card"), styles.list)}>{children}</ul>;
}

export interface AgentRowProps {
  name: string;
  badge?: string | undefined;
  state: AgentRowState;
  stateLabel: string;
  now: ReactNode;
  role: string;
  lastActivity: ReactNode;
  children: ReactNode;
}

export function AgentRow({
  name,
  badge,
  state,
  stateLabel,
  now,
  role,
  lastActivity,
  children,
}: AgentRowProps) {
  const [open, setOpen] = useState(false);
  const detailId = useId();
  return (
    <li data-agent={name} data-agent-state={state} {...stylex.props(styles.item)}>
      <SdkButton
        aria-expanded={open}
        {...(open ? { "aria-controls": detailId } : {})}
        onClick={() => setOpen((value) => !value)}
        className={cx(styles.row, focusStyles.ringInset)}
      >
        <AgentAvatar name={name} size="large" state={{ value: state }} />
        <span {...stylex.props(styles.main)}>
          <span {...stylex.props(styles.nameLine)}>
            <span {...stylex.props(styles.name)}>{name}</span>
            {badge === undefined ? null : <AgentBadge>{badge}</AgentBadge>}
          </span>
          <span {...stylex.props(styles.line)}>{now}</span>
          <span {...stylex.props(styles.line, styles.role)}>{role}</span>
        </span>
        <span {...stylex.props(styles.end)}>
          <span
            {...stylex.props(
              state === "dead" && styles.dead,
              state === "working" && styles.working,
            )}
          >
            {stateLabel}
          </span>
          <span {...stylex.props(styles.role)}>{lastActivity}</span>
        </span>
      </SdkButton>
      <Expand open={open}>
        <div id={detailId} {...stylex.props(styles.detail)}>
          {children}
        </div>
      </Expand>
    </li>
  );
}

const styles = stylex.create({
  list: {
    display: "flex",
    flexDirection: "column",
    minWidth: 0,
    margin: 0,
    padding: 0,
    overflow: "hidden",
    listStyle: "none",
  },
  item: {
    minWidth: 0,
    borderTopWidth: { default: 1, ":first-child": 0 },
    borderTopStyle: "solid",
    borderTopColor: colors.borderSubtle,
  },
  row: {
    display: "flex",
    alignItems: "flex-start",
    gap: space.s3,
    boxSizing: "border-box",
    width: "100%",
    paddingBlock: space.s3,
    paddingInline: space.s3,
    borderWidth: 0,
    backgroundColor: {
      default: "transparent",
      ":hover": { default: null, "@media (hover: hover)": colors.bgCardHover },
    },
    color: colors.textSecondary,
    font: "inherit",
    fontSize: fontSize.small,
    lineHeight: lineHeight.normal,
    textAlign: "start",
    cursor: "pointer",
  },
  main: {
    display: "flex",
    flexDirection: "column",
    flexGrow: 1,
    gap: space.px2,
    minWidth: 0,
  },
  nameLine: { display: "flex", alignItems: "center", gap: space.px6, minWidth: 0 },
  name: {
    minWidth: 0,
    color: colors.textPrimary,
    fontSize: fontSize.body,
    fontWeight: fontWeight.medium,
    overflowWrap: "anywhere",
  },
  line: { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
  role: { color: colors.textTertiary },
  end: {
    display: "flex",
    flexDirection: "column",
    flexShrink: 0,
    alignItems: "flex-end",
    gap: space.px2,
    fontVariantNumeric: "tabular-nums",
  },
  dead: { color: colors.problem },
  working: { color: colors.progress },
  detail: {
    paddingInlineStart: `calc(${space.s3} + ${size.avatarLarge} + ${space.s3})`,
    paddingInlineEnd: space.s3,
    paddingTop: space.s2,
    paddingBottom: space.s3,
  },
});
