import * as stylex from "@stylexjs/stylex";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { createContext, use } from "react";
import type { ReactNode } from "react";
import { cx } from "../cx";
import { colors, fonts, fontSize, fontWeight, lineHeight, size, space } from "../tokens.stylex";
import { AgentAvatar } from "./agent-avatar";
import type { AgentRowState } from "./agent-avatar";
import { ClampedText } from "./clamped-text";
import type { ClampedTextLabels } from "./clamped-text";
import { focusStyles } from "./focus";
import { CloseIcon, InfoIcon, JoinedIcon, LeftIcon } from "./icons";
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
  authorState?: AgentRowState | undefined;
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
  authorState,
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
      <AgentAvatar
        name={author}
        state={authorState === undefined ? undefined : { value: authorState }}
      />
      <div {...stylex.props(styles.content)}>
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
      </div>
    </li>
  );
}

export const BOARD_EVENT_KINDS = ["joined", "left", "dead", "note"] as const;

export type BoardEventKind = (typeof BOARD_EVENT_KINDS)[number];

const EVENT_ICONS: Record<BoardEventKind, ReactNode> = {
  joined: <JoinedIcon />,
  left: <LeftIcon />,
  dead: <CloseIcon />,
  note: <InfoIcon />,
};

export function BoardEvent({
  seq,
  kind,
  time,
  detail,
  children,
}: {
  seq: number;
  kind: BoardEventKind;
  time: ReactNode;
  detail?: string | undefined;
  children: string;
}) {
  const measure = useMeasure();
  return (
    <li
      data-post={seq}
      data-board-event={kind}
      {...stylex.props(styles.event, kind === "dead" && styles.eventDead, measure)}
    >
      <span {...stylex.props(styles.eventIcon)}>{EVENT_ICONS[kind]}</span>
      <span {...stylex.props(styles.eventText)}>
        <span
          {...(kind === "note" ? {} : { title: children })}
          {...stylex.props(styles.eventLine, kind === "note" && styles.eventNote)}
        >
          {children}
        </span>
        {detail === undefined ? null : (
          <span title={detail} {...stylex.props(styles.eventLine, styles.eventDetail)}>
            {detail}
          </span>
        )}
      </span>
      <span {...stylex.props(styles.time, kind === "dead" && styles.eventDead)}>{time}</span>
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
  post: { display: "flex", alignItems: "flex-start", gap: space.s3, minWidth: 0 },
  content: {
    display: "flex",
    flexDirection: "column",
    flexGrow: 1,
    gap: space.px2,
    minWidth: 0,
  },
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
    alignItems: "flex-start",
    gap: space.s3,
    minWidth: 0,
    color: colors.textTertiary,
    fontSize: fontSize.small,
    lineHeight: lineHeight.normal,
  },
  eventDead: { color: colors.problem },
  eventIcon: {
    display: "flex",
    flexShrink: 0,
    alignItems: "center",
    justifyContent: "center",
    width: size.avatar,
    height: `calc(${fontSize.ui} * ${lineHeight.normal})`,
  },
  eventText: { display: "flex", flexDirection: "column", flexGrow: 1, minWidth: 0 },
  eventLine: {
    overflow: "hidden",
    fontSize: fontSize.ui,
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  eventNote: { overflow: "visible", overflowWrap: "anywhere", whiteSpace: "normal" },
  eventDetail: { fontSize: fontSize.small },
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
  normal: { maxWidth: `calc(72ch + ${size.avatar} + ${space.s3})`, fontSize: fontSize.ui },
  wide: { maxWidth: `calc(80ch + ${size.avatar} + ${space.s3})`, fontSize: fontSize.ui },
});
