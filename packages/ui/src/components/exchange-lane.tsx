import * as stylex from "@stylexjs/stylex";
import type { ReactNode, Ref } from "react";
import {
  breakpoints,
  colors,
  fontSize,
  fontWeight,
  lineHeight,
  radius,
  size,
  space,
} from "../tokens.stylex";
import type { EventTone } from "./event-list";
import { CheckIcon } from "./icons";
import { VisuallyHidden } from "./visually-hidden";

export const LANE_SIDES = ["agent", "operator"] as const;
export type LaneSide = (typeof LANE_SIDES)[number];

export type LaneRowElement = "li" | "div";

export interface ExchangeLaneProps {
  label: string;
  agentLabel: ReactNode;
  operatorLabel: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
}

export function ExchangeLane({
  label,
  agentLabel,
  operatorLabel,
  children,
  footer,
}: ExchangeLaneProps) {
  return (
    <div data-exchange-lane="" {...stylex.props(styles.root)}>
      <div aria-hidden="true" {...stylex.props(styles.row, styles.heads)}>
        <span {...stylex.props(styles.head, styles.agentHead)}>{agentLabel}</span>
        <span />
        <span {...stylex.props(styles.head)}>{operatorLabel}</span>
      </div>
      <ol aria-label={label} {...stylex.props(styles.list)}>
        {children}
      </ol>
      {footer === undefined || footer === null ? null : (
        <div data-lane-footer="" {...stylex.props(styles.row, styles.footer)}>
          <div {...stylex.props(styles.slot, styles.operatorColumn, styles.footerSlot)}>
            {footer}
          </div>
        </div>
      )}
    </div>
  );
}

function Axis({ dot }: { dot: "agent" | "operator" | EventTone | "none" | "gap" }) {
  return (
    <span aria-hidden="true" {...stylex.props(styles.axis)}>
      <span {...stylex.props(styles.axisLine, dot === "gap" && styles.axisLineDashed)} />
      {dot === "none" || dot === "gap" ? null : (
        <span data-lane-dot={dot} {...stylex.props(styles.dot, dotTones[dot])} />
      )}
    </span>
  );
}

export interface LaneCardProps {
  as?: LaneRowElement;
  side: LaneSide;
  title: ReactNode;
  time: ReactNode;
  meta?: ReactNode;
  children?: ReactNode;
}

export function LaneCard({ as: Row = "li", side, title, time, meta, children }: LaneCardProps) {
  return (
    <Row data-lane-side={side} {...stylex.props(styles.row, styles.item)}>
      <Axis dot={side} />
      <div
        data-lane-card={side}
        {...stylex.props(
          styles.card,
          side === "agent" ? styles.agentCard : styles.operatorCard,
          side === "agent" ? styles.agentColumn : styles.operatorColumn,
        )}
      >
        <div {...stylex.props(styles.cardHead)}>
          <span {...stylex.props(styles.title)}>{title}</span>
          <span {...stylex.props(styles.time)}>
            {time}
            {meta === undefined || meta === null ? null : <> · {meta}</>}
          </span>
        </div>
        {children === undefined || children === null ? null : (
          <div {...stylex.props(styles.body)}>{children}</div>
        )}
      </div>
    </Row>
  );
}

export interface LaneAxisEventProps {
  as?: LaneRowElement;
  title: ReactNode;
  time: ReactNode;
  detail?: ReactNode;
  tone?: EventTone;
  children?: ReactNode;
}

export function LaneAxisEvent({
  as: Row = "li",
  title,
  time,
  detail,
  tone = "neutral",
  children,
}: LaneAxisEventProps) {
  return (
    <Row data-lane-side="axis" {...stylex.props(styles.row, styles.item)}>
      <Axis dot={tone} />
      <div {...stylex.props(styles.axisEvent)}>
        <span {...stylex.props(styles.axisText)}>
          <span data-lane-tone={tone} {...stylex.props(styles.axisTitle, titleTones[tone])}>
            {title}
          </span>
          {detail === undefined || detail === null ? null : (
            <span {...stylex.props(styles.axisDetail)}> {detail}</span>
          )}
          <span {...stylex.props(styles.axisDetail)}> · {time}</span>
        </span>
        {children === undefined || children === null ? null : (
          <div {...stylex.props(styles.axisChildren)}>{children}</div>
        )}
      </div>
    </Row>
  );
}

