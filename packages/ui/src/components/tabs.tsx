import * as stylex from "@stylexjs/stylex";
import { Tabs as SdkTabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/react/tabs";
import { createContext, use, type ReactNode } from "react";
import { cx } from "../cx";
import {
  breakpoints,
  colors,
  fontSize,
  fontWeight,
  motion,
  radius,
  size,
  space,
} from "../tokens.stylex";
import { toneDotStyles } from "./status-dot";
import type { StatusTone } from "./status-pill";
import { Tooltip } from "./tooltip";
import { visuallyHiddenStyles } from "./visually-hidden";
import { touchTargetStyles } from "./touch-target";

export type TabsVariant = "underline" | "chips" | "icons" | "sub" | "bar";

export const VariantContext = createContext<TabsVariant>("underline");

export interface TabsProps<T extends string> {
  value: T | null;
  onValueChange: (value: T) => void;
  label: string;
  children: ReactNode;
  panels?: ReactNode;
  variant?: TabsVariant;
}

export function Tabs<T extends string>({
  value,
  onValueChange,
  label,
  children,
  panels,
  variant = "underline",
}: TabsProps<T>) {
  return (
    <SdkTabs<T>
      value={value}
      onValueChange={(next) => {
        if (next !== null) onValueChange(next);
      }}
    >
      <VariantContext value={variant}>
        <TabsList
          aria-label={label}
          className={cx(
            variant === "chips" ? styles.chipList : styles.list,
            variant === "icons" && styles.iconList,
            variant === "sub" && styles.subList,
          )}
        >
          {children}
        </TabsList>
      </VariantContext>
      {panels}
    </SdkTabs>
  );
}

export type PrDotState = "problem" | "clear" | "waiting" | "merged" | "closed";

export type TabDotState = PrDotState | "answer" | "check";

export interface TabDot {
  state: TabDotState;
  label: string;
}

export function prDotTone(state: PrDotState): StatusTone {
  switch (state) {
    case "problem":
      return "problem";
    case "clear":
      return "progress";
    case "merged":
      return "merged";
    case "waiting":
    case "closed":
      return "idle";
  }
}

export function tabDotTone(state: TabDotState): StatusTone {
  if (state === "answer" || state === "check") return state;
  return prDotTone(state);
}

export interface TabIcon {
  glyph: ReactNode;
  label: string;
  dim?: boolean;
  text?: string;
}

export type TabProps = {
  value: string;
  dot?: TabDot;
} & (
  | {
      children: ReactNode;
      icon?: never;
      count?: number;
      attention?: boolean;
      note?: string;
    }
  | {
      icon: TabIcon;
      children?: never;
      count?: never;
      attention?: never;
      note?: never;
    }
);

export function Tab(props: TabProps) {
  if (props.icon !== undefined)
    return (
      <IconTab
        value={props.value}
        icon={props.icon}
        {...(props.dot === undefined ? {} : { dot: props.dot })}
      />
    );
  return <TextTab {...props} />;
}

function IconTab({ value, icon, dot }: { value: string; icon: TabIcon; dot?: TabDot }) {
  const name = dot === undefined ? icon.label : `${icon.label} · ${dot.label}`;
  const text = icon.text;
  return (
    <Tooltip
      content={icon.label}
      disabled={text === icon.label}
      side="bottom"
      render={
        <TabsTab
          value={value}
          aria-label={name}
          {...(icon.dim === true ? { "data-dim": "" } : {})}
          className={(s) =>
            cx(
              styles.tab,
              styles.iconTab,
              text !== undefined && styles.iconTextTab,
              touchTargetStyles.coarse,
              s.selected && styles.selected,
            )
          }
        />
      }
    >
      {icon.dim === true ? (
        <span {...stylex.props(styles.dimGlyph)}>{icon.glyph}</span>
      ) : (
        icon.glyph
      )}
      {text === undefined ? null : <span>{text}</span>}
      {dot === undefined ? null : (
        <span
          aria-hidden="true"
          data-tab-dot={dot.state}
          {...stylex.props(...toneDotStyles(tabDotTone(dot.state)), styles.iconDot)}
        />
      )}
    </Tooltip>
  );
}

function TextTab({
  value,
  children,
  count,
  attention,
  note,
  dot,
}: {
  value: string;
  children: ReactNode;
  count?: number | undefined;
  attention?: boolean | undefined;
  note?: string | undefined;
  dot?: TabDot | undefined;
}) {
  const variant = use(VariantContext);
  return (
    <TabsTab
      value={value}
      className={(s) =>
        variant === "chips"
          ? cx(styles.tab, styles.chip, touchTargetStyles.coarse, s.selected && styles.chipSelected)
          : variant === "sub"
            ? cx(
                styles.tab,
                styles.subTab,
                touchTargetStyles.coarse,
                s.selected && styles.selected,
                s.selected && styles.subSelected,
              )
            : cx(
                styles.tab,
                variant === "bar" && styles.barTab,
                variant === "bar" && touchTargetStyles.coarse,
                s.selected && styles.selected,
              )
      }
    >
      {children}
      {count === undefined ? null : (
        <span
          {...stylex.props(
            styles.count,
            variant === "chips" && styles.chipCount,
            variant === "sub" && styles.subCount,
            attention === true &&
              count > 0 &&
              (variant === "chips" ? styles.chipAttention : styles.attention),
          )}
        >
          {count}
        </span>
      )}
      {note === undefined ? null : <span {...stylex.props(styles.note)}>{` ${note}`}</span>}
      {dot === undefined ? null : (
        <span data-tab-dot={dot.state} {...stylex.props(styles.dotFrame)}>
          <span aria-hidden="true" {...stylex.props(...toneDotStyles(tabDotTone(dot.state)))} />
          <span {...stylex.props(visuallyHiddenStyles.hidden)}>{` ${dot.label}`}</span>
        </span>
      )}
    </TabsTab>
  );
}

export interface TabPanelProps {
  value: string;
  children: ReactNode;
  keepMounted?: boolean;
  fill?: boolean;
}

export function TabPanel({ value, children, keepMounted, fill = false }: TabPanelProps) {
  return (
    <TabsPanel
      value={value}
      className={cx(styles.panel, fill && styles.fillPanel)}
      {...(keepMounted === undefined ? {} : { keepMounted })}
    >
      {children}
    </TabsPanel>
  );
}

const styles = stylex.create({
  list: {
    display: "flex",
    overflowX: "auto",
    scrollbarWidth: "none",
    gap: space.s5,
    marginBottom: space.s2,
    borderBottomWidth: 1,
    borderBottomStyle: "solid",
    borderBottomColor: colors.borderSubtle,
  },
  tab: {
    position: "relative",
    display: "flex",
    flexShrink: 0,
    whiteSpace: "nowrap",
    alignItems: "baseline",
    gap: space.px6,
    height: 36,
    padding: 0,
    borderWidth: 0,
    backgroundColor: "transparent",
    color: { default: colors.textTertiary, ":hover": colors.textSecondary },
    font: "inherit",
    fontSize: fontSize.body,
    lineHeight: "36px",
    cursor: "pointer",
    transitionProperty: "color",
    transitionDuration: motion.durationFast,
    transitionTimingFunction: motion.easeOut,
    outline: { default: "none", ":focus-visible": `2px solid ${colors.accentText}` },
    outlineOffset: 2,
  },
  selected: {
    color: { default: colors.textPrimary, ":hover": colors.textPrimary },
    boxShadow: `inset 0 -2px 0 ${colors.accent}`,
  },
  barTab: {
    height: { default: 40, [breakpoints.teamStacked]: size.touchRow },
    lineHeight: { default: "40px", [breakpoints.teamStacked]: size.touchRow },
    outlineOffset: -2,
  },
  iconList: { gap: space.px2 },
  subList: { gap: space.s4, borderBottomColor: colors.borderDefault },
  subTab: { fontSize: fontSize.ui, fontWeight: fontWeight.medium, outlineOffset: -2 },
  subSelected: { boxShadow: `inset 0 -2px 0 ${colors.textPrimary}` },
  subCount: { color: colors.textTertiary, fontWeight: fontWeight.regular },
  chipList: {
    display: "flex",
    flexWrap: "wrap",
    gap: space.px6,
  },
  chip: {
    alignItems: "center",
    height: 28,
    paddingInline: space.s2,
    borderRadius: radius.control,
    backgroundColor: {
      default: colors.bgControl,
      ":hover": { default: null, "@media (hover: hover)": colors.bgControlHover },
    },
    color: {
      default: colors.textSecondary,
      ":hover": { default: null, "@media (hover: hover)": colors.textPrimary },
    },
    fontSize: fontSize.small,
    fontWeight: fontWeight.medium,
    lineHeight: "28px",
    transitionProperty: "color, background-color",
  },
  chipCount: { fontSize: fontSize.small, opacity: 0.7 },
  chipAttention: { opacity: 1, fontWeight: fontWeight.semibold },
  chipSelected: {
    backgroundColor: { default: colors.textPrimary, ":hover": colors.textPrimary },
    color: { default: colors.bgCanvas, ":hover": colors.bgCanvas },
  },
  count: {
    fontSize: fontSize.ui,
    fontVariantNumeric: "tabular-nums",
  },
  attention: {
    color: colors.textPrimary,
    fontWeight: fontWeight.semibold,
  },
  panel: { outline: "none" },
  fillPanel: { height: "100%", minHeight: 0, minWidth: 0 },
  note: { color: colors.textTertiary, fontSize: fontSize.ui },
  dotFrame: { position: "relative", display: "inline-flex", alignSelf: "center" },
  iconTab: {
    alignItems: "center",
    justifyContent: "center",
    width: size.iconButton,
    outlineOffset: -2,
    textDecorationLine: "none",
    cursor: "pointer",
    borderRadius: 0,
  },
  iconTextTab: { width: "auto", paddingInline: space.s3 },
  dimGlyph: { display: "inline-flex", opacity: 0.4 },
  iconDot: {
    position: "absolute",
    top: space.s2,
    right: space.s2,
    boxShadow: `0 0 0 2px ${colors.bgPanel}`,
  },
});
