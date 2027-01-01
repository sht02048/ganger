import * as stylex from "@stylexjs/stylex";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { Tabs as SdkTabs, TabsList } from "@ui-sdk/react/tabs";
import { useId, type ReactNode } from "react";
import { cx } from "../cx";
import {
  breakpoints,
  colors,
  fonts,
  fontSize,
  fontWeight,
  lineHeight,
  motion,
  radius,
  size,
  space,
} from "../tokens.stylex";
import { AgentAvatar, AgentBadge, type AgentRowState } from "./agent-avatar";
import { YIELDS_RAIL } from "./app-frame";
import { focusStyles } from "./focus";
import { SlidingPane } from "./sliding-pane";
import { VariantContext } from "./tabs";

const COARSE = "@media (pointer: coarse)";

export type StackedView = "main" | "info";

export interface TeamDetailFrameProps<T extends string> {
  tab: T;
  onTabChange: (tab: T) => void;
  tabsLabel: string;
  tabs: ReactNode;
  paneToggle: ReactNode;
  stop: ReactNode;
  side: ReactNode;
  sideLabel: string;
  pane: ReactNode;
  paneId: string;
  paneLabel: string;
  paneOpen: boolean;
  stackedView: StackedView;
  onStackedViewChange: (view: StackedView) => void;
  stackedLabels: Record<StackedView | "label", string>;
  stackedStop: ReactNode;
  children: ReactNode;
}

export function TeamDetailFrame<T extends string>(props: TeamDetailFrameProps<T>) {
  const info = props.stackedView === "info";
  return (
    <SdkTabs<T>
      {...{ [YIELDS_RAIL]: "" }}
      value={props.tab}
      onValueChange={(next) => {
        if (next !== null) props.onTabChange(next);
      }}
      className={cx(styles.frame)}
    >
      <div {...stylex.props(styles.bar, info && styles.stackedHidden)}>
        <VariantContext value="bar">
          <TabsList aria-label={props.tabsLabel} className={cx(styles.tabs)}>
            {props.tabs}
          </TabsList>
        </VariantContext>
        <div {...stylex.props(styles.actions, styles.stackedHidden)}>
          {props.paneToggle}
          {props.stop === null ? null : (
            <>
              <span aria-hidden="true" {...stylex.props(styles.divider)} />
              {props.stop}
            </>
          )}
        </div>
      </div>
      <div
        {...stylex.props(
          styles.body,
          !props.paneOpen && styles.bodyWide,
          info ? styles.bodyInfo : styles.bodyMain,
        )}
      >
        <nav
          aria-label={props.sideLabel}
          data-team-side=""
          {...stylex.props(styles.side, !info && styles.stackedHidden)}
        >
          {props.side}
        </nav>
        <div data-team-main="" {...stylex.props(styles.main, info && styles.stackedHidden)}>
          {props.children}
        </div>
        <SlidingPane
          id={props.paneId}
          label={props.paneLabel}
          open={props.paneOpen}
          shownWhenStacked={info}
        >
          <div {...stylex.props(styles.pane)}>{props.pane}</div>
        </SlidingPane>
        {props.stackedStop === null ? null : (
          <div data-stacked-stop="" {...stylex.props(styles.stackedStop, !info && styles.hidden)}>
            {props.stackedStop}
          </div>
        )}
      </div>
      <div
        role="group"
        aria-label={props.stackedLabels.label}
        {...stylex.props(styles.stackedTabs)}
      >
        {(["main", "info"] as const).map((view) => (
          <SdkButton
            key={view}
            aria-pressed={props.stackedView === view}
            onClick={() => props.onStackedViewChange(view)}
            className={cx(
              styles.stackedTab,
              props.stackedView === view && styles.stackedTabSelected,
              focusStyles.ringInset,
            )}
          >
            {props.stackedLabels[view]}
          </SdkButton>
        ))}
      </div>
    </SdkTabs>
  );
}

