import * as stylex from "@stylexjs/stylex";
import { useEffect, useState } from "react";
import { textStyles } from "./text";
import { motion } from "../tokens.stylex";

export type SaveState = "idle" | "saving" | "saved" | "reverted";

export interface SaveStatusLabels {
  saving: string;
  saved: string;
  reverted: string;
}

export interface SaveStatusProps {
  state: SaveState;
  labels: SaveStatusLabels;
  live?: boolean;
  note?: string | null;
  reserveWidth?: boolean;
}

export const SAVED_VISIBLE_MS = 2000;
export const SAVED_FADE_MS = 150;

type SavedPhase = "shown" | "fading" | "gone";

function useSavedPhase(state: SaveState): SavedPhase {
  const [phase, setPhase] = useState<SavedPhase>("shown");
  useEffect(() => {
    setPhase("shown");
    if (state !== "saved") return undefined;
    const fade = setTimeout(() => setPhase("fading"), SAVED_VISIBLE_MS);
    const gone = setTimeout(() => setPhase("gone"), SAVED_VISIBLE_MS + SAVED_FADE_MS);
    return () => {
      clearTimeout(fade);
      clearTimeout(gone);
    };
  }, [state]);
  return phase;
}

export function SaveStatus({
  state,
  labels,
  live = false,
  note = null,
  reserveWidth = false,
}: SaveStatusProps) {
  const phase = useSavedPhase(state);
  const visible = state !== "idle" && !(state === "saved" && phase === "gone");
  const shownState = note === null ? state : "idle";
  const status = (
    <span
      {...(live ? { role: "status" } : {})}
      data-save-state={note === null && visible ? state : "idle"}
      {...stylex.props(
        textStyles("meta", shownState === "reverted" ? "problem" : undefined),
        styles.status,
        reserveWidth && styles.stack,
        shownState === "saved" && phase === "fading" && styles.fading,
      )}
    >
      {note ?? (state === "idle" || !visible ? null : labels[state])}
    </span>
  );
  if (!reserveWidth) return status;
  const reserved = [labels.saving, labels.saved, labels.reverted, ...(note === null ? [] : [note])];
  return (
    <span data-save-status-slot="" {...stylex.props(styles.slot)}>
      {reserved.map((text) => (
        <span
          key={text}
          aria-hidden="true"
          data-reserve={text}
          {...stylex.props(textStyles("meta"), styles.stack, styles.reserved)}
        />
      ))}
      {status}
    </span>
  );
}

const styles = stylex.create({
  status: {
    opacity: 1,
    transitionProperty: "opacity",
    transitionDuration: motion.durationReducedFade,
    transitionTimingFunction: motion.easeOut,
  },
  fading: { opacity: 0 },
  slot: { display: "inline-grid" },
  stack: { gridArea: "1 / 1" },
  reserved: { visibility: "hidden", "::before": { content: "attr(data-reserve)" } },
});
