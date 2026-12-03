import * as stylex from "@stylexjs/stylex";
import type { ReactNode } from "react";
import { Button } from "./button";
import { focusStyles } from "./focus";
import { CloseIcon, ExternalIcon } from "./icons";
import { colors, fontSize, fontWeight, radius, space } from "../tokens.stylex";

export interface ChipProps {
  children: ReactNode;
  strong?: boolean;
  tone?: "accent";
  wrapText?: boolean;
}

export function Chip({ children, strong, tone, wrapText }: ChipProps) {
  return (
    <span
      {...stylex.props(
        styles.chip,
        strong === true && styles.strong,
        tone === "accent" && styles.accent,
        wrapText === true && styles.wrapText,
      )}
    >
      {children}
    </span>
  );
}

export interface LinkChipProps {
  href: string;
  title?: string;
  children: ReactNode;
}

export function LinkChip({ href, title, children }: LinkChipProps) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      {...(title === undefined ? {} : { title })}
      {...stylex.props(focusStyles.ring, styles.chip, styles.wrapText, styles.link)}
    >
      <span {...stylex.props(styles.linkText)}>{children}</span>
      <span aria-hidden="true" {...stylex.props(styles.linkIcon)}>
        <ExternalIcon />
      </span>
    </a>
  );
}

export interface RemovableChipProps {
  children: ReactNode;
  removeLabel: string;
  onRemove: () => void;
}

export function RemovableChip({ children, removeLabel, onRemove }: RemovableChipProps) {
  return (
    <Button aria-label={removeLabel} onClick={onRemove}>
      {children}
      <CloseIcon />
    </Button>
  );
}

const styles = stylex.create({
  chip: {
    flexShrink: 0,
    paddingInline: space.px6,
    borderRadius: radius.pill,
    backgroundColor: colors.bgControl,
    color: colors.textSecondary,
    fontSize: fontSize.small,
    fontWeight: fontWeight.medium,
  },
  strong: { color: colors.textPrimary },
  accent: { backgroundColor: colors.accentSoft, color: colors.accentText },
  wrapText: { flexShrink: 1, minWidth: 0, maxWidth: "100%", overflowWrap: "anywhere" },
  link: {
    display: "inline-flex",
    alignItems: "center",
    gap: space.s1,
    borderRadius: radius.pill,
    backgroundColor: {
      default: colors.bgControl,
      ":hover": { default: null, "@media (hover: hover)": colors.bgControlHover },
    },
    textDecoration: "none",
  },
  linkText: { minWidth: 0 },
  linkIcon: { display: "inline-flex", flexShrink: 0, color: colors.textTertiary },
});