export function TeamDetailMain({
  title,
  meta,
  aside,
  notice,
  children,
}: {
  title: string;
  meta: string;
  aside?: ReactNode;
  notice?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section aria-label={title} {...stylex.props(styles.mainInner)}>
      <div {...stylex.props(styles.mainHead)}>
        <h2 {...stylex.props(styles.mainTitle)}>{title}</h2>
        <span {...stylex.props(styles.mainMeta)}>{meta}</span>
        {aside}
      </div>
      {notice}
      {children}
    </section>
  );
}

export function StackedOnly({ children }: { children: ReactNode }) {
  return <span {...stylex.props(styles.stackedOnly)}>{children}</span>;
}

export function PaneHeading({
  title,
  detail,
  mono = false,
  avatar,
  aside,
}: {
  title: string;
  detail: string;
  mono?: boolean;
  avatar?: ReactNode;
  aside?: ReactNode;
}) {
  return (
    <div {...stylex.props(styles.paneHead)}>
      {avatar}
      <div {...stylex.props(styles.paneHeadText)}>
        <h2 {...stylex.props(styles.mainTitle)}>{title}</h2>
        <p {...stylex.props(styles.paneDetail, mono && styles.mono)}>{detail}</p>
      </div>
      {aside}
    </div>
  );
}

export function SideGroup({
  title,
  count,
  children,
}: {
  title: string;
  count?: string;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section aria-labelledby={id} {...stylex.props(styles.group)}>
      <div {...stylex.props(styles.groupHead)}>
        <h3 id={id} {...stylex.props(styles.groupTitle)}>
          {title}
        </h3>
        {count === undefined ? null : <span>{count}</span>}
      </div>
      <ul {...stylex.props(styles.rows)}>{children}</ul>
    </section>
  );
}

export interface SideRowProps {
  rowKey?: string;
  name: string;
  badge?: string | undefined;
  state?: { value: AgentRowState; label: string };
  selected?: boolean;
  trailing: ReactNode;
  activity?: { share: number; label: string };
  detail?: ReactNode;
  onClick: () => void;
}

export function SideRow({
  name,
  rowKey = name,
  badge,
  state,
  selected,
  trailing,
  activity,
  detail,
  onClick,
}: SideRowProps) {
  return (
    <li {...stylex.props(styles.item)}>
      <SdkButton
        data-side-row={rowKey}
        {...(selected === undefined ? {} : { "aria-pressed": selected })}
        onClick={onClick}
        className={cx(styles.row, selected === true && styles.rowSelected, focusStyles.ringInset)}
      >
        <span {...stylex.props(styles.rowLine)}>
          {state === undefined ? null : <AgentAvatar name={name} state={state} />}
          <span {...stylex.props(styles.rowText)}>
            <span {...stylex.props(styles.rowLine)}>
              <span
                title={name}
                {...stylex.props(styles.rowName, state !== undefined && styles.rowNameStrong)}
              >
                {name}
              </span>
              {badge === undefined ? null : <AgentBadge>{badge}</AgentBadge>}
              {activity === undefined ? null : (
                <span title={activity.label} aria-hidden="true" {...stylex.props(styles.meter)}>
                  <span
                    {...stylex.props(styles.meterFill(`${Math.round(activity.share * 100)}%`))}
                  />
                </span>
              )}
              <span
                {...stylex.props(
                  styles.rowTrailing,
                  activity === undefined && styles.rowTrailingAlone,
                )}
              >
                {trailing}
              </span>
            </span>
            {detail === undefined ? null : (
              <span {...stylex.props(styles.rowDetail, state?.value === "dead" && styles.rowDead)}>
                {detail}
              </span>
            )}
          </span>
        </span>
      </SdkButton>
    </li>
  );
}

