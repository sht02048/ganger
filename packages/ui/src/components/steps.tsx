import * as stylex from "@stylexjs/stylex";
import type { ReactNode } from "react";
import {
  breakpoints,
  colors,
  fontSize,
  lineHeight,
  motion,
  radius,
  shadow,
  size,
  space,
} from "../tokens.stylex";
import { focusStyles } from "./focus";
import { CheckIcon } from "./icons";
import { textStyles } from "./text";
import { VisuallyHidden } from "./visually-hidden";

export type StepState = "todo" | "current" | "done";

export interface StepNavProps {
  label: string;
  title: ReactNode;
  children: ReactNode;
}

export function StepNav({ label, title, children }: StepNavProps) {
  return (
    <nav aria-label={label} {...stylex.props(styles.nav)}>
      <span {...stylex.props(textStyles("panel"), styles.navTitle)}>{title}</span>
      <ol {...stylex.props(styles.list)}>{children}</ol>
    </nav>
  );
}

export function StepActions({ start, children }: { start?: ReactNode; children: ReactNode }) {
  return (
    <div data-step-actions="" {...stylex.props(styles.stepActions)}>
      {start}
      <div {...stylex.props(styles.stepActionsEnd)}>{children}</div>
    </div>
  );
}

export interface StepNavItemProps {
  number: number;
  name: ReactNode;
  state: StepState;
  doneLabel: string;
  onSelect?: () => void;
}

export function StepNavItem({ number, name, state, doneLabel, onSelect }: StepNavItemProps) {
  const done = state === "done";
  const content = (
    <>
      <StepMarker state={state}>
        {done ? (
          <>
            <CheckIcon />
            <VisuallyHidden>{number}</VisuallyHidden>
          </>
        ) : (
          number
        )}
      </StepMarker>
      <span
        {...stylex.props(
          state !== "current" && styles.nameNarrowHidden,
          state !== "current" && onSelect !== undefined && styles.nameNarrowTip,
        )}
      >
        {name}
      </span>
      {done ? <VisuallyHidden>{doneLabel}</VisuallyHidden> : null}
    </>
  );
  return (
    <li>
      {onSelect === undefined ? (
        <span
          {...(state === "current" ? { "aria-current": "step" as const } : {})}
          {...stylex.props(styles.step, state === "current" && styles.current)}
        >
          {content}
        </span>
      ) : (
        <button
          type="button"
          onClick={onSelect}
          {...stylex.props(
            stylex.defaultMarker(),
            styles.step,
            styles.button,
            focusStyles.ring,
            done && styles.done,
          )}
        >
          {content}
        </button>
      )}
    </li>
  );
}

export type StepMarkerTone = StepState | "guide";

export function StepMarker({
  state,
  large,
  children,
}: {
  state: StepMarkerTone;
  large?: boolean;
  children: ReactNode;
}) {
  return (
    <span
      {...(state === "guide" ? { "aria-hidden": true } : {})}
      {...stylex.props(styles.marker, markerTones[state], large === true && styles.large)}
    >
      {children}
    </span>
  );
}

export function DoneMark() {
  return (
    <StepMarker state="done" large>
      <CheckIcon />
    </StepMarker>
  );
}

export function NumberedList({ items }: { items: ReadonlyArray<ReactNode> }) {
  return (
    <ol {...stylex.props(styles.numbered)}>
      {items.map((content, i) => (
        <li key={i} {...stylex.props(styles.numberedItem)}>
          <StepMarker state="guide">{i + 1}</StepMarker>
          <span {...stylex.props(styles.numberedBody)}>{content}</span>
        </li>
      ))}
    </ol>
  );
}

export function BulletList({
  items,
  tone = "secondary",
}: {
  items: ReadonlyArray<ReactNode>;
  tone?: "secondary" | "tertiary";
}) {
  return (
    <ul {...stylex.props(styles.bullets, tone === "tertiary" && styles.bulletsTertiary)}>
      {items.map((content, i) => (
        <li key={i}>{content}</li>
      ))}
    </ul>
  );
}