export function LaneQuote({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <figure data-lane-quote="" {...stylex.props(styles.quote)}>
      <figcaption {...stylex.props(styles.quoteLabel)}>{label}</figcaption>
      <blockquote {...stylex.props(styles.quoteText)}>{children}</blockquote>
    </figure>
  );
}

export interface LaneChoicesProps {
  label: string;
  choices: ReadonlyArray<string>;
  chosen: string | null;
  chosenLabel: string;
}

export function LaneChoices({ label, choices, chosen, chosenLabel }: LaneChoicesProps) {
  return (
    <ul aria-label={label} {...stylex.props(styles.choices)}>
      {choices.map((choice, index) => {
        const picked = choice === chosen;
        return (
          <li
            key={`${index}:${choice}`}
            {...(picked ? { "data-lane-chosen": "" } : {})}
            {...stylex.props(styles.choice, picked && styles.choicePicked)}
          >
            {picked ? (
              <span aria-hidden="true" {...stylex.props(styles.choiceMark)}>
                <CheckIcon />
              </span>
            ) : null}
            <span>{choice}</span>
            {picked ? <VisuallyHidden>{` · ${chosenLabel}`}</VisuallyHidden> : null}
          </li>
        );
      })}
    </ul>
  );
}

export interface LaneGapProps {
  as?: LaneRowElement;
  children: ReactNode;
}

export function LaneGap({ as: Row = "li", children }: LaneGapProps) {
  return (
    <Row data-lane-gap="" {...stylex.props(styles.row, styles.gapRow)}>
      <Axis dot="gap" />
      <span {...stylex.props(styles.gapLabel)}>{children}</span>
    </Row>
  );
}

export interface LaneDividerProps {
  as?: LaneRowElement;
  labelRef?: Ref<HTMLSpanElement>;
  children: ReactNode;
}

export function LaneDivider({ as: Row = "li", labelRef, children }: LaneDividerProps) {
  return (
    <Row data-lane-divider="" {...stylex.props(styles.dividerRow)}>
      <span aria-hidden="true" {...stylex.props(styles.dividerLine)} />
      <span
        {...(labelRef === undefined ? {} : { ref: labelRef, tabIndex: -1 })}
        {...stylex.props(styles.dividerLabel)}
      >
        {children}
      </span>
      <span aria-hidden="true" {...stylex.props(styles.dividerLine)} />
    </Row>
  );
}

export interface LaneSlotProps {
  as?: LaneRowElement;
  side: LaneSide;
  children: ReactNode;
}

export function LaneSlot({ as: Row = "li", side, children }: LaneSlotProps) {
  return (
    <Row data-lane-slot={side} {...stylex.props(styles.row, styles.item)}>
      <Axis dot="none" />
      <div
        {...stylex.props(
          styles.slot,
          side === "agent" ? styles.agentColumn : styles.operatorColumn,
        )}
      >
        {children}
      </div>
    </Row>
  );
}

const dotTones = stylex.create({
  agent: { backgroundColor: colors.laneDotAgent },
  operator: { backgroundColor: colors.laneDotOperator },
  neutral: { backgroundColor: colors.borderStrong },
  progress: { backgroundColor: colors.progress },
  answer: { backgroundColor: colors.answer },
  check: { backgroundColor: colors.check },
  problem: { backgroundColor: colors.problem },
  merged: { backgroundColor: colors.merged },
  idle: { backgroundColor: colors.idle },
});

const titleTones = stylex.create({
  neutral: { color: colors.textSecondary },
  progress: { color: colors.textSecondary },
  answer: { color: colors.textSecondary },
  check: { color: colors.textSecondary },
  problem: { color: colors.problem },
  merged: { color: colors.merged },
  idle: { color: colors.textSecondary },
});

