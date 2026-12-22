import * as stylex from "@stylexjs/stylex";
import { capacityText, type CapacityTone } from "./capacity-bar";
import { colors, fontSize, radius, space } from "../tokens.stylex";

export const CAPACITY_CELLS_MAX = 8;

export interface CapacityCellsProps {
  used: number;
  total: number;
  label: string;
  tone?: CapacityTone;
  overflow?: "number" | "meter";
}

export function showsCapacityCells(total: number): boolean {
  return total > 0 && total <= CAPACITY_CELLS_MAX;
}

export function CapacityCells({
  used,
  total,
  label,
  tone = "progress",
  overflow = "number",
}: CapacityCellsProps) {
  const filled = Math.min(Math.max(used, 0), total);
  const over = overCount(used, total);
  const cells = showsCapacityCells(total + over);
  const meter = !cells && overflow === "meter" && total > 0;
  return (
    <span
      role="img"
      aria-label={label}
      data-tone={tone}
      data-cells={cells ? "shown" : meter ? "meter" : "number-only"}
      {...stylex.props(styles.root)}
    >
      {meter ? (
        <span aria-hidden="true" data-capacity-meter {...stylex.props(styles.meter)}>
          <span
            {...stylex.props(styles.meterFill, usedTone[tone], meterWidth.of(filled / total))}
          />
        </span>
      ) : null}
      {cells ? (
        <span aria-hidden="true" {...stylex.props(styles.cells)}>
          {Array.from({ length: total + over }, (_, index) => {
            const state = cellState(index, filled, total);
            return (
              <span
                key={index}
                data-cell={state}
                {...stylex.props(
                  styles.cell,
                  state === "free" ? styles.free : usedTone[tone],
                  state === "over" && styles.over,
                )}
              />
            );
          })}
        </span>
      ) : null}
      <span aria-hidden="true" {...stylex.props(styles.text)}>
        {capacityText(used, total)}
      </span>
    </span>
  );
}

type CellState = "used" | "free" | "over";

function overCount(used: number, total: number): number {
  return total > 0 ? Math.max(0, used - total) : 0;
}

function cellState(index: number, filled: number, total: number): CellState {
  if (index >= total) return "over";
  return index < filled ? "used" : "free";
}

export const CAPACITY_TRACK_MAX = 32;

export function showsCapacityTrack(total: number): boolean {
  return total > 0 && total <= CAPACITY_TRACK_MAX;
}

export function CapacityTrack({
  used,
  total,
  label,
  tone = "progress",
}: Omit<CapacityCellsProps, "overflow">) {
  const over = overCount(used, total);
  if (!showsCapacityTrack(total + over)) return null;
  const filled = Math.min(Math.max(used, 0), total);
  return (
    <span
      role="img"
      aria-label={label}
      data-tone={tone}
      {...stylex.props(styles.track, trackColumns.of(total + over))}
    >
      {Array.from({ length: total + over }, (_, index) => {
        const state = cellState(index, filled, total);
        return (
          <span
            key={index}
            aria-hidden="true"
            data-cell={state}
            {...stylex.props(
              styles.trackCell,
              state !== "free" && trackUsedTone[tone],
              state === "over" && styles.trackCellOver,
            )}
          />
        );
      })}
    </span>
  );
}

const trackColumns = stylex.create({
  of: (count: number) => ({ gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))` }),
});

const meterWidth = stylex.create({
  of: (share: number) => ({ width: `${share * 100}%` }),
});

const styles = stylex.create({
  meter: {
    display: "block",
    flexShrink: 0,
    width: 84,
    height: 6,
    overflow: "hidden",
    borderRadius: radius.full,
    backgroundColor: colors.meterTrack,
  },
  meterFill: {
    display: "block",
    height: "100%",
    borderRadius: radius.full,
    borderWidth: 0,
  },
  track: { display: "grid", gap: space.s1, minWidth: 0 },
  trackCell: { height: 6, borderRadius: radius.full, backgroundColor: colors.meterTrack },
  trackCellOver: {
    backgroundColor: "transparent",
    boxShadow: `inset 0 0 0 1px ${colors.problem}`,
  },
  root: {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: space.s2,
    minWidth: 0,
  },
  cells: {
    display: "inline-flex",
    alignItems: "center",
    gap: space.px2,
    flexShrink: 0,
  },
  cell: {
    boxSizing: "border-box",
    width: 10,
    height: 10,
    borderRadius: 2,
    borderWidth: 1,
    borderStyle: "solid",
  },
  free: {
    borderColor: colors.borderStrong,
    backgroundColor: "transparent",
  },
  over: {
    borderColor: colors.problem,
    borderStyle: "dashed",
    backgroundColor: "transparent",
  },
  text: {
    flexShrink: 0,
    color: colors.textSecondary,
    fontSize: fontSize.ui,
    fontVariantNumeric: "tabular-nums",
  },
});

const trackUsedTone = stylex.create({
  progress: { backgroundColor: colors.progress },
  problem: { backgroundColor: colors.problem },
});

const usedTone = stylex.create({
  progress: { borderColor: colors.progress, backgroundColor: colors.progress },
  problem: { borderColor: colors.problem, backgroundColor: colors.problem },
});
