import * as stylex from "@stylexjs/stylex";
import { colors, motion, radius, size } from "../tokens.stylex";

export type SpinnerTone = "quiet" | "accent" | "current";

export function Spinner({ tone = "quiet" }: { tone?: SpinnerTone }) {
  return <span aria-hidden="true" data-spinner="" {...stylex.props(styles.ring, tones[tone])} />;
}

const spin = stylex.keyframes({ to: { transform: "rotate(360deg)" } });

const styles = stylex.create({
  ring: {
    display: "inline-block",
    flexShrink: 0,
    width: size.icon,
    height: size.icon,
    boxSizing: "border-box",
    borderWidth: 2,
    borderStyle: "solid",
    borderRadius: radius.full,
    animationName: { default: "none", "@media (prefers-reduced-motion: no-preference)": spin },
    animationDuration: motion.durationSpin,
    animationTimingFunction: "linear",
    animationIterationCount: "infinite",
  },
});

const tones = stylex.create({
  quiet: { borderColor: colors.borderStrong, borderTopColor: "transparent" },
  accent: { borderColor: colors.accent, borderTopColor: "transparent" },
  current: { borderColor: "currentColor", borderTopColor: "transparent" },
});
