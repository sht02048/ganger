import * as stylex from "@stylexjs/stylex";
import type { KeyboardEvent, MouseEventHandler, ReactNode, Ref, SyntheticEvent } from "react";
import type { StyleArg } from "../cx";
import { colors, fontWeight, size, space } from "../tokens.stylex";
import { focusStyles } from "./focus";
import { useRowControlTabIndex } from "./row-controls";

export type LinkTone = "accent" | "quiet" | "action" | "plain" | "row";

export function linkStyles(tone: LinkTone = "accent"): ReadonlyArray<StyleArg> {
  return [styles.base, styles[tone], tone === "row" ? focusStyles.ringInset : focusStyles.ring];
}

export interface TextLinkProps {
  href: string;
  tone?: LinkTone;
  external?: boolean;
  onClick?: MouseEventHandler<HTMLAnchorElement>;
  ref?: Ref<HTMLAnchorElement>;
  standalone?: boolean;
  children: ReactNode;
}

export function TextLink({
  href,
  tone,
  external,
  onClick,
  ref,
  standalone = false,
  children,
}: TextLinkProps) {
  return (
    <a
      {...(ref === undefined ? {} : { ref })}
      href={href}
      {...(external === true ? { target: "_blank", rel: "noreferrer" } : {})}
      {...(onClick === undefined ? {} : { onClick })}
      {...(standalone ? { "data-standalone": "" } : {})}
      {...stylex.props(standalone && styles.standalone, linkStyles(tone))}
    >
      {children}
    </a>
  );
}

const ROW_KEYS = new Set([
  "Enter",
  " ",
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "Home",
  "End",
]);

function keepFromRow(event: SyntheticEvent) {
  event.stopPropagation();
}

function keepKeyFromRow(event: KeyboardEvent<HTMLAnchorElement>) {
  const movesOrActivatesRow = ROW_KEYS.has(event.key);
  const leavesLink = event.key === "Tab" || event.key === "Escape";
  const isShortcut = event.metaKey || event.ctrlKey || event.altKey;
  if (movesOrActivatesRow || !(leavesLink || isShortcut)) event.stopPropagation();
}

export function RowLink({ href, children }: { href: string; children: ReactNode }) {
  const rowControl = useRowControlTabIndex();
  return (
    <a
      href={href}
      {...rowControl}
      target="_blank"
      rel="noreferrer"
      onClick={keepFromRow}
      onDoubleClick={keepFromRow}
      onKeyDown={keepKeyFromRow}
      {...stylex.props(linkStyles("row"))}
    >
      {children}
    </a>
  );
}

const styles = stylex.create({
  base: { textUnderlineOffset: 3 },
  standalone: {
    display: "inline-flex",
    alignItems: "center",
    alignSelf: "flex-start",
    maxWidth: "100%",
    minHeight: size.linkTarget,
  },
  accent: { color: colors.accentText },
  quiet: {
    display: "inline-flex",
    alignItems: "center",
    gap: space.s1,
    minHeight: size.control,
    color: { default: colors.textTertiary, ":hover": colors.textSecondary },
    textDecoration: "none",
  },
  plain: {
    color: "inherit",
    textDecoration: { default: "none", ":hover": "underline", ":focus-visible": "underline" },
  },
  row: {
    position: "relative",
    zIndex: 1,
    color: colors.textSecondary,
    textDecorationLine: "underline",
    textDecorationColor: { default: colors.textTertiary, ":hover": colors.textSecondary },
  },
  action: {
    display: "inline-flex",
    alignItems: "center",
    minHeight: size.control,
    gap: space.px6,
    color: colors.accentText,
    fontWeight: fontWeight.medium,
    textDecoration: { default: "none", ":hover": "underline" },
  },
});
