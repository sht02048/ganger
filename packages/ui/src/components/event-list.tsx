import * as stylex from "@stylexjs/stylex";
import {
  Ban,
  Check,
  CircleCheck,
  CircleStop,
  Clock,
  CornerDownRight,
  Ellipsis,
  GitMerge,
  GitPullRequest,
  MessageCircleQuestionMark,
  Pause,
  Play,
  Shield,
  Unplug,
  X,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { colors, fontSize, fontWeight, lineHeight, size, space } from "../tokens.stylex";
import { Button } from "./button";
import { FoldedList } from "./folded-list";
import type { FoldedListLabels } from "./folded-list";

export const EVENT_ICONS = [
  "assigned",
  "started",
  "question",
  "human-check",
  "permission",
  "answer",
  "denied",
  "pull-request",
  "succeeded",
  "failed",
  "stopped",
  "merged",
  "paused",
  "disconnected",
] as const;
export type EventIcon = (typeof EVENT_ICONS)[number];

export const EVENT_TONES = [
  "neutral",
  "progress",
  "answer",
  "check",
  "problem",
  "merged",
  "idle",
] as const;
export type EventTone = (typeof EVENT_TONES)[number];

const GLYPHS: Record<EventIcon, LucideIcon> = {
  assigned: Clock,
  started: Play,
  question: MessageCircleQuestionMark,
  "human-check": CircleCheck,
  permission: Shield,
  answer: CornerDownRight,
  denied: Ban,
  "pull-request": GitPullRequest,
  succeeded: Check,
  failed: X,
  stopped: CircleStop,
  merged: GitMerge,
  paused: Pause,
  disconnected: Unplug,
};

const GLYPH_PX = 14;
const GLYPH_STROKE = 1.75;

export interface EventEntry {
  id: string;
  icon: EventIcon;
  tone?: EventTone;
  title: ReactNode;
  time: ReactNode;
  body?: ReactNode;
  live?: boolean;
}

export interface EventListProps {
  events: ReadonlyArray<EventEntry>;
  labels: FoldedListLabels;
  limit?: number;
}

export function EventList({ events, labels, limit }: EventListProps) {
  return (
    <div data-event-list="" {...stylex.props(styles.root)}>
      <FoldedList
        items={events}
        itemKey={(event) => event.id}
        labels={labels}
        {...(limit === undefined ? {} : { limit })}
        renderItem={(event, { last }) => <EventItem event={event} last={last} />}
        renderGap={({ label, onExpand }) => (
          <li data-folded-gap="" {...stylex.props(styles.item, styles.gap)}>
            <span aria-hidden="true" {...stylex.props(styles.line, styles.lineDashed)} />
            <span aria-hidden="true" {...stylex.props(styles.marker, styles.gapMarker)}>
              <Ellipsis size={GLYPH_PX} strokeWidth={GLYPH_STROKE} />
            </span>
            <span {...stylex.props(styles.gapAction)}>
              <Button variant="ghost" compact onClick={onExpand}>
                {label}
              </Button>
            </span>
          </li>
        )}
        renderCollapse={({ label, onCollapse }) => (
          <span {...stylex.props(styles.collapse)}>
            <Button variant="ghost" compact onClick={onCollapse}>
              {label}
            </Button>
          </span>
        )}
      />
    </div>
  );
}

export function EventItem({ event, last }: { event: EventEntry; last: boolean }) {
  const Glyph = GLYPHS[event.icon];
  const tone = event.tone ?? "neutral";
  return (
    <li
      data-event={event.icon}
      {...(event.live === true ? { "data-event-live": "" } : {})}
      {...stylex.props(styles.item, last && styles.itemLast)}
    >
      {last ? null : <span aria-hidden="true" {...stylex.props(styles.line)} />}
      <span aria-hidden="true" data-event-tone={tone} {...stylex.props(styles.marker, tones[tone])}>
        <Glyph size={GLYPH_PX} strokeWidth={GLYPH_STROKE} />
      </span>
      <div {...stylex.props(styles.content)}>
        <div {...stylex.props(styles.head)}>
          <span {...stylex.props(styles.title)}>{event.title}</span>
          <span {...stylex.props(styles.time)}>{event.time}</span>
        </div>
        {event.body === undefined || event.body === null ? null : (
          <div {...stylex.props(styles.body)}>{event.body}</div>
        )}
      </div>
    </li>
  );
}

const tones = stylex.create({
  neutral: { color: colors.textSecondary },
  progress: { color: colors.progress },
  answer: { color: colors.answer },
  check: { color: colors.check },
  problem: { color: colors.problem },
  merged: { color: colors.merged },
  idle: { color: colors.idle },
});

const styles = stylex.create({
  root: { minWidth: 0 },
  item: {
    position: "relative",
    display: "grid",
    gridTemplateColumns: `${size.markerLarge} minmax(0, 1fr)`,
    columnGap: space.s3,
    paddingBottom: space.s4,
    minWidth: 0,
  },
  itemLast: { paddingBottom: 0 },
  line: {
    position: "absolute",
    top: size.markerLarge,
    bottom: 0,
    insetInlineStart: `calc(${size.markerLarge} / 2)`,
    width: 0,
    borderInlineStartWidth: 1,
    borderInlineStartStyle: "solid",
    borderInlineStartColor: colors.borderDefault,
  },
  lineDashed: { borderInlineStartStyle: "dashed", borderInlineStartColor: colors.borderStrong },
  marker: {
    display: "grid",
    placeItems: "center",
    width: size.markerLarge,
    height: size.markerLarge,
    borderRadius: "50%",
    backgroundColor: colors.bgRaised,
    boxShadow: "0 0 0 1px currentColor",
  },
  gap: { alignItems: "center" },
  gapMarker: {
    color: colors.textTertiary,
    backgroundColor: "transparent",
    boxShadow: `inset 0 0 0 1px ${colors.borderDefault}`,
  },
  gapAction: { display: "flex", minWidth: 0 },
  content: { display: "flex", flexDirection: "column", gap: space.px2, minWidth: 0 },
  head: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: space.s3,
    minHeight: size.markerLarge,
    minWidth: 0,
  },
  title: {
    minWidth: 0,
    color: colors.textPrimary,
    fontSize: fontSize.body,
    fontWeight: fontWeight.medium,
    lineHeight: lineHeight.snug,
    overflowWrap: "anywhere",
  },
  time: {
    flexShrink: 0,
    color: colors.textTertiary,
    fontSize: fontSize.small,
    fontVariantNumeric: "tabular-nums",
    whiteSpace: "nowrap",
  },
  body: {
    minWidth: 0,
    color: colors.textSecondary,
    fontSize: fontSize.ui,
    lineHeight: lineHeight.relaxed,
  },
  collapse: {
    display: "flex",
    paddingTop: space.s2,
    paddingInlineStart: `calc(${size.markerLarge} + ${space.s3})`,
  },
});
