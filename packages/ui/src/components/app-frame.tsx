import * as stylex from "@stylexjs/stylex";
import { useId } from "react";
import type { MouseEvent, ReactNode } from "react";
import type { StyleArg } from "../cx";
import {
  breakpoints,
  colors,
  fonts,
  fontSize,
  fontWeight,
  lineHeight,
  motion,
  radius,
  shadow,
  size,
  space,
} from "../tokens.stylex";
import { windowRegion } from "../window-frame";
import { focusStyles } from "./focus";
import { visuallyHiddenStyles } from "./visually-hidden";
import { useTitleBarHidden } from "./window-chrome";

export const YIELDS_RAIL = "data-yields-rail";

export interface AppFramePending {
  active: boolean;
  label: string;
}

export interface AppFrameProps {
  rail: ReactNode;
  fill?: boolean;
  pending?: AppFramePending;
  notice?: ReactNode;
  skipLabel?: string;
  children: ReactNode;
}

export function AppFrame({
  rail,
  fill = true,
  pending,
  notice,
  skipLabel,
  children,
}: AppFrameProps) {
  const titleBarHidden = useTitleBarHidden();
  const mainId = useId();
  const skipToMain = (event: MouseEvent<HTMLAnchorElement>) => {
    event.preventDefault();
    const main = document.getElementById(mainId);
    if (main === null) return;
    if (!main.hasAttribute("tabindex")) main.setAttribute("tabindex", "-1");
    main.focus();
  };
  return (
    <div
      {...stylex.props(
        stylex.defaultMarker(),
        styles.app,
        !titleBarHidden && styles.appYielding,
        fill ? styles.fill : styles.contained,
      )}
    >
      {skipLabel === undefined ? null : (
        <a href={`#${mainId}`} onClick={skipToMain} {...stylex.props(styles.skipLink)}>
          {skipLabel}
        </a>
      )}
      <aside {...stylex.props(styles.rail, !titleBarHidden && styles.railYielding)}>
        {titleBarHidden ? (
          <div
            aria-hidden="true"
            data-window-controls
            {...windowRegion("drag")}
            {...stylex.props(styles.windowControls)}
          />
        ) : null}
        <div {...stylex.props(styles.railBody, titleBarHidden && styles.railBodyUnderControls)}>
          {rail}
        </div>
      </aside>
      <main
        id={mainId}
        {...(pending?.active === true ? { "aria-busy": true } : {})}
        {...stylex.props(
          styles.main,
          focusStyles.target,
          pending !== undefined && styles.mainWithPending,
        )}
      >
        {pending?.active === true ? <PendingBar /> : null}
        {notice}
        <div {...stylex.props(styles.content)}>{children}</div>
      </main>
      {pending === undefined ? null : (
        <span role="status" {...stylex.props(visuallyHiddenStyles.hidden)}>
          {pending.active ? pending.label : ""}
        </span>
      )}
    </div>
  );
}

export interface FrameNoticeProps {
  message: ReactNode;
  aside?: ReactNode;
  action?: ReactNode;
}

export function FrameNotice({ message, aside, action }: FrameNoticeProps) {
  return (
    <div data-frame-notice {...stylex.props(styles.notice)}>
      <span aria-hidden="true" {...stylex.props(styles.noticeDot)} />
      <span role="alert" {...stylex.props(styles.noticeMessage)}>
        {message}
      </span>
      {aside === undefined ? null : <span {...stylex.props(styles.noticeAside)}>{aside}</span>}
      {action}
    </div>
  );
}

function PendingBar() {
  return (
    <span aria-hidden="true" data-pending-bar {...stylex.props(styles.pendingTrack)}>
      <span {...stylex.props(styles.pendingBar)} />
    </span>
  );
}

export function RailBrand({ children }: { children: ReactNode }) {
  return (
    <div data-rail-brand {...stylex.props(styles.brand)}>
      {children}
    </div>
  );
}

export function RailNav({ label, children }: { label: string; children: ReactNode }) {
  return (
    <nav aria-label={label} {...stylex.props(styles.nav)}>
      {children}
    </nav>
  );
}

export function RailNavList({ children }: { children: ReactNode }) {
  return <ul {...stylex.props(styles.navList)}>{children}</ul>;
}

export function railLinkStyles(current: boolean): ReadonlyArray<StyleArg> {
  return [styles.navLink, focusStyles.ringInset, current && styles.navLinkCurrent];
}

export type RailBadgeKind = "problem" | "todo";

