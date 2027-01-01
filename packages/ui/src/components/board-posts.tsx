import * as stylex from "@stylexjs/stylex";
import type { ReactNode } from "react";
import { colors, fontSize, fontWeight, lineHeight, space } from "../tokens.stylex";
import { ClampedText } from "./clamped-text";
import type { ClampedTextLabels } from "./clamped-text";

export function BoardPosts({ label, children }: { label: string; children: ReactNode }) {
  return (
    <ol aria-label={label} {...stylex.props(styles.list)}>
      {children}
    </ol>
  );
}

export interface BoardPostProps {
  seq: number;
  author: string;
  room: string;
  to?: string | null;
  replyTo?: string | null;
  time: ReactNode;
  labels: ClampedTextLabels;
  children: string;
}

export function BoardPost({
  seq,
  author,
  room,
  to,
  replyTo,
  time,
  labels,
  children,
}: BoardPostProps) {
  return (
    <li data-post={seq} {...stylex.props(styles.post)}>
      <div {...stylex.props(styles.head)}>
        <span {...stylex.props(styles.author)}>{author}</span>
        {to == null ? null : <span {...stylex.props(styles.part)}>{to}</span>}
        <span {...stylex.props(styles.part)}>{room}</span>
        <span {...stylex.props(styles.time)}>{time}</span>
      </div>
      {replyTo == null ? null : <div {...stylex.props(styles.reply)}>{replyTo}</div>}
      <div {...stylex.props(styles.body)}>
        <ClampedText labels={labels} lines={6}>
          {children}
        </ClampedText>
      </div>
    </li>
  );
}

export function BoardEvent({
  seq,
  time,
  children,
}: {
  seq: number;
  time: ReactNode;
  children: ReactNode;
}) {
  return (
    <li data-post={seq} data-board-event="" {...stylex.props(styles.event)}>
      <span {...stylex.props(styles.eventText)}>{children}</span>
      <span {...stylex.props(styles.time)}>{time}</span>
    </li>
  );
}

const styles = stylex.create({
  list: {
    display: "flex",
    flexDirection: "column",
    gap: space.s4,
    minWidth: 0,
    margin: 0,
    padding: 0,
    listStyle: "none",
  },
  post: { display: "flex", flexDirection: "column", gap: space.px2, minWidth: 0 },
  head: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "baseline",
    columnGap: space.s2,
    minWidth: 0,
    color: colors.textTertiary,
    fontSize: fontSize.small,
    lineHeight: lineHeight.normal,
  },
  author: {
    color: colors.textPrimary,
    fontSize: fontSize.ui,
    fontWeight: fontWeight.semibold,
    overflowWrap: "anywhere",
  },
  part: { minWidth: 0, overflowWrap: "anywhere" },
  time: {
    flexShrink: 0,
    marginInlineStart: "auto",
    color: colors.textTertiary,
    fontSize: fontSize.small,
    fontVariantNumeric: "tabular-nums",
    whiteSpace: "nowrap",
  },
  reply: {
    overflow: "hidden",
    paddingInlineStart: space.s2,
    borderInlineStartWidth: 2,
    borderInlineStartStyle: "solid",
    borderInlineStartColor: colors.borderDefault,
    color: colors.textTertiary,
    fontSize: fontSize.small,
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  body: {
    minWidth: 0,
    color: colors.textSecondary,
    fontSize: fontSize.ui,
    lineHeight: lineHeight.relaxed,
  },
  event: {
    display: "flex",
    alignItems: "baseline",
    gap: space.s2,
    minWidth: 0,
    color: colors.textTertiary,
    fontSize: fontSize.small,
    lineHeight: lineHeight.normal,
  },
  eventText: { minWidth: 0, overflowWrap: "anywhere" },
});