const STACKED = breakpoints.detailStacked;

const styles = stylex.create({
  root: { display: "flex", flexDirection: "column", minWidth: 0 },
  row: {
    display: "grid",
    gridTemplateColumns: {
      default: `minmax(0, 1fr) ${size.laneAxis} minmax(0, 1fr)`,
      [STACKED]: `${size.laneAxis} minmax(0, 1fr)`,
    },
    columnGap: { default: space.s3, [STACKED]: space.s2 },
    minWidth: 0,
  },
  heads: {
    display: { default: "grid", [STACKED]: "none" },
    paddingBottom: space.s2,
    color: colors.textTertiary,
    fontSize: fontSize.small,
  },
  head: { minWidth: 0, overflowWrap: "anywhere" },
  agentHead: { textAlign: "end" },
  footer: { paddingTop: space.s3 },
  footerSlot: { maxWidth: "none" },
  list: { display: "flex", flexDirection: "column", margin: 0, padding: 0, listStyle: "none" },
  item: { position: "relative", paddingBlock: space.px6 },
  axis: {
    position: "relative",
    gridColumn: { default: "2", [STACKED]: "1" },
    gridRow: "1",
    display: "flex",
    justifyContent: "center",
    alignSelf: "stretch",
    minHeight: space.s4,
  },
  axisLine: {
    position: "absolute",
    top: `calc(${space.px6} * -1)`,
    bottom: `calc(${space.px6} * -1)`,
    width: 0,
    borderInlineStartWidth: 1,
    borderInlineStartStyle: "solid",
    borderInlineStartColor: colors.borderDefault,
  },
  axisLineDashed: {
    top: 0,
    bottom: 0,
    borderInlineStartStyle: "dashed",
    borderInlineStartColor: colors.borderStrong,
  },
  dot: {
    position: "relative",
    marginTop: space.s4,
    width: size.laneDot,
    height: size.laneDot,
    borderRadius: "50%",
  },
  agentColumn: {
    gridColumn: { default: "1", [STACKED]: "2" },
    gridRow: "1",
    justifySelf: { default: "end", [STACKED]: "stretch" },
  },
  operatorColumn: {
    gridColumn: { default: "3", [STACKED]: "2" },
    gridRow: "1",
    justifySelf: { default: "start", [STACKED]: "stretch" },
  },
  card: {
    display: "flex",
    flexDirection: "column",
    gap: space.s1,
    width: "100%",
    maxWidth: { default: size.laneCardMaxWidth, [STACKED]: "none" },
    minWidth: 0,
    paddingBlock: space.s3,
    paddingInline: space.s4,
    borderRadius: radius.card,
    fontSize: fontSize.body,
    lineHeight: lineHeight.relaxed,
  },
  agentCard: {
    backgroundColor: colors.bgCard,
    boxShadow: `0 0 0 1px ${colors.borderSubtle}`,
  },
  operatorCard: {
    backgroundColor: colors.bgRaised,
    boxShadow: {
      default: `0 0 0 1px ${colors.borderSubtle}`,
      [STACKED]: `inset 3px 0 0 ${colors.accent}`,
    },
  },
  cardHead: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "baseline",
    columnGap: space.s2,
    rowGap: space.px2,
    minWidth: 0,
  },
  title: {
    minWidth: 0,
    color: colors.textPrimary,
    fontSize: fontSize.ui,
    fontWeight: fontWeight.medium,
    overflowWrap: "anywhere",
  },
  time: {
    color: colors.textTertiary,
    fontSize: fontSize.small,
    fontVariantNumeric: "tabular-nums",
  },
  body: {
    display: "flex",
    flexDirection: "column",
    gap: space.s2,
    minWidth: 0,
    color: colors.textPrimary,
    overflowWrap: "anywhere",
  },
  axisEvent: {
    gridColumn: { default: "1 / -1", [STACKED]: "2" },
    gridRow: "1",
    display: "flex",
    flexDirection: "column",
    alignItems: { default: "center", [STACKED]: "flex-start" },
    gap: space.s2,
    minWidth: 0,
    paddingTop: space.s2,
  },
  axisText: {
    position: "relative",
    maxWidth: "100%",
    paddingInline: { default: space.s3, [STACKED]: 0 },
    backgroundColor: { default: colors.bgCanvas, [STACKED]: "transparent" },
    fontSize: fontSize.ui,
    textAlign: { default: "center", [STACKED]: "start" },
    overflowWrap: "anywhere",
  },
  axisTitle: { fontWeight: fontWeight.medium },
  axisDetail: { color: colors.textTertiary, fontVariantNumeric: "tabular-nums" },
  axisChildren: {
    position: "relative",
    display: "flex",
    justifyContent: { default: "center", [STACKED]: "flex-start" },
    width: "100%",
    minWidth: 0,
  },
  quote: {
    display: "flex",
    flexDirection: "column",
    gap: space.px2,
    maxWidth: { default: size.laneCardMaxWidth, [STACKED]: "100%" },
    minWidth: 0,
    margin: 0,
    paddingBlock: space.s2,
    paddingInline: space.s3,
    borderRadius: radius.card,
    backgroundColor: colors.bgCanvas,
    boxShadow: `inset 0 0 0 1px ${colors.borderSubtle}`,
  },
  quoteLabel: { color: colors.textTertiary, fontSize: fontSize.small },
  quoteText: {
    margin: 0,
    color: colors.textSecondary,
    fontSize: fontSize.ui,
    lineHeight: lineHeight.relaxed,
    overflowWrap: "anywhere",
    whiteSpace: "pre-wrap",
  },
  choices: {
    display: "flex",
    flexWrap: "wrap",
    gap: space.px6,
    margin: 0,
    padding: 0,
    listStyle: "none",
  },
  choice: {
    display: "inline-flex",
    alignItems: "center",
    gap: space.s1,
    minWidth: 0,
    paddingBlock: space.px2,
    paddingInline: space.s2,
    borderRadius: radius.pill,
    boxShadow: `inset 0 0 0 1px ${colors.borderDefault}`,
    color: colors.textTertiary,
    fontSize: fontSize.small,
    overflowWrap: "anywhere",
  },
  choicePicked: {
    color: colors.textPrimary,
    backgroundColor: colors.bgRaised,
    boxShadow: `inset 0 0 0 1px ${colors.borderStrong}`,
    fontWeight: fontWeight.medium,
  },
  choiceMark: { display: "inline-flex", color: colors.textPrimary },
  gapRow: { position: "relative", minHeight: size.laneGap, alignItems: "center" },
  gapLabel: {
    position: "relative",
    gridColumn: { default: "1 / -1", [STACKED]: "2" },
    gridRow: "1",
    justifySelf: { default: "center", [STACKED]: "start" },
    paddingInline: { default: space.s2, [STACKED]: 0 },
    backgroundColor: { default: colors.bgCanvas, [STACKED]: "transparent" },
    color: colors.textTertiary,
    fontSize: fontSize.small,
    fontVariantNumeric: "tabular-nums",
    whiteSpace: "nowrap",
  },
  dividerRow: {
    display: "flex",
    alignItems: "center",
    gap: space.s3,
    minWidth: 0,
    paddingTop: space.s4,
    paddingBottom: space.s1,
  },
  dividerLine: {
    flexGrow: 1,
    height: 0,
    borderTopWidth: 1,
    borderTopStyle: "solid",
    borderTopColor: colors.borderSubtle,
  },
  dividerLabel: {
    flexShrink: 0,
    color: colors.textTertiary,
    fontSize: fontSize.small,
    fontVariantNumeric: "tabular-nums",
    whiteSpace: "nowrap",
    scrollMarginTop: space.s6,
  },
  slot: {
    display: "flex",
    flexDirection: "column",
    gap: space.s3,
    width: "100%",
    maxWidth: { default: size.laneCardMaxWidth, [STACKED]: "none" },
    minWidth: 0,
  },
});
