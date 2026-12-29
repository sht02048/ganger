import * as stylex from "@stylexjs/stylex";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { KeyboardEvent, ReactNode } from "react";
import { ChevronRightIcon } from "./icons";
import {
  hasIssueLineMotion,
  issueGroupPhaseFor,
  issueGroupSettleMs,
  issueLineDelayMs,
} from "./motion-plan";
import type { IssueGroupPhase } from "./motion-plan";
import { motionTokenMs } from "./motion-token";
import { RowControlsContext } from "./row-controls";
import { Tooltip } from "./tooltip";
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

export type { IssueGroupPhase };

export interface IconToggleItem<T extends string> {
  value: T;
  label: string;
  icon: ReactNode;
}

export function IconToggleGroup<T extends string>({
  label,
  value,
  items,
  onValueChange,
}: {
  label: string;
  value: T;
  items: ReadonlyArray<IconToggleItem<T>>;
  onValueChange: (value: T) => void;
}) {
  return (
    <div role="group" aria-label={label} {...stylex.props(styles.toggleGroup)}>
      {items.map((item) => (
        <Tooltip
          key={item.value}
          content={item.label}
          labelsTrigger
          render={
            <button
              type="button"
              aria-label={item.label}
              aria-pressed={item.value === value}
              onClick={() => onValueChange(item.value)}
              {...stylex.props(styles.toggle, item.value === value && styles.togglePressed)}
            />
          }
        >
          {item.icon}
        </Tooltip>
      ))}
    </div>
  );
}

export type IssueListMove = "previous" | "next" | "first" | "last";

const MOVE_KEYS: Readonly<Record<string, IssueListMove>> = {
  ArrowUp: "previous",
  ArrowDown: "next",
  Home: "first",
  End: "last",
};

export function IssueList({
  label,
  onMove,
  children,
}: {
  label: string;
  onMove: (move: IssueListMove, fromRowKey: string | null) => void;
  children: ReactNode;
}) {
  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const move = MOVE_KEYS[event.key];
    if (move === undefined) return;
    if (!(event.target instanceof HTMLElement) || !event.target.hasAttribute("data-issue-select"))
      return;
    event.preventDefault();
    const row = event.target.closest<HTMLElement>("[data-row-key]");
    onMove(move, row?.dataset["rowKey"] ?? null);
  };
  const handleControlKeys = (event: KeyboardEvent<HTMLDivElement>) => {
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    const row = target.closest<HTMLElement>("[data-row-key]");
    if (row === null || !event.currentTarget.contains(row)) return;
    const step = SIDE_KEYS[event.key];
    if (step !== undefined) {
      const controls = rowControls(row);
      const next = controls[controls.indexOf(target) + step];
      if (!controls.includes(target) || next === undefined) return;
      event.preventDefault();
      event.stopPropagation();
      next.focus();
      return;
    }
    const move = MOVE_KEYS[event.key];
    if (move === undefined || target.hasAttribute("data-issue-select")) return;
    if (!rowControls(row).includes(target)) return;
    event.preventDefault();
    event.stopPropagation();
    onMove(move, row.dataset["rowKey"] ?? null);
  };
  return (
    <div
      role="list"
      aria-label={label}
      onKeyDown={handleKeyDown}
      onKeyDownCapture={handleControlKeys}
      {...stylex.props(styles.list)}
    >
      {children}
    </div>
  );
}

const SIDE_KEYS: Readonly<Record<string, number>> = { ArrowLeft: -1, ArrowRight: 1 };

function rowControls(row: HTMLElement): HTMLElement[] {
  return [...row.querySelectorAll<HTMLElement>("button, a[href]")].filter(
    (control) => control.getClientRects().length > 0 && control.closest("[inert]") === null,
  );
}

export function IssueListFrame({ children }: { children: ReactNode }) {
  return <div {...stylex.props(styles.frame)}>{children}</div>;
}

