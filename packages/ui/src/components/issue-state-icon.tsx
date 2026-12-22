import * as stylex from "@stylexjs/stylex";
import { Tooltip } from "./tooltip";
import { colors } from "../tokens.stylex";

export const ISSUE_STATE_KINDS = ["todo", "in-progress", "done", "canceled"] as const;
export type IssueStateKind = (typeof ISSUE_STATE_KINDS)[number];

const RING_RADIUS = 6;
const RING_LENGTH = 2 * Math.PI * RING_RADIUS;

export function IssueStateIcon({ kind, label }: { kind: IssueStateKind; label: string }) {
  return (
    <Tooltip
      content={label}
      labelsTrigger
      render={
        <span
          role="img"
          aria-label={label}
          data-issue-state={kind}
          {...stylex.props(styles.stateIcon)}
        />
      }
    >
      <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none">
        <circle cx="8" cy="8" r={RING_RADIUS} stroke="currentColor" strokeWidth="1.5" />
        {kind === "in-progress" ? <path d="M8 4.5a3.5 3.5 0 0 1 0 7z" fill="currentColor" /> : null}
        {kind === "done" ? (
          <path
            d="M5.25 8.25l1.9 1.9 3.6-4"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ) : null}
        {kind === "canceled" ? (
          <path
            d="M6 6l4 4M10 6l-4 4"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
        ) : null}
      </svg>
    </Tooltip>
  );
}

export function ProgressRing({
  done,
  total,
  label,
}: {
  done: number;
  total: number;
  label: string;
}) {
  const share = total === 0 ? 0 : Math.min(done / total, 1);
  const finished = total > 0 && done >= total;
  return (
    <Tooltip
      content={label}
      labelsTrigger
      render={
        <span
          role="img"
          aria-label={label}
          data-progress={`${done}/${total}`}
          data-progress-done={finished ? "" : undefined}
          {...stylex.props(styles.stateIcon)}
        />
      }
    >
      <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none">
        <circle cx="8" cy="8" r={RING_RADIUS} strokeWidth="2" {...stylex.props(styles.ringTrack)} />
        <circle
          cx="8"
          cy="8"
          r={RING_RADIUS}
          strokeWidth="2"
          strokeLinecap="round"
          strokeDasharray={`${share * RING_LENGTH} ${RING_LENGTH}`}
          transform="rotate(-90 8 8)"
          opacity={share === 0 ? 0 : 1}
          {...stylex.props(styles.ringFill)}
        />
        {finished ? (
          <path
            d="M5.25 8.25l1.9 1.9 3.6-4"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            {...stylex.props(styles.ringCheck)}
          />
        ) : null}
      </svg>
    </Tooltip>
  );
}

const styles = stylex.create({
  stateIcon: { display: "inline-flex", flexShrink: 0, color: colors.textSecondary },
  ringTrack: { stroke: colors.meterTrack },
  ringFill: { stroke: colors.meterFill },
  ringCheck: { stroke: colors.meterFill },
});
