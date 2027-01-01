import * as stylex from "@stylexjs/stylex";
import { avatar, colors, fontWeight, radius, size, space } from "../tokens.stylex";
import { toneDotStyles } from "./status-dot";
import type { StatusTone } from "./status-pill";

export const AGENT_ROW_STATES = ["working", "idle", "gone", "dead"] as const;

export type AgentRowState = (typeof AGENT_ROW_STATES)[number];

export const AGENT_STATE_TONES: Record<AgentRowState, StatusTone> = {
  working: "progress",
  idle: "idle",
  gone: "idle",
  dead: "problem",
};

export const AVATAR_HUES = [
  "ember",
  "amber",
  "moss",
  "green",
  "teal",
  "sky",
  "violet",
  "rose",
] as const;

export type AvatarHue = (typeof AVATAR_HUES)[number];

const HASH_STEP = 59;
const HASH_SPACE = 65_521;

export function avatarHueOf(name: string): AvatarHue {
  let hash = 0;
  for (const letter of name) hash = (hash * HASH_STEP + (letter.codePointAt(0) ?? 0)) % HASH_SPACE;
  return AVATAR_HUES[hash % AVATAR_HUES.length] ?? AVATAR_HUES[0];
}

const letters = new Intl.Segmenter(undefined, { granularity: "grapheme" });

function initialsOf(name: string): string {
  return [...letters.segment(name)]
    .slice(0, 2)
    .map(({ segment }) => segment)
    .join("")
    .toUpperCase();
}

export type AgentAvatarSize = "small" | "normal" | "large" | "pane";

export interface AgentAvatarProps {
  name: string;
  size?: AgentAvatarSize;
  state?: { value: AgentRowState; label?: string } | undefined;
}

export function AgentAvatar({ name, size: avatarSize = "normal", state }: AgentAvatarProps) {
  return (
    <span data-avatar={name} {...stylex.props(styles.frame, sizes[avatarSize])}>
      <span aria-hidden="true" {...stylex.props(styles.face, hues[avatarHueOf(name)])}>
        {initialsOf(name)}
      </span>
      {state === undefined ? null : (
        <span
          data-avatar-state={state.value}
          {...(state.label === undefined
            ? { "aria-hidden": true }
            : { role: "img", "aria-label": state.label })}
          {...stylex.props(styles.state)}
        >
          <span
            {...stylex.props(
              ...toneDotStyles(AGENT_STATE_TONES[state.value]),
              styles.dot,
              state.value === "gone" && styles.gone,
            )}
          />
        </span>
      )}
    </span>
  );
}

const STACK_LIMIT = 5;

export function AgentAvatarStack({ names }: { names: ReadonlyArray<string> }) {
  return (
    <span aria-hidden="true" data-avatar-stack="" {...stylex.props(styles.stack)}>
      {names.slice(0, STACK_LIMIT).map((name) => (
        <span key={name} {...stylex.props(styles.stacked)}>
          <AgentAvatar name={name} size="small" />
        </span>
      ))}
    </span>
  );
}

export function AgentBadge({ children }: { children: string }) {
  return (
    <span data-agent-badge="" {...stylex.props(styles.badge)}>
      {children}
    </span>
  );
}

const styles = stylex.create({
  frame: { position: "relative", display: "inline-flex", flexShrink: 0 },
  face: {
    display: "grid",
    placeItems: "center",
    width: "100%",
    height: "100%",
    borderRadius: radius.full,
    fontWeight: fontWeight.semibold,
    letterSpacing: "0.02em",
    lineHeight: 1,
  },
  state: {
    position: "absolute",
    insetInlineEnd: -2,
    bottom: -2,
    display: "flex",
    borderRadius: radius.full,
    backgroundColor: colors.bgPanel,
    boxShadow: `0 0 0 2px ${colors.bgPanel}`,
  },
  dot: { width: size.avatarDot, height: size.avatarDot },
  gone: { opacity: 0.4 },
  stack: { display: "inline-flex", flexShrink: 0 },
  stacked: {
    display: "inline-flex",
    marginInlineStart: { default: `calc(${space.s1} * -1)`, ":first-child": 0 },
    borderRadius: radius.full,
    boxShadow: `0 0 0 2px ${colors.bgRaised}`,
  },
  badge: {
    flexShrink: 0,
    paddingInline: space.s1,
    borderRadius: radius.pill,
    boxShadow: `inset 0 0 0 1px ${colors.borderStrong}`,
    color: colors.textTertiary,
    fontSize: avatar.badgeText,
    fontWeight: fontWeight.medium,
    lineHeight: 1.5,
  },
});

const sizes = stylex.create({
  small: { width: size.avatarSmall, height: size.avatarSmall, fontSize: avatar.smallText },
  normal: { width: size.avatar, height: size.avatar, fontSize: avatar.text },
  large: { width: size.avatarLarge, height: size.avatarLarge, fontSize: avatar.largeText },
  pane: { width: size.avatarPane, height: size.avatarPane, fontSize: avatar.paneText },
});

const hues = stylex.create({
  ember: { backgroundColor: avatar.emberSoft, color: avatar.ember },
  amber: { backgroundColor: avatar.amberSoft, color: avatar.amber },
  moss: { backgroundColor: avatar.mossSoft, color: avatar.moss },
  green: { backgroundColor: avatar.greenSoft, color: avatar.green },
  teal: { backgroundColor: avatar.tealSoft, color: avatar.teal },
  sky: { backgroundColor: avatar.skySoft, color: avatar.sky },
  violet: { backgroundColor: avatar.violetSoft, color: avatar.violet },
  rose: { backgroundColor: avatar.roseSoft, color: avatar.rose },
});