export function IssueListHead({
  keyLabel,
  titleLabel,
  runLabel,
  indented,
}: {
  keyLabel: string;
  titleLabel: string;
  runLabel: string;
  indented: boolean;
}) {
  return (
    <div
      aria-hidden="true"
      {...stylex.props(styles.grid, indented ? styles.gridIndented : styles.gridFlat, styles.head)}
    >
      <span />
      <span>{keyLabel}</span>
      <span>{titleLabel}</span>
      <span {...stylex.props(styles.runCell)}>{runLabel}</span>
      <span />
    </div>
  );
}

const SKELETON_TITLE_WIDTHS = ["62%", "48%", "70%", "40%", "56%"] as const;

export function IssueListSkeleton({ rows, indented }: { rows: number; indented: boolean }) {
  return (
    <div aria-hidden="true" data-issue-list-skeleton="" {...stylex.props(styles.list)}>
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} data-issue-skeleton-row="" {...stylex.props(styles.rowSlot)}>
          <div
            {...stylex.props(
              styles.grid,
              indented ? styles.gridIndented : styles.gridFlat,
              styles.skeletonRow,
            )}
          >
            <span {...stylex.props(styles.skeletonBar, styles.skeletonIcon)} />
            <span {...stylex.props(styles.skeletonBar, styles.skeletonKey)} />
            <span
              {...stylex.props(styles.skeletonBar)}
              style={{ width: SKELETON_TITLE_WIDTHS[index % SKELETON_TITLE_WIDTHS.length] }}
            />
            <span {...stylex.props(styles.skeletonBar, styles.skeletonRun)} />
          </div>
        </div>
      ))}
    </div>
  );
}

export type IssueRowIndent = "none" | "top" | "child";
export type IssueRowSurface = "none" | "first" | "middle" | "last" | "only";

export interface IssueRowProps {
  rowKey: string;
  label: string;
  selected: boolean;
  tabbable: boolean;
  onSelect: () => void;
  indent: IssueRowIndent;
  surface?: IssueRowSurface;
  toggle?: { expanded: boolean; label: string; onToggle: () => void; moving?: boolean };
  icon: ReactNode;
  ticketKey: string;
  title: string;
  strong?: boolean;
  titleAfter?: ReactNode;
  below?: ReactNode;
  run: ReactNode;
  action?: ReactNode;
}

export function IssueRow({
  rowKey,
  label,
  selected,
  tabbable,
  onSelect,
  indent,
  surface = "none",
  toggle,
  icon,
  ticketKey,
  title,
  strong = false,
  titleAfter,
  below,
  run,
  action,
}: IssueRowProps) {
  return (
    <RowControlsContext value={true}>
      <div
        role="listitem"
        data-row-key={rowKey}
        {...stylex.props(styles.rowSlot, surfaceSlot[surface])}
      >
        <div
          {...stylex.props(
            styles.grid,
            indent === "none" ? styles.gridFlat : styles.gridIndented,
            styles.row,
            surface !== "none" && styles.rowInCard,
            selected && styles.rowSelected,
          )}
        >
          <span {...stylex.props(styles.lead)}>
            {toggle === undefined ? null : (
              <Tooltip
                content={toggle.label}
                labelsTrigger
                render={
                  <button
                    type="button"
                    aria-label={toggle.label}
                    aria-expanded={toggle.expanded}
                    tabIndex={-1}
                    onClick={toggle.onToggle}
                    {...stylex.props(styles.disclosure)}
                  />
                }
              >
                <span
                  data-chevron={toggle.expanded ? "down" : "right"}
                  {...stylex.props(
                    styles.chevron,
                    toggle.expanded && styles.chevronDown,
                    toggle.moving === true && styles.chevronMoving,
                  )}
                >
                  <ChevronRightIcon />
                </span>
              </Tooltip>
            )}
            <span
              {...stylex.props(
                styles.iconSlot,
                iconIndent[indent],
                indent === "top" && toggle === undefined && styles.iconPastToggle,
              )}
            >
              {icon}
            </span>
          </span>
          <span {...stylex.props(styles.keyCell)}>{ticketKey}</span>
          <span {...stylex.props(styles.titleCell)}>
            <span {...stylex.props(styles.titleLine)}>
              <button
                type="button"
                data-issue-select=""
                aria-label={label}
                aria-current={selected ? "true" : undefined}
                tabIndex={tabbable ? 0 : -1}
                title={title}
                onClick={onSelect}
                {...stylex.props(styles.select, strong && styles.selectStrong)}
              >
                {title}
              </button>
              {titleAfter === undefined ? null : (
                <span {...stylex.props(styles.titleAfter)}>{titleAfter}</span>
              )}
            </span>
            {below === undefined ? null : <span {...stylex.props(styles.below)}>{below}</span>}
            <span data-run-below="" {...stylex.props(styles.runBelow)}>
              {run}
            </span>
          </span>
          <span data-run-cell="" {...stylex.props(styles.runCell)}>
            {run}
          </span>
          <span {...stylex.props(styles.actionCell)}>{action}</span>
        </div>
      </div>
    </RowControlsContext>
  );
}

