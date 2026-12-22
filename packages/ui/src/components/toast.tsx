import * as stylex from "@stylexjs/stylex";
import { Toast, ToastAction, ToastRegion, ToastTitle, toast } from "@ui-sdk/react/toast";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { cx } from "../cx";
import { buttonStyles, compactButtonStyle } from "./button";
import {
  colors,
  fontSize,
  fontWeight,
  lineHeight,
  motion,
  radius,
  shadow,
  size,
  space,
} from "../tokens.stylex";

export interface ToastActionOptions {
  label: string;
  onAction: () => void;
}

export const ACTION_TOAST_MS = 8000;

export function showToast(message: string, options?: { action: ToastActionOptions }): void {
  if (options === undefined) {
    toast(message);
    return;
  }
  toast(message, {
    duration: ACTION_TOAST_MS,
    action: { label: options.action.label, onAction: () => options.action.onAction() },
  });
}

export interface ToasterProps {
  label: string;
  pinned?: ReactNode;
}

export function Toaster({ label, pinned }: ToasterProps) {
  const [pinnedSlot, setPinnedSlot] = useState<HTMLDivElement | null>(null);
  const pinnedHeight = useHeight(pinnedSlot);
  useKeepFocusClear(pinnedSlot);
  const region = stylex.props(styles.region, pinnedHeight > 0 && lifted.above(pinnedHeight));
  return (
    <>
      <ToastRegion aria-label={label} className={region.className ?? ""} style={region.style ?? {}}>
        {() => (
          <Toast className={(s) => cx(styles.toast, s.front && styles.front)}>
            <ToastTitle className={cx(styles.title)} />
            <ToastAction
              data-variant="secondary"
              className={cx(...buttonStyles("secondary"), compactButtonStyle, styles.toastAction)}
            />
          </Toast>
        )}
      </ToastRegion>
      {pinned === undefined ? null : (
        <div ref={setPinnedSlot} data-slot="pinned-toast" {...stylex.props(styles.pinnedSlot)}>
          {pinned}
        </div>
      )}
    </>
  );
}

export const PINNED_TOAST_SPACE = "--pinned-toast-space";
export const TOAST_CLEAR_END = "--toast-clear-end";

const clearances = new Map<HTMLElement, number>();

function publishClearance(): void {
  const widest = Math.max(0, ...clearances.values());
  const root = document.documentElement;
  if (widest > 0) root.style.setProperty(TOAST_CLEAR_END, `${widest}px`);
  else root.style.removeProperty(TOAST_CLEAR_END);
}

export function sidePanelClearance(panel: DOMRect, viewportWidth: number): number {
  const touchesEnd = Math.abs(viewportWidth - panel.right) < 1;
  const besideContent = panel.width > 0 && panel.width * 2 <= viewportWidth;
  return touchesEnd && besideContent ? viewportWidth - panel.left : 0;
}

export function useToastClearance(panel: HTMLElement | null): void {
  useEffect(() => {
    if (panel === null) return;
    const measure = () => {
      clearances.set(
        panel,
        sidePanelClearance(panel.getBoundingClientRect(), document.documentElement.clientWidth),
      );
      publishClearance();
    };
    const settled = (event: Event) => {
      if (event.target === panel) measure();
    };
    measure();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(panel);
    window.addEventListener("resize", measure);
    panel.addEventListener("transitionend", settled);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", measure);
      panel.removeEventListener("transitionend", settled);
      clearances.delete(panel);
      publishClearance();
    };
  }, [panel]);
}

function useKeepFocusClear(slot: HTMLElement | null): void {
  useEffect(() => {
    if (slot === null) return;
    const root = document.documentElement;
    const reserve = () =>
      root.style.setProperty(PINNED_TOAST_SPACE, `${slot.getBoundingClientRect().height}px`);
    reserve();
    const observer = new ResizeObserver(reserve);
    observer.observe(slot);
    const reserved = new Map<HTMLElement, string>();
    const onFocus = (event: FocusEvent) => {
      const target = event.target;
      if (!(target instanceof HTMLElement) || slot.contains(target)) return;
      const covered = slot.getBoundingClientRect();
      const focused = target.getBoundingClientRect();
      const overlapsSideways = focused.right > covered.left && focused.left < covered.right;
      const hiddenBy = focused.bottom - covered.top;
      if (!overlapsSideways || hiddenBy <= 0) return;
      const scroller = scrollerOf(target);
      if (scroller === null) return;
      const lift = hiddenBy + covered.height / 4;
      const room = scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop;
      if (room < lift) {
        if (!reserved.has(scroller)) reserved.set(scroller, scroller.style.paddingBlockEnd);
        const current = getComputedStyle(scroller).paddingBlockEnd;
        scroller.style.paddingBlockEnd = `calc(${current} + ${lift - room}px)`;
      }
      scroller.scrollBy({ top: lift });
    };
    document.addEventListener("focusin", onFocus);
    return () => {
      observer.disconnect();
      document.removeEventListener("focusin", onFocus);
      root.style.removeProperty(PINNED_TOAST_SPACE);
      for (const [scroller, original] of reserved) scroller.style.paddingBlockEnd = original;
    };
  }, [slot]);
}

function scrollerOf(element: HTMLElement): HTMLElement | null {
  let outermost: HTMLElement | null = null;
  for (let parent = element.parentElement; parent !== null; parent = parent.parentElement) {
    const { overflowY } = getComputedStyle(parent);
    if (overflowY !== "auto" && overflowY !== "scroll") continue;
    if (parent.scrollHeight > parent.clientHeight) return parent;
    outermost = parent;
  }
  return outermost;
}

