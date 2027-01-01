import * as stylex from "@stylexjs/stylex";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { createContext, use } from "react";
import type { ReactNode } from "react";
import { cx } from "../cx";
import { colors, fonts, fontSize, fontWeight, lineHeight, space } from "../tokens.stylex";
import { ClampedText } from "./clamped-text";
import type { ClampedTextLabels } from "./clamped-text";
import { focusStyles } from "./focus";
import { touchTargetStyles } from "./touch-target";

export type BoardMeasure = "normal" | "wide";

const MeasureContext = createContext<BoardMeasure | null>(null);

export function BoardPosts({
  label,
  measure,
  children,
}: {
  label: string;
  measure?: BoardMeasure;
  children: ReactNode;
}) {
  return (
    <MeasureContext value={measure ?? null}>
      <ol
        aria-label={label}
        {...(measure === undefined ? {} : { "data-board-measure": measure })}
        {...stylex.props(styles.list)}
      >
        {children}
      </ol>
    </MeasureContext>
  );
}

function useMeasure() {
  const measure = use(MeasureContext);
  return measure === null ? null : measures[measure];
}

export interface BoardPostProps {
  seq: number;
  author: string;
  room: string;
  to?: string | null;
  replyTo?: string | null;
  time: ReactNode;
  labels: ClampedTextLabels;
  attachments?: { label: string; paths: ReadonlyArray<string> };
  onAuthor?: () => void;
  authorHref?: string;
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
  attachments,
  onAuthor,
  authorHref,
  children,
}: BoardPostProps) {
  const measure = useMeasure();
  return (
    <li data-post={seq} {...stylex.props(styles.post, measure)}>
      <div {...stylex.props(styles.head)}>
        {authorHref !== undefined ? (
          <a
            href={authorHref}
            className={cx(
              styles.author,
              styles.authorButton,
              focusStyles.ring,
              touchTargetStyles.coarse,
            )}
          >
            {author}
          </a>
        ) : onAuthor === undefined ? (
          <span {...stylex.props(styles.author)}>{author}</span>
        ) : (
          <SdkButton
            onClick={onAuthor}
            className={cx(
              styles.author,
              styles.authorButton,
              focusStyles.ring,
              touchTargetStyles.coarse,
            )}
          >
            {author}
          </SdkButton>
        )}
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
      {attachments === undefined || attachments.paths.length === 0 ? null : (
        <ul aria-label={attachments.label} {...stylex.props(styles.attachments)}>
          {attachments.paths.map((path) => (
            <li key={path}>{path}</li>
          ))}
        </ul>
      )}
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
  const measure = useMeasure();
  return (
    <li data-post={seq} data-board-event="" {...stylex.props(styles.event, measure)}>
      <span
        {...(measure !== null && typeof children === "string" ? { title: children } : {})}
        {...stylex.props(styles.eventText, measure !== null && styles.eventLine)}
      >
        {children}
      </span>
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
  eventText: { minWidth: 0, fontSize: fontSize.small, overflowWrap: "anywhere" },
  eventLine: { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
  authorButton: {
    padding: 0,
    borderWidth: 0,
    backgroundColor: "transparent",
    fontFamily: "inherit",
    lineHeight: "inherit",
    textAlign: "start",
    textDecorationLine: {
      default: "none",
      ":hover": { default: null, "@media (hover: hover)": "underline" },
    },
    cursor: "pointer",
  },
  attachments: {
    display: "flex",
    flexDirection: "column",
    gap: space.px2,
    margin: 0,
    padding: 0,
    color: colors.textTertiary,
    fontFamily: fonts.mono,
    fontSize: fontSize.small,
    listStyle: "none",
    overflowWrap: "anywhere",
  },
});

const measures = stylex.create({
  normal: { maxWidth: "72ch", fontSize: fontSize.ui },
  wide: { maxWidth: "80ch", fontSize: fontSize.ui },
});