export function IssueGroupLabel({
  rowKey,
  name,
  count,
}: {
  rowKey: string;
  name: string;
  count: number;
}) {
  return (
    <div role="presentation" data-row-key={rowKey} {...stylex.props(styles.groupLabel)}>
      <span>{name}</span>
      <span {...stylex.props(styles.groupCount)}>{count}</span>
    </div>
  );
}

const NO_PHASES: ReadonlyMap<string, IssueGroupPhase> = new Map();

function prefersReducedMotion(): boolean {
  return (
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

export interface IssueGroupMotion {
  phases: ReadonlyMap<string, IssueGroupPhase>;
  toggle: (groupId: string, opening: boolean, childCount: number) => void;
  cancel: (groupId: string) => void;
}

export function useIssueGroupMotion(resetKey: string): IssueGroupMotion {
  const [stored, setStored] = useState(NO_PHASES);
  const [seenResetKey, setSeenResetKey] = useState(resetKey);
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  let phases = stored;
  if (seenResetKey !== resetKey) {
    setSeenResetKey(resetKey);
    setStored(NO_PHASES);
    phases = NO_PHASES;
  }

  const stopTimer = useCallback((groupId: string) => {
    const timer = timers.current.get(groupId);
    if (timer !== undefined) clearTimeout(timer);
    timers.current.delete(groupId);
  }, []);

  const settle = useCallback(
    (groupId: string) => {
      stopTimer(groupId);
      setStored((current) => {
        if (!current.has(groupId)) return current;
        const next = new Map(current);
        next.delete(groupId);
        return next;
      });
    },
    [stopTimer],
  );

  const toggle = useCallback(
    (groupId: string, opening: boolean, childCount: number) => {
      const phase = issueGroupPhaseFor(opening, prefersReducedMotion());
      if (phase === null) {
        settle(groupId);
        return;
      }
      stopTimer(groupId);
      setStored((current) => new Map(current).set(groupId, phase));
      const settleMs = issueGroupSettleMs({
        phase,
        childCount,
        openMs: motionTokenMs(motion.durationItemEnter),
        closeMs: motionTokenMs(motion.durationItemExit),
        lineEnterMs: motionTokenMs(motion.durationLineEnter),
        lineFadeMs: motionTokenMs(motion.durationLineFade),
      });
      timers.current.set(
        groupId,
        setTimeout(() => settle(groupId), settleMs),
      );
    },
    [settle, stopTimer],
  );

  useEffect(() => {
    const running = timers.current;
    return () => {
      for (const timer of running.values()) clearTimeout(timer);
      running.clear();
    };
  }, [resetKey]);

  return useMemo(() => ({ phases, toggle, cancel: settle }), [phases, toggle, settle]);
}

type IssueLineState = "still" | "before" | "shown" | "fading";

const IssueGroupBodyContext = createContext<{
  state: IssueLineState;
  staggered: boolean;
  childCount: number;
}>({ state: "still", staggered: false, childCount: 0 });

export function IssueGroupBody({
  phase,
  childCount,
  children,
}: {
  phase: IssueGroupPhase | undefined;
  childCount: number;
  children: ReactNode;
}) {
  const bodyRef = useRef<HTMLDivElement>(null);
  const [started, setStarted] = useState(phase !== "opening");
  const [staggered, setStaggered] = useState(phase === "opening");
  if (phase === "closing" && staggered) setStaggered(false);
  useLayoutEffect(() => {
    if (started) return;
    bodyRef.current?.getBoundingClientRect();
    setStarted(true);
  }, [started]);

  const moving = phase !== undefined;
  const closed = phase === "closing" || !started;
  const lines = moving && hasIssueLineMotion(childCount);
  let state: IssueLineState = "still";
  if (lines) state = !started ? "before" : phase === "closing" ? "fading" : "shown";
  const context = useMemo(() => ({ state, staggered, childCount }), [state, staggered, childCount]);
  return (
    <div
      ref={bodyRef}
      data-issue-group-body=""
      data-issue-group-moving={phase}
      inert={phase === "closing"}
      {...stylex.props(
        styles.groupBody,
        moving && styles.groupBodyMoving,
        phase === "opening" && styles.groupBodyOpening,
        phase === "closing" && styles.groupBodyClosing,
        closed && styles.groupBodyClosed,
      )}
    >
      <div {...stylex.props(styles.groupClip, moving && styles.groupClipMoving)}>
        <IssueGroupBodyContext.Provider value={context}>{children}</IssueGroupBodyContext.Provider>
      </div>
    </div>
  );
}

export function IssueGroupLine({ index, children }: { index: number; children: ReactNode }) {
  const { state, staggered, childCount } = useContext(IssueGroupBodyContext);
  const delay = state === "shown" && staggered ? issueLineDelayMs(index, childCount) : 0;
  return (
    <div
      data-issue-line={state}
      {...(state === "still" ? {} : { style: { transitionDelay: `${delay}ms` } })}
      {...stylex.props(
        styles.line,
        state === "before" && styles.lineBefore,
        state === "shown" && styles.lineShown,
        state === "fading" && styles.lineFading,
      )}
    >
      {children}
    </div>
  );
}

const REDUCED_MOTION = "@media (prefers-reduced-motion: reduce)";
const overlayed = { position: "relative", zIndex: 1 } as const;

const styles = stylex.create({
  chevron: { display: "inline-flex", transform: "rotate(0deg)" },
  chevronDown: { transform: "rotate(90deg)" },
  chevronMoving: {
    transitionProperty: "transform",
    transitionDuration: { default: motion.durationFast, [REDUCED_MOTION]: "0s" },
    transitionTimingFunction: motion.easeOut,
  },
  groupBody: {
    display: "grid",
    flexShrink: 0,
    gridTemplateColumns: "minmax(0, 1fr)",
    gridTemplateRows: "1fr",
    minWidth: 0,
  },
  groupBodyMoving: {
    paddingBottom: space.s1,
    marginBottom: space.s2,
    borderBottomLeftRadius: radius.card,
    borderBottomRightRadius: radius.card,
    backgroundColor: colors.bgCard,
    transitionProperty: "grid-template-rows",
    transitionTimingFunction: motion.easeOut,
  },
  groupBodyOpening: {
    transitionDuration: { default: motion.durationItemEnter, [REDUCED_MOTION]: "0s" },
  },
  groupBodyClosing: {
    transitionDuration: { default: motion.durationItemExit, [REDUCED_MOTION]: "0s" },
  },
  groupBodyClosed: { gridTemplateRows: "0fr" },
  groupClip: { display: "flex", flexDirection: "column", minWidth: 0, minHeight: 0 },
  groupClipMoving: { overflow: "hidden" },
  line: { display: "flow-root" },
  lineBefore: { opacity: 0, transform: `translateY(calc(-1 * ${space.s1}))` },
  lineShown: {
    opacity: 1,
    transform: "none",
    transitionProperty: "opacity, transform",
    transitionDuration: { default: motion.durationLineEnter, [REDUCED_MOTION]: "0s" },
    transitionTimingFunction: motion.easeOut,
  },
  lineFading: {
    opacity: 0,
    transitionProperty: "opacity",
    transitionDuration: { default: motion.durationLineFade, [REDUCED_MOTION]: "0s" },
    transitionTimingFunction: motion.easeOut,
  },
  frame: { display: "flex", flexDirection: "column", minWidth: 0, containerType: "inline-size" },
  list: { display: "flex", flexDirection: "column", minWidth: 0 },
  grid: {
    display: "grid",
    alignItems: "center",
    columnGap: space.s3,
    paddingInline: space.s3,
  },
  gridIndented: {
    gridTemplateColumns: {
      default: `${size.issueLeadColumn} ${size.ticketKeyColumn} minmax(0, 1fr) ${size.lastRunColumn} ${size.rowActionColumn}`,
      [breakpoints.issueRowFolded]: `${size.issueLeadColumn} ${size.issueKeyNarrowColumn} minmax(0, 1fr) auto`,
    },
  },
  gridFlat: {
    gridTemplateColumns: {
      default: `${size.issueStateIcon} ${size.ticketKeyColumn} minmax(0, 1fr) ${size.lastRunColumn} ${size.rowActionColumn}`,
      [breakpoints.issueRowFolded]: `${size.issueStateIcon} ${size.issueKeyNarrowColumn} minmax(0, 1fr) auto`,
    },
  },
  head: {
    flexShrink: 0,
    height: size.tableHeadHeight,
    marginBottom: space.s2,
    marginInline: space.s1,
    color: colors.textTertiary,
    fontSize: fontSize.small,
  },
  rowSlot: { display: "flow-root", paddingInline: space.s1 },
  row: {
    position: "relative",
    minHeight: size.rowMinHeight,
    paddingBlock: space.s2,
    borderRadius: radius.control,
    backgroundColor: { default: "transparent", ":hover": colors.bgHover },
    color: colors.textTertiary,
    transitionProperty: "background-color",
    transitionDuration: motion.durationFast,
    transitionTimingFunction: motion.easeOut,
  },
  skeletonRow: { height: size.rowMinHeight },
  skeletonBar: {
    height: space.s3,
    borderRadius: radius.control,
    backgroundColor: colors.skeleton,
  },
  skeletonIcon: {
    width: size.issueStateIcon,
    height: size.issueStateIcon,
    borderRadius: radius.full,
  },
  skeletonKey: { width: "60%" },
  skeletonRun: {
    width: "60%",
    display: { default: "block", [breakpoints.issueRowFolded]: "none" },
  },
  rowInCard: { backgroundColor: { default: "transparent", ":hover": colors.bgCardHover } },
  rowSelected: {
    backgroundColor: { default: colors.bgSelected, ":hover": colors.bgSelected },
    boxShadow: `inset 0 0 0 1px ${colors.borderSelected}`,
  },
  lead: { ...overlayed, display: "flex", alignItems: "center", minWidth: 0 },
  iconSlot: { display: "inline-flex", flexShrink: 0 },
  iconPastToggle: { marginInlineStart: `calc(${size.issueToggle} + ${space.s1})` },
  disclosure: {
    ...overlayed,
    display: "inline-flex",
    flexShrink: 0,
    alignItems: "center",
    justifyContent: "center",
    width: size.issueToggle,
    height: size.issueToggle,
    marginInlineEnd: space.s1,
    padding: 0,
    borderWidth: 0,
    borderRadius: radius.pill,
    backgroundColor: { default: "transparent", ":hover": colors.bgCardHover },
    color: colors.textSecondary,
    cursor: "pointer",
    outline: { default: "none", ":focus-visible": `2px solid ${colors.accentText}` },
    "::before": {
      content: "''",
      position: "absolute",
      inset: `calc((${size.issueToggle} - ${size.control}) / 2)`,
      borderRadius: radius.pill,
    },
  },
  keyCell: {
    minWidth: 0,
    overflow: "hidden",
    color: colors.textTertiary,
    fontSize: fontSize.small,
    fontVariantNumeric: "tabular-nums",
    whiteSpace: "nowrap",
    textOverflow: "ellipsis",
  },
  titleCell: { display: "flex", flexDirection: "column", gap: space.px2, minWidth: 0 },
  titleLine: { display: "flex", alignItems: "center", gap: space.s2, minWidth: 0 },
  select: {
    flexShrink: 1,
    minWidth: 0,
    padding: 0,
    overflow: "hidden",
    borderWidth: 0,
    backgroundColor: "transparent",
    color: colors.textPrimary,
    fontFamily: "inherit",
    fontSize: fontSize.body,
    fontWeight: fontWeight.medium,
    textAlign: "start",
    whiteSpace: "nowrap",
    textOverflow: "ellipsis",
    cursor: "pointer",
    outline: "none",
    "::before": {
      content: "''",
      position: "absolute",
      inset: 0,
      borderRadius: radius.control,
      outline: { default: "none", ":focus-visible": `2px solid ${colors.accentText}` },
      outlineOffset: -2,
    },
  },
  selectStrong: { fontWeight: fontWeight.semibold },
  titleAfter: {
    ...overlayed,
    display: "inline-flex",
    flexShrink: 0,
    alignItems: "center",
    gap: space.s1,
    color: colors.textTertiary,
    fontSize: fontSize.small,
    fontVariantNumeric: "tabular-nums",
  },
  below: {
    overflow: "hidden",
    color: colors.textTertiary,
    fontSize: fontSize.small,
    whiteSpace: "nowrap",
    textOverflow: "ellipsis",
  },
  runBelow: {
    display: { default: "none", [breakpoints.issueRowFolded]: "block" },
    overflow: "hidden",
    fontSize: fontSize.small,
    whiteSpace: "nowrap",
    textOverflow: "ellipsis",
  },
  runCell: {
    display: { default: "block", [breakpoints.issueRowFolded]: "none" },
    minWidth: 0,
    overflow: "hidden",
    fontSize: fontSize.small,
    whiteSpace: "nowrap",
    textOverflow: "ellipsis",
  },
  actionCell: { ...overlayed, display: "inline-flex", justifyContent: "flex-end", minWidth: 0 },
  toggleGroup: {
    display: "inline-flex",
    flexShrink: 0,
    gap: space.px2,
    marginInlineStart: "auto",
  },
  toggle: {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    width: size.control,
    height: size.control,
    padding: 0,
    borderWidth: 0,
    borderRadius: radius.control,
    backgroundColor: { default: "transparent", ":hover": colors.bgHover },
    color: colors.textTertiary,
    cursor: "pointer",
    outline: { default: "none", ":focus-visible": `2px solid ${colors.accentText}` },
  },
  togglePressed: {
    backgroundColor: { default: colors.bgSelected, ":hover": colors.bgSelected },
    color: colors.textPrimary,
  },
  groupLabel: {
    display: "flex",
    alignItems: "center",
    gap: space.s2,
    paddingTop: space.s3,
    paddingBottom: space.s2,
    paddingInline: `calc(${space.s1} + ${space.s3})`,
    color: colors.textSecondary,
    fontSize: fontSize.small,
    fontWeight: fontWeight.medium,
  },
  groupCount: { color: colors.textTertiary, fontVariantNumeric: "tabular-nums" },
});

const iconIndent = stylex.create({
  none: { marginInlineStart: 0 },
  top: { marginInlineStart: 0 },
  child: { marginInlineStart: `calc(${size.issueToggle} + ${space.s1} + ${space.s3})` },
});

const surfaceSlot = stylex.create({
  none: {},
  first: {
    paddingTop: space.s1,
    borderTopLeftRadius: radius.card,
    borderTopRightRadius: radius.card,
    backgroundColor: colors.bgCard,
  },
  middle: { backgroundColor: colors.bgCard },
  last: {
    paddingBottom: space.s1,
    borderBottomLeftRadius: radius.card,
    borderBottomRightRadius: radius.card,
    backgroundColor: colors.bgCard,
    marginBottom: space.s2,
  },
  only: {
    paddingBlock: space.s1,
    borderRadius: radius.card,
    backgroundColor: colors.bgCard,
    marginBottom: space.s2,
  },
});