const styles = stylex.create({
  frame: { display: "flex", flexDirection: "column", height: "100%", minHeight: 0, minWidth: 0 },
  stackedHidden: { display: { default: "flex", [breakpoints.teamStacked]: "none" } },
  hidden: { display: "none" },
  stackedOnly: {
    display: { default: "none", [breakpoints.teamStacked]: "inline-flex" },
    marginInlineStart: "auto",
  },
  bar: {
    display: "flex",
    flexShrink: 0,
    alignItems: "center",
    justifyContent: "space-between",
    gap: space.s3,
    minWidth: 0,
    paddingInline: { default: space.s6, [breakpoints.teamStacked]: space.s4 },
    borderBottomWidth: 1,
    borderBottomStyle: "solid",
    borderBottomColor: colors.borderSubtle,
  },
  tabs: { display: "flex", gap: space.s5, minWidth: 0 },
  actions: { display: "flex", flexShrink: 0, alignItems: "center", gap: space.s2 },
  divider: {
    width: 1,
    height: 16,
    marginInline: space.px6,
    backgroundColor: colors.borderDefault,
  },
  body: {
    display: { default: "grid", [breakpoints.teamStacked]: "flex" },
    flexDirection: "column",
    flexGrow: 1,
    gridTemplateColumns: `${size.teamSideWidth} minmax(0, 1fr) ${size.teamPaneWidth}`,
    gridTemplateRows: "minmax(0, 1fr)",
    minHeight: 0,
    minWidth: 0,
  },
  bodyWide: { gridTemplateColumns: `${size.teamSideWidth} minmax(0, 1fr)` },
  bodyMain: { overflow: "hidden" },
  bodyInfo: {
    overflowX: "hidden",
    overflowY: { default: "hidden", [breakpoints.teamStacked]: "auto" },
  },
  side: {
    display: "flex",
    flexDirection: "column",
    flexShrink: 0,
    gap: space.s4,
    minWidth: 0,
    minHeight: 0,
    overflowX: "hidden",
    overflowY: { default: "auto", [breakpoints.teamStacked]: "visible" },
    paddingBlock: space.s4,
    paddingInline: space.s2,
    borderInlineEndWidth: { default: 1, [breakpoints.teamStacked]: 0 },
    borderInlineEndStyle: "solid",
    borderInlineEndColor: colors.borderSubtle,
    backgroundColor: { default: colors.bgSidebar, [breakpoints.teamStacked]: colors.bgCanvas },
    scrollbarWidth: "thin",
  },
  main: {
    display: "flex",
    flexDirection: "column",
    flexGrow: 1,
    minWidth: 0,
    minHeight: 0,
  },
  mainInner: {
    display: "flex",
    flexDirection: "column",
    flexGrow: 1,
    minWidth: 0,
    minHeight: 0,
    height: "100%",
  },
  mainHead: {
    display: "flex",
    flexShrink: 0,
    alignItems: "center",
    gap: space.s3,
    minHeight: size.rowMinHeight,
    paddingInline: { default: space.s6, [breakpoints.teamStacked]: space.s4 },
    borderBottomWidth: 1,
    borderBottomStyle: "solid",
    borderBottomColor: colors.borderSubtle,
  },
  mainTitle: {
    minWidth: 0,
    margin: 0,
    overflow: "hidden",
    color: colors.textPrimary,
    fontSize: fontSize.subheading,
    fontWeight: fontWeight.semibold,
    lineHeight: lineHeight.normal,
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  mainMeta: {
    minWidth: 0,
    overflow: "hidden",
    color: colors.textTertiary,
    fontSize: fontSize.small,
    fontVariantNumeric: "tabular-nums",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  pane: { display: "flex", flexDirection: "column", gap: space.s5, minWidth: 0 },
  paneHead: { display: "flex", alignItems: "flex-start", gap: space.s2, minWidth: 0 },
  paneHeadText: { flexGrow: 1, minWidth: 0 },
  paneDetail: {
    margin: 0,
    color: colors.textTertiary,
    fontSize: fontSize.small,
    lineHeight: lineHeight.normal,
    overflowWrap: "anywhere",
  },
  mono: { fontFamily: fonts.mono },
  stackedStop: {
    display: { default: "none", [breakpoints.teamStacked]: "block" },
    flexShrink: 0,
    paddingInline: space.s4,
    paddingTop: space.s2,
    paddingBottom: space.s5,
  },
  stackedTabs: {
    display: { default: "none", [breakpoints.teamStacked]: "grid" },
    flexShrink: 0,
    gridTemplateColumns: "1fr 1fr",
    borderTopWidth: 1,
    borderTopStyle: "solid",
    borderTopColor: colors.borderSubtle,
    backgroundColor: colors.bgSidebar,
  },
  stackedTab: {
    height: size.rowMinHeight,
    borderWidth: 0,
    backgroundColor: "transparent",
    color: colors.textTertiary,
    font: "inherit",
    fontSize: fontSize.ui,
    fontWeight: fontWeight.medium,
    cursor: "pointer",
  },
  stackedTabSelected: { color: colors.textPrimary },
  group: { display: "flex", flexDirection: "column", gap: space.s1, minWidth: 0 },
  groupHead: {
    display: "flex",
    alignItems: "baseline",
    justifyContent: "space-between",
    paddingInline: space.s2,
    color: colors.textTertiary,
    fontSize: fontSize.small,
    fontVariantNumeric: "tabular-nums",
  },
  groupTitle: { margin: 0, fontSize: fontSize.small, fontWeight: fontWeight.medium },
  rows: {
    display: "flex",
    flexDirection: "column",
    gap: space.px2,
    margin: 0,
    padding: 0,
    listStyle: "none",
  },
  item: { minWidth: 0 },
  row: {
    display: "flex",
    flexDirection: "column",
    justifyContent: "center",
    gap: space.px2,
    boxSizing: "border-box",
    width: "100%",
    minHeight: {
      default: size.control,
      [breakpoints.teamStacked]: size.touchRow,
      [COARSE]: size.touchRow,
    },
    paddingBlock: space.px6,
    paddingInline: space.s2,
    borderWidth: 0,
    borderRadius: radius.control,
    backgroundColor: {
      default: "transparent",
      ":hover": { default: null, "@media (hover: hover)": colors.bgHover },
    },
    color: colors.textSecondary,
    font: "inherit",
    fontSize: fontSize.ui,
    textAlign: "start",
    cursor: "pointer",
    transitionProperty: "background-color",
    transitionDuration: motion.durationFast,
    transitionTimingFunction: motion.easeOut,
  },
  rowSelected: {
    backgroundColor: { default: colors.bgSelected, ":hover": colors.bgSelected },
    color: colors.textPrimary,
  },
  rowLine: { display: "flex", alignItems: "center", gap: space.s2, width: "100%", minWidth: 0 },
  rowText: { display: "flex", flexDirection: "column", flexGrow: 1, minWidth: 0 },
  rowName: {
    minWidth: 0,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  rowNameStrong: { color: colors.textPrimary, fontWeight: fontWeight.medium },
  rowTrailingAlone: { marginInlineStart: "auto" },
  rowTrailing: {
    flexShrink: 0,
    color: colors.textTertiary,
    fontSize: fontSize.small,
    fontVariantNumeric: "tabular-nums",
  },
  rowDetail: {
    overflow: "hidden",
    color: colors.textTertiary,
    fontSize: fontSize.small,
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  rowDead: { color: colors.problem },
  meter: {
    flexShrink: 0,
    marginInlineStart: "auto",
    width: 36,
    height: 3,
    overflow: "hidden",
    borderRadius: radius.full,
    backgroundColor: colors.meterTrack,
  },
  meterFill: (width: string) => ({
    display: "block",
    width,
    height: "100%",
    backgroundColor: colors.meterFill,
  }),
});