const RAIL_BADGE_MAX = 99;

function railBadgeText(count: number): string {
  return count > RAIL_BADGE_MAX ? `${RAIL_BADGE_MAX}+` : String(count);
}

export interface RailLinkContentProps {
  icon: ReactNode;
  name: ReactNode;
  issues: number;
  badge?: RailBadgeKind;
  opening?: boolean;
}

export function RailLinkContent({
  icon,
  name,
  issues,
  badge = "problem",
  opening = false,
}: RailLinkContentProps) {
  return (
    <>
      {opening ? (
        <span aria-hidden="true" data-rail-opening-bar {...stylex.props(styles.openingTrack)}>
          <span {...stylex.props(styles.pendingBar)} />
        </span>
      ) : null}
      <span {...stylex.props(styles.iconBox)}>
        {icon}
        {issues > 0 ? (
          <span
            aria-hidden="true"
            data-issues={issues}
            data-badge={badge}
            {...stylex.props(styles.issueDot, badge === "todo" && styles.todoDot)}
          >
            {railBadgeText(issues)}
          </span>
        ) : null}
      </span>
      <span {...stylex.props(styles.ellipsis)}>{name}</span>
    </>
  );
}

export function WorkspaceBadge({ name, initial }: { name: ReactNode; initial: ReactNode }) {
  return (
    <>
      <span
        aria-hidden="true"
        {...stylex.props(
          styles.avatar,
          (initial === null || initial === undefined) && styles.avatarEmpty,
        )}
      >
        {initial}
      </span>
      <span {...stylex.props(styles.ellipsis, styles.workspaceName)}>{name}</span>
    </>
  );
}

export function RailStatic({ children }: { children: ReactNode }) {
  return <div {...stylex.props(styles.workspace)}>{children}</div>;
}

const sweep = stylex.keyframes({
  from: { transform: "translateX(-100%)" },
  to: { transform: "translateX(250%)" },
});

