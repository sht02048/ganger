import * as stylex from "@stylexjs/stylex";
import { ArrowDown, ArrowRightLeft, X } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { textStyles } from "./text";
import { VisuallyHidden } from "./visually-hidden";
import { colors, radius, size, space } from "../tokens.stylex";

export type PrChipKind = "ci-failed" | "conflict" | "behind";

const ICONS: Record<PrChipKind, LucideIcon> = {
  "ci-failed": X,
  conflict: ArrowRightLeft,
  behind: ArrowDown,
};

export interface PrChipProps {
  kind: PrChipKind;
  children: ReactNode;
}

export function PrChip({ kind, children }: PrChipProps) {
  const Icon = ICONS[kind];
  return (
    <span
      data-pr-chip={kind}
      {...stylex.props(
        textStyles("meta"),
        styles.chip,
        kind === "behind" ? styles.neutral : styles.problem,
      )}
    >
      <Icon aria-hidden="true" size={10} strokeWidth={3} {...stylex.props(styles.icon)} />
      {children}
    </span>
  );
}

export interface PrChipMoreProps {
  children: ReactNode;
  hiddenLabel: string;
}

export function PrChipMore({ children, hiddenLabel }: PrChipMoreProps) {
  return (
    <span data-pr-chip="more" {...stylex.props(textStyles("meta"), styles.chip, styles.neutral)}>
      <span aria-hidden="true">{children}</span>
      <VisuallyHidden>{hiddenLabel}</VisuallyHidden>
    </span>
  );
}

const styles = stylex.create({
  chip: {
    position: "relative",
    display: "inline-flex",
    alignItems: "center",
    gap: space.px6,
    minHeight: size.pill,
    paddingInline: space.px6,
    borderRadius: radius.pill,
    fontVariantNumeric: "tabular-nums",
    whiteSpace: "nowrap",
  },
  icon: { flexShrink: 0 },
  problem: { backgroundColor: colors.problemSoft, color: colors.problem },
  neutral: { backgroundColor: colors.bgControl, color: colors.textSecondary },
});
