import * as stylex from "@stylexjs/stylex";
import {
  createContext,
  use,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { motion, space } from "../tokens.stylex";

export interface ExpandProps {
  open: boolean;
  children: ReactNode;
}

export const EXPAND_EXIT_MS = 160;

const ExpandOpenContext = createContext(true);

export function useExpandOpen(): boolean {
  return use(ExpandOpenContext);
}

export function Expand({ open, children }: ExpandProps) {
  const parentOpen = use(ExpandOpenContext);
  const ref = useRef<HTMLDivElement>(null);
  const [mounted, setMounted] = useState(open);
  const [grown, setGrown] = useState(open);
  const [kept, setKept] = useState<ReactNode>(open ? children : null);
  useLayoutEffect(() => {
    if (!open) {
      setGrown(false);
      return;
    }
    if (!mounted) {
      setMounted(true);
      return;
    }
    if (grown) return;
    ref.current?.getBoundingClientRect();
    setGrown(true);
  }, [open, mounted, grown]);
  useEffect(() => {
    if (open) setKept(children);
  }, [open, children]);
  useEffect(() => {
    if (open || !mounted) return undefined;
    const timer = setTimeout(() => {
      setMounted(false);
      setKept(null);
    }, EXPAND_EXIT_MS);
    return () => clearTimeout(timer);
  }, [open, mounted]);
  if (!mounted && !open) return null;
  return (
    <div
      ref={ref}
      data-expand={grown ? "open" : "closed"}
      {...(open ? {} : { inert: true, "aria-hidden": true })}
      {...stylex.props(styles.frame, grown ? styles.frameOpen : styles.frameClosed)}
    >
      <div {...stylex.props(styles.clip)}>
        <div {...stylex.props(styles.content, grown ? styles.contentOpen : styles.contentClosed)}>
          <ExpandOpenContext value={open && parentOpen}>{open ? children : kept}</ExpandOpenContext>
        </div>
      </div>
    </div>
  );
}

const REDUCED = "@media (prefers-reduced-motion: reduce)";

const styles = stylex.create({
  frame: {
    display: "grid",
    gridTemplateColumns: "minmax(0, 1fr)",
    transitionProperty: "grid-template-rows",
    transitionTimingFunction: motion.easeOut,
  },
  frameOpen: {
    gridTemplateRows: "1fr",
    transitionDuration: { default: motion.durationItemEnter, [REDUCED]: "0s" },
  },
  frameClosed: {
    gridTemplateRows: "0fr",
    transitionDuration: { default: motion.durationItemExit, [REDUCED]: "0s" },
  },
  clip: {
    minHeight: 0,
    overflow: "clip",
    overflowClipMargin: space.px6,
  },
  content: {
    transitionProperty: "opacity",
    transitionTimingFunction: motion.easeOut,
  },
  contentOpen: {
    opacity: 1,
    transitionDuration: {
      default: motion.durationItemEnter,
      [REDUCED]: motion.durationReducedFade,
    },
  },
  contentClosed: {
    opacity: 0,
    transitionDuration: { default: motion.durationItemExit, [REDUCED]: motion.durationReducedFade },
  },
});