const styles = stylex.create({
  app: {
    display: "grid",
    gridTemplateColumns: `${size.railWidth} minmax(0, 1fr)`,
  },
  appYielding: {
    gridTemplateColumns: {
      default: `${size.railWidth} minmax(0, 1fr)`,
      [breakpoints.teamStacked]: {
        default: `${size.railWidth} minmax(0, 1fr)`,
        ":has([data-yields-rail])": "minmax(0, 1fr)",
      },
    },
  },
  fill: { height: "100dvh" },
  contained: { height: "100%" },
  skipLink: {
    position: "fixed",
    top: space.s2,
    insetInlineStart: space.s2,
    zIndex: 400,
    paddingBlock: space.s2,
    paddingInline: space.s3,
    borderRadius: radius.control,
    backgroundColor: colors.bgRaised,
    boxShadow: shadow.popover,
    color: colors.textPrimary,
    fontSize: fontSize.ui,
    fontWeight: fontWeight.medium,
    textDecoration: "none",
    transform: { default: `translateY(calc(-100% - 2 * ${space.s2}))`, ":focus": "none" },
    outline: { default: "none", ":focus-visible": `2px solid ${colors.accentText}` },
    outlineOffset: 2,
  },
  railYielding: {
    display: {
      default: "flex",
      [breakpoints.teamStacked]: {
        default: "flex",
        [stylex.when.ancestor(":has([data-yields-rail])")]: "none",
      },
    },
  },
  rail: {
    display: "flex",
    flexDirection: "column",
    minHeight: 0,
    backgroundColor: colors.bgSidebar,
  },
  windowControls: { flexShrink: 0, height: size.titleBar },
  railBody: {
    display: "flex",
    flexDirection: "column",
    flexGrow: 1,
    gap: space.s4,
    minHeight: 0,
    paddingBlock: space.s4,
    paddingInline: space.s2,
    overflow: "auto",
  },
  railBodyUnderControls: { paddingTop: space.s2 },
  brand: {
    display: "flex",
    justifyContent: "center",
    paddingBlock: space.s1,
    color: colors.textPrimary,
  },
  workspace: {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: space.s1,
    paddingBlock: space.s2,
  },
  avatar: {
    display: "grid",
    placeItems: "center",
    width: size.railAvatar,
    height: size.railAvatar,
    borderRadius: radius.control,
    backgroundColor: colors.accent,
    color: colors.textOnAccent,
    fontSize: fontSize.body,
    fontWeight: fontWeight.semibold,
  },
  avatarEmpty: { backgroundColor: colors.bgControl },
  ellipsis: {
    maxWidth: "100%",
    overflow: "hidden",
    whiteSpace: "nowrap",
    textOverflow: "ellipsis",
  },
  workspaceName: {
    color: colors.textSecondary,
    fontSize: fontSize.small,
    fontWeight: fontWeight.regular,
  },
  nav: {
    display: "flex",
    flexDirection: "column",
    justifyContent: "space-between",
    flexGrow: 1,
    gap: space.s4,
  },
  navList: {
    display: "flex",
    flexDirection: "column",
    gap: space.s1,
    margin: 0,
    padding: 0,
    listStyle: "none",
  },
  navLink: {
    position: "relative",
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: space.s1,
    paddingBlock: space.s2,
    borderRadius: radius.control,
    backgroundColor: { default: "transparent", ":hover": colors.bgHover },
    color: { default: colors.textTertiary, ":hover": colors.textPrimary },
    fontSize: fontSize.small,
    textDecoration: "none",
    transitionProperty: "background-color, color",
    transitionDuration: motion.durationFast,
    transitionTimingFunction: motion.easeOut,
  },
  navLinkCurrent: {
    backgroundColor: { default: colors.bgSelected, ":hover": colors.bgSelected },
    color: { default: colors.accentText, ":hover": colors.accentText },
  },
  openingTrack: {
    position: "absolute",
    insetInline: space.s2,
    bottom: 0,
    height: 2,
    overflow: "hidden",
    borderRadius: radius.full,
    pointerEvents: "none",
  },
  iconBox: {
    position: "relative",
    display: "grid",
    placeItems: "center",
    width: size.railIcon,
    height: size.railIcon,
  },
  issueDot: {
    position: "absolute",
    top: -4,
    insetInlineEnd: -8,
    display: "grid",
    placeItems: "center",
    minWidth: size.issueBadge,
    height: size.issueBadge,
    paddingInline: space.px2,
    borderRadius: radius.full,
    backgroundColor: colors.problem,
    color: colors.textOnProblem,
    fontSize: fontSize.label,
    fontWeight: fontWeight.semibold,
    fontVariantNumeric: "tabular-nums",
    lineHeight: 1,
  },
  todoDot: {
    backgroundColor: colors.accent,
    color: colors.textOnAccent,
  },
  main: {
    display: "grid",
    gridTemplateRows: "auto minmax(0, 1fr)",
    minWidth: 0,
    minHeight: 0,
    overflow: "hidden",
  },
  mainWithPending: { position: "relative" },
  content: { gridRow: 2, minWidth: 0, minHeight: 0, overflow: "hidden" },
  notice: {
    gridRow: 1,
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    columnGap: space.s3,
    rowGap: space.s1,
    paddingBlock: space.s2,
    paddingInline: { default: space.s8, [breakpoints.narrowScreen]: space.s4 },
    backgroundColor: colors.problemSoft,
    color: colors.textPrimary,
    fontSize: fontSize.ui,
  },
  noticeDot: {
    flexShrink: 0,
    width: size.dot,
    height: size.dot,
    borderRadius: radius.full,
    backgroundColor: colors.problem,
  },
  noticeMessage: { flexGrow: 1, minWidth: 0 },
  noticeAside: { color: colors.textSecondary, fontVariantNumeric: "tabular-nums" },
  pendingTrack: {
    position: "absolute",
    insetInline: 0,
    top: 0,
    zIndex: 1,
    height: 2,
    overflow: "hidden",
    pointerEvents: "none",
  },
  pendingBar: {
    display: "block",
    width: { default: "40%", "@media (prefers-reduced-motion: reduce)": "100%" },
    height: "100%",
    backgroundColor: colors.accent,
    opacity: { default: 1, "@media (prefers-reduced-motion: reduce)": 0.6 },
    animationName: { default: "none", "@media (prefers-reduced-motion: no-preference)": sweep },
    animationDuration: motion.durationSweep,
    animationTimingFunction: motion.easeMove,
    animationIterationCount: "infinite",
  },
});

export const documentStyles = stylex.create({
  body: {
    margin: 0,
    backgroundColor: colors.bgCanvas,
    color: colors.textPrimary,
    fontFamily: fonts.sans,
    fontSize: fontSize.ui,
    lineHeight: lineHeight.normal,
    WebkitFontSmoothing: "antialiased",
    MozOsxFontSmoothing: "grayscale",
    fontSynthesis: "none",
    wordBreak: "keep-all",
    overflowWrap: "break-word",
  },
});