export function CheckTick({
  done,
  running,
  label,
}: {
  done: boolean;
  running?: boolean;
  label: string;
}) {
  const busy = !done && running === true;
  return (
    <span
      role="img"
      aria-label={label}
      {...stylex.props(done ? styles.tick : styles.tickEmpty, busy && styles.tickRunning)}
    >
      {done ? <CheckIcon /> : null}
    </span>
  );
}

export function Checklist({ label, children }: { label: string; children: ReactNode }) {
  return (
    <ul aria-label={label} {...stylex.props(styles.checklist)}>
      {children}
    </ul>
  );
}

export function ChecklistItem({
  done,
  running,
  label,
  children,
}: {
  done: boolean;
  running?: boolean;
  label: string;
  children: ReactNode;
}) {
  return (
    <li {...stylex.props(styles.checkItem)}>
      <CheckTick done={done} {...(running === undefined ? {} : { running })} label={label} />
      {children}
    </li>
  );
}

const spin = stylex.keyframes({ to: { transform: "rotate(360deg)" } });

const styles = stylex.create({
  stepActions: {
    position: "sticky",
    bottom: 0,
    zIndex: 1,
    display: "flex",
    alignItems: "center",
    gap: space.s3,
    paddingTop: space.s4,
    paddingBottom: `calc(${space.s4} + ${space.s10})`,
    backgroundColor: colors.bgCanvas,
  },
  stepActionsEnd: {
    display: "flex",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: space.s3,
    marginInlineStart: "auto",
  },
  nav: { display: "flex", flexDirection: "column", gap: space.s6 },
  navTitle: { display: { default: null, [breakpoints.stepsStacked]: "none" } },
  nameNarrowHidden: {
    position: { default: null, [breakpoints.stepsStacked]: "absolute" },
    width: { default: null, [breakpoints.stepsStacked]: 1 },
    height: { default: null, [breakpoints.stepsStacked]: 1 },
    overflow: { default: null, [breakpoints.stepsStacked]: "hidden" },
    clipPath: { default: null, [breakpoints.stepsStacked]: "inset(50%)" },
    whiteSpace: { default: null, [breakpoints.stepsStacked]: "nowrap" },
  },
  nameNarrowTip: {
    top: { default: null, [breakpoints.stepsStacked]: `calc(100% + ${space.s1})` },
    insetInlineStart: { default: null, [breakpoints.stepsStacked]: 0 },
    zIndex: { default: null, [breakpoints.stepsStacked]: 2 },
    width: {
      default: null,
      [breakpoints.stepsStacked]: {
        default: 1,
        [stylex.when.ancestor(":hover")]: "auto",
        [stylex.when.ancestor(":focus-visible")]: "auto",
      },
    },
    height: {
      default: null,
      [breakpoints.stepsStacked]: {
        default: 1,
        [stylex.when.ancestor(":hover")]: "auto",
        [stylex.when.ancestor(":focus-visible")]: "auto",
      },
    },
    clipPath: {
      default: null,
      [breakpoints.stepsStacked]: {
        default: "inset(50%)",
        [stylex.when.ancestor(":hover")]: "none",
        [stylex.when.ancestor(":focus-visible")]: "none",
      },
    },
    paddingBlock: { default: null, [breakpoints.stepsStacked]: space.s1 },
    paddingInline: { default: null, [breakpoints.stepsStacked]: space.s2 },
    borderRadius: { default: null, [breakpoints.stepsStacked]: radius.pill },
    backgroundColor: { default: null, [breakpoints.stepsStacked]: colors.bgRaised },
    boxShadow: { default: null, [breakpoints.stepsStacked]: shadow.popover },
    color: { default: null, [breakpoints.stepsStacked]: colors.textPrimary },
    fontSize: { default: null, [breakpoints.stepsStacked]: fontSize.small },
    pointerEvents: "none",
  },
  list: {
    display: "flex",
    flexDirection: { default: "column", [breakpoints.stepsStacked]: "row" },
    flexWrap: "wrap",
    gap: space.s1,
    margin: 0,
    padding: 0,
    listStyle: "none",
  },
  step: {
    display: "flex",
    alignItems: "center",
    gap: space.s3,
    width: { default: "100%", [breakpoints.stepsStacked]: "auto" },
    paddingBlock: space.s2,
    paddingInline: space.s3,
    borderRadius: radius.control,
    color: colors.textTertiary,
    fontSize: fontSize.body,
    boxSizing: "border-box",
  },
  button: {
    position: { default: null, [breakpoints.stepsStacked]: "relative" },
    borderWidth: 0,
    backgroundColor: {
      default: "transparent",
      ":hover": { default: null, "@media (hover: hover)": colors.bgHover },
    },
    font: "inherit",
    fontSize: fontSize.body,
    textAlign: "start",
    cursor: "pointer",
  },
  done: { color: colors.textSecondary },
  current: { backgroundColor: colors.bgCard, color: colors.textPrimary },
  marker: {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
    width: size.pill,
    height: size.pill,
    borderRadius: radius.full,
    fontSize: fontSize.label,
    fontVariantNumeric: "tabular-nums",
  },
  large: { width: size.markerLarge, height: size.markerLarge },
  numbered: {
    margin: 0,
    padding: 0,
    listStyle: "none",
    display: "flex",
    flexDirection: "column",
    gap: space.s3,
  },
  numberedItem: { display: "flex", gap: space.s3, alignItems: "flex-start" },
  numberedBody: {
    flexGrow: 1,
    minWidth: 0,
    color: colors.textSecondary,
    lineHeight: lineHeight.relaxed,
  },
  bullets: {
    margin: 0,
    paddingBlock: 0,
    paddingInlineEnd: 0,
    paddingInlineStart: space.s5,
    listStyleType: "disc",
    display: "flex",
    flexDirection: "column",
    gap: space.s1,
    color: colors.textSecondary,
    lineHeight: lineHeight.relaxed,
  },
  bulletsTertiary: { color: colors.textTertiary },
  checklist: {
    margin: 0,
    paddingBlock: 0,
    paddingInlineStart: space.s10,
    paddingInlineEnd: 0,
    listStyle: "none",
    display: "flex",
    flexDirection: "column",
    gap: space.s2,
    color: colors.textPrimary,
  },
  checkItem: { display: "flex", alignItems: "center", gap: space.s2, flexWrap: "wrap" },
  tick: {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
    width: size.tick,
    height: size.tick,
    color: colors.accentText,
  },
  tickEmpty: {
    display: "inline-block",
    flexShrink: 0,
    width: size.icon,
    height: size.icon,
    boxSizing: "border-box",
    borderWidth: 2,
    borderStyle: "solid",
    borderColor: colors.borderStrong,
    borderRadius: radius.full,
  },
  tickRunning: {
    borderColor: colors.accent,
    borderTopColor: {
      default: colors.accent,
      "@media (prefers-reduced-motion: no-preference)": "transparent",
    },
    backgroundColor: {
      default: colors.accent,
      "@media (prefers-reduced-motion: no-preference)": "transparent",
    },
    transform: { default: "scale(0.5)", "@media (prefers-reduced-motion: no-preference)": null },
    animationName: { default: "none", "@media (prefers-reduced-motion: no-preference)": spin },
    animationDuration: motion.durationSpin,
    animationTimingFunction: "linear",
    animationIterationCount: "infinite",
  },
});

const markerTones = stylex.create({
  todo: { backgroundColor: colors.bgControl, color: colors.textTertiary },
  current: { backgroundColor: colors.accent, color: colors.textOnAccent },
  done: { backgroundColor: colors.accentSoft, color: colors.accentText },
  guide: { backgroundColor: colors.accentSoft, color: colors.accentText },
});
