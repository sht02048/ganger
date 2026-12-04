import * as stylex from "@stylexjs/stylex";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { useId, useState } from "react";
import type { ReactNode } from "react";
import { cx } from "../cx";
import { colors, fontSize, motion, radius, size, space } from "../tokens.stylex";
import { focusStyles } from "./focus";
import { ChevronDownIcon } from "./icons";

export interface ClampedTextLabels {
  expand: string;
  collapse: string;
}

export interface ClampedTextProps {
  children: ReactNode;
  more?: ReactNode;
  expandable: boolean;
  labels: ClampedTextLabels;
}

export const CLAMPED_TEXT_LINES = 2;

export function ClampedText({ children, more, expandable, labels }: ClampedTextProps) {
  const [open, setOpen] = useState(false);
  const moreId = useId();
  const shown = open || !expandable;
  return (
    <div data-clamped-text={shown ? "open" : "closed"} {...stylex.props(styles.root)}>
      <div {...stylex.props(styles.text, !shown && styles.clamped)}>{children}</div>
      {shown && more !== undefined && more !== null ? (
        <div id={moreId} {...stylex.props(styles.more)}>
          {more}
        </div>
      ) : null}
      {expandable ? (
        <SdkButton
          aria-expanded={open}
          {...(open ? { "aria-controls": moreId } : {})}
          onClick={() => setOpen((value) => !value)}
          className={cx(styles.toggle, focusStyles.ring)}
        >
          {open ? labels.collapse : labels.expand}
          <span {...stylex.props(styles.chevron, open && styles.chevronOpen)}>
            <ChevronDownIcon />
          </span>
        </SdkButton>
      ) : null}
    </div>
  );
}

const styles = stylex.create({
  root: { display: "flex", flexDirection: "column", alignItems: "flex-start", minWidth: 0 },
  text: {
    width: "100%",
    minWidth: 0,
    whiteSpace: "pre-line",
    overflowWrap: "anywhere",
  },
  clamped: {
    display: "-webkit-box",
    overflow: "hidden",
    WebkitBoxOrient: "vertical",
    WebkitLineClamp: CLAMPED_TEXT_LINES,
  },
  more: { width: "100%", minWidth: 0, paddingTop: space.s2 },
  toggle: {
    display: "inline-flex",
    alignItems: "center",
    gap: space.s1,
    minHeight: size.controlCompact,
    marginTop: space.px2,
    padding: 0,
    borderWidth: 0,
    borderRadius: radius.pill,
    backgroundColor: "transparent",
    color: { default: colors.textTertiary, ":hover": colors.textPrimary },
    font: "inherit",
    fontSize: fontSize.small,
    cursor: "pointer",
  },
  chevron: {
    display: "inline-flex",
    transitionProperty: "transform",
    transitionDuration: motion.durationFast,
    transitionTimingFunction: motion.easeOut,
  },
  chevronOpen: { transform: "rotate(180deg)" },
});
