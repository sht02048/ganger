import * as stylex from "@stylexjs/stylex";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { useEffect, useId, useRef, useState } from "react";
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
  labels: ClampedTextLabels;
}

export const CLAMPED_TEXT_LINES = 2;

function useOverflow(open: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  const [overflow, setOverflow] = useState(false);
  useEffect(() => {
    const element = ref.current;
    if (element === null || open) return undefined;
    const measure = () => setOverflow(element.scrollHeight > element.clientHeight + 1);
    measure();
    if (typeof ResizeObserver === "undefined") return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [open]);
  return { ref, overflow };
}

export function ClampedText({ children, more, labels }: ClampedTextProps) {
  const [open, setOpen] = useState(false);
  const moreId = useId();
  const { ref, overflow } = useOverflow(open);
  const hasMore = more !== undefined && more !== null;
  const expandable = hasMore || overflow || open;
  return (
    <div data-clamped-text={open ? "open" : "closed"} {...stylex.props(styles.root)}>
      <div ref={ref} {...stylex.props(styles.text, !open && styles.clamped)}>
        {children}
      </div>
      {open && hasMore ? (
        <div id={moreId} {...stylex.props(styles.more)}>
          {more}
        </div>
      ) : null}
      {expandable ? (
        <SdkButton
          aria-expanded={open}
          {...(open && hasMore ? { "aria-controls": moreId } : {})}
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