function useRestoreFocusOnClose(section: { current: HTMLElement | null }) {
  const returnTo = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const element = section.current;
    return () => {
      if (element === null || !element.contains(document.activeElement)) return;
      const target = returnTo.current;
      setTimeout(() => {
        if (target !== null && target.isConnected) {
          target.focus();
          return;
        }
        const main = document.querySelector("main");
        if (main === null) return;
        if (!main.hasAttribute("tabindex")) main.setAttribute("tabindex", "-1");
        main.focus();
      }, 0);
    };
  }, [section]);
  return (from: EventTarget | null) => {
    if (from instanceof HTMLElement && section.current?.contains(from) === false) {
      returnTo.current = from;
    }
  };
}

function useHeight(element: HTMLElement | null): number {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    if (element === null) {
      setHeight(0);
      return;
    }
    const measure = () => setHeight(element.getBoundingClientRect().height);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [element]);
  return height;
}

export interface PinnedToastProps {
  title: ReactNode;
  announcement: string;
  actions: ReactNode;
  children?: ReactNode;
}

export function PinnedToast({ title, announcement, actions, children }: PinnedToastProps) {
  const titleId = useId();
  const section = useRef<HTMLElement>(null);
  const rememberFocusOrigin = useRestoreFocusOnClose(section);
  const [announced, setAnnounced] = useState("");
  useEffect(() => {
    setAnnounced(announcement);
  }, [announcement]);
  return (
    <section
      ref={section}
      aria-labelledby={titleId}
      onFocus={(event) => rememberFocusOrigin(event.relatedTarget)}
      {...stylex.props(styles.pinned)}
    >
      <div {...stylex.props(styles.pinnedTitleRow)}>
        <span aria-hidden="true" {...stylex.props(styles.dot)} />
        <p id={titleId} {...stylex.props(styles.pinnedTitle)}>
          {title}
        </p>
      </div>
      {children === undefined ? null : <div {...stylex.props(styles.pinnedBody)}>{children}</div>}
      <div {...stylex.props(styles.pinnedActions)}>{actions}</div>
      <p role="status" {...stylex.props(styles.screenReaderOnly)}>
        {announced}
      </p>
    </section>
  );
}

const REDUCED = "@media (prefers-reduced-motion: reduce)";
const STARTING = ":is([data-starting-style])";
const ENDING = ":is([data-ending-style])";
const TOAST_OFFSET = "translateY(6px)";

const rise = stylex.keyframes({
  from: { opacity: 0, transform: TOAST_OFFSET },
  to: { opacity: 1, transform: "none" },
});

const styles = stylex.create({
  region: {
    position: "fixed",
    right: `calc(${space.s6} + var(${TOAST_CLEAR_END}, 0px))`,
    bottom: space.s6,
    zIndex: 300,
    width: 320,
    height: "var(--toast-front-height, 0px)",
  },
  pinnedSlot: {
    position: "fixed",
    right: space.s6,
    bottom: space.s6,
    zIndex: 300,
    width: 320,
    maxWidth: `calc(100vw - ${size.railWidth} - 2 * ${space.s6})`,
  },
  pinned: {
    display: "flex",
    flexDirection: "column",
    gap: space.s3,
    paddingBlock: space.s4,
    paddingInline: space.s4,
    borderRadius: radius.card,
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: "transparent",
    backgroundColor: colors.bgRaised,
    boxShadow: shadow.popover,
    color: colors.textPrimary,
    fontSize: fontSize.ui,
    lineHeight: lineHeight.normal,
    animationName: { default: rise, [REDUCED]: "none" },
    animationDuration: motion.durationToast,
    animationTimingFunction: motion.easeOut,
  },
  pinnedTitleRow: { display: "flex", alignItems: "center", gap: space.s2 },
  pinnedTitle: { margin: 0, fontWeight: fontWeight.semibold },
  pinnedBody: { color: colors.textSecondary },
  pinnedActions: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: space.s2 },
  dot: {
    flexShrink: 0,
    width: size.dot,
    height: size.dot,
    borderRadius: radius.full,
    backgroundColor: colors.accent,
  },
  screenReaderOnly: {
    position: "absolute",
    width: 1,
    height: 1,
    margin: -1,
    padding: 0,
    overflow: "hidden",
    clipPath: "inset(50%)",
    whiteSpace: "nowrap",
  },
  toast: {
    position: "absolute",
    insetInline: 0,
    bottom: 0,
    display: "flex",
    alignItems: "center",
    gap: space.s2,
    paddingBlock: space.s2,
    paddingInline: space.s4,
    borderRadius: radius.control,
    backgroundColor: colors.bgRaised,
    boxShadow: shadow.popover,
    color: colors.textPrimary,
    fontSize: fontSize.ui,
    opacity: 0,
    transform: {
      default: "none",
      [STARTING]: TOAST_OFFSET,
      [ENDING]: TOAST_OFFSET,
      [REDUCED]: "none",
    },
    transitionProperty: "opacity, transform",
    transitionDuration: { default: motion.durationToast, [REDUCED]: motion.durationReducedFade },
    transitionTimingFunction: motion.easeOut,
    userSelect: "none",
  },
  front: { opacity: { default: 1, [STARTING]: 0, [ENDING]: 0 } },
  title: { flexGrow: 1, margin: 0 },
  toastAction: { flexShrink: 0 },
});

const lifted = stylex.create({
  above: (height: number) => ({
    bottom: `calc(${space.s6} + ${space.s2} + ${height}px)`,
  }),
});
