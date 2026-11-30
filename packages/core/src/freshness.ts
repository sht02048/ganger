export const RECONNECT_DELAYS_MS = [1_000, 2_000, 5_000, 15_000, 30_000, 60_000] as const;

const LAST_RECONNECT_DELAY_MS = 60_000;

export function reconnectDelayMs(failures: number): number {
  const index = Math.min(Math.max(0, Math.floor(failures)), RECONNECT_DELAYS_MS.length - 1);
  return RECONNECT_DELAYS_MS[index] ?? LAST_RECONNECT_DELAY_MS;
}

export interface RevealTiming {
  delayMs: number;
  minShownMs: number;
  lingerMs: number;
}

export const OUTAGE_REVEAL: RevealTiming = { delayMs: 5_000, minShownMs: 2_000, lingerMs: 1_000 };

export const REFRESH_REVEAL: RevealTiming = { delayMs: 400, minShownMs: 400, lingerMs: 0 };

export type CalmReveal =
  | { kind: "idle" }
  | { kind: "active"; since: number }
  | { kind: "settling"; since: number; endedAt: number };

export const CALM_IDLE: CalmReveal = { kind: "idle" };

function shownFrom(since: number, timing: RevealTiming): number {
  return since + timing.delayMs;
}

function hiddenFrom(state: { since: number; endedAt: number }, timing: RevealTiming): number {
  return Math.max(
    state.endedAt + timing.lingerMs,
    shownFrom(state.since, timing) + timing.minShownMs,
  );
}

export function calmRevealShown(state: CalmReveal, now: number, timing: RevealTiming): boolean {
  switch (state.kind) {
    case "idle":
      return false;
    case "active":
      return now >= shownFrom(state.since, timing);
    case "settling":
      return now < hiddenFrom(state, timing);
  }
}

export function calmRevealStarted(
  state: CalmReveal,
  now: number,
  timing: RevealTiming,
  immediate = false,
): CalmReveal {
  const since = immediate ? now - timing.delayMs : now;
  switch (state.kind) {
    case "idle":
      return { kind: "active", since };
    case "active":
      return state.since <= since ? state : { kind: "active", since };
    case "settling":
      return calmRevealShown(state, now, timing)
        ? { kind: "active", since: state.since }
        : { kind: "active", since };
  }
}

export function calmRevealEnded(state: CalmReveal, now: number, timing: RevealTiming): CalmReveal {
  switch (state.kind) {
    case "idle":
    case "settling":
      return state;
    case "active":
      return calmRevealShown(state, now, timing)
        ? { kind: "settling", since: state.since, endedAt: now }
        : CALM_IDLE;
  }
}

export function calmRevealNextChangeAt(
  state: CalmReveal,
  now: number,
  timing: RevealTiming,
): number | null {
  switch (state.kind) {
    case "idle":
      return null;
    case "active": {
      const at = shownFrom(state.since, timing);
      return now < at ? at : null;
    }
    case "settling": {
      const at = hiddenFrom(state, timing);
      return now < at ? at : null;
    }
  }
}
