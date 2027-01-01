import * as stylex from "@stylexjs/stylex";
import { Component, createRef, type ReactNode } from "react";
import { cx } from "../cx";
import { breakpoints, colors, motion, space } from "../tokens.stylex";
import { canAnimate, prefersReducedMotion } from "./motion";
import { motionTokenEasing, motionTokenMs } from "./motion-token";

const STACKED_QUERY = breakpoints.teamStacked.replace("@media ", "");
const OUTSIDE = "translateX(24px)";

export interface SlidingPaneProps {
  id: string;
  label: string;
  open: boolean;
  shownWhenStacked: boolean;
  children: ReactNode;
}

export class SlidingPane extends Component<SlidingPaneProps> {
  private readonly pane = createRef<HTMLElement>();
  private leaving: HTMLElement | null = null;
  private entering: Animation | null = null;

  override getSnapshotBeforeUpdate(previous: SlidingPaneProps): null {
    if (previous.open && !this.props.open) this.leave();
    return null;
  }

  override componentDidUpdate(previous: SlidingPaneProps): void {
    if (!previous.open && this.props.open) this.enter();
  }

  override componentWillUnmount(): void {
    this.dropLeaving();
  }

  private moves(): boolean {
    return canAnimate() && !prefersReducedMotion() && !window.matchMedia(STACKED_QUERY).matches;
  }

  private enter(): void {
    this.dropLeaving();
    if (!this.moves()) return;
    this.entering =
      this.pane.current?.animate(
        { opacity: [0, 1], transform: [OUTSIDE, "none"] },
        {
          duration: motionTokenMs(motion.durationPaneOpen),
          easing: motionTokenEasing(motion.easeOut),
          fill: "backwards",
        },
      ) ?? null;
  }

  private leave(): void {
    this.dropLeaving();
    const pane = this.pane.current;
    if (pane === null || !this.moves()) return;
    const box = pane.getBoundingClientRect();
    this.entering?.cancel();
    this.entering = null;
    const copy = document.createElement("div");
    copy.className = cx(styles.surface, styles.leaving);
    copy.dataset["leavingPane"] = "";
    copy.inert = true;
    copy.ariaHidden = "true";
    for (const child of pane.childNodes) copy.append(child.cloneNode(true));
    for (const named of copy.querySelectorAll("[id]")) named.removeAttribute("id");
    Object.assign(copy.style, {
      left: `${box.left}px`,
      top: `${box.top}px`,
      width: `${box.width}px`,
      height: `${box.height}px`,
    });
    document.body.append(copy);
    copy.scrollTop = pane.scrollTop;
    this.leaving = copy;
    const drop = () => {
      copy.remove();
      if (this.leaving === copy) this.leaving = null;
    };
    copy
      .animate(
        { opacity: [1, 0], transform: ["none", OUTSIDE] },
        {
          duration: motionTokenMs(motion.durationPaneClose),
          easing: motionTokenEasing(motion.easeOut),
          fill: "forwards",
        },
      )
      .finished.then(drop, drop);
  }

  private dropLeaving(): void {
    this.leaving?.remove();
    this.leaving = null;
  }

  override render(): ReactNode {
    const { id, label, open, shownWhenStacked, children } = this.props;
    return (
      <aside
        ref={this.pane}
        id={id}
        aria-label={label}
        data-pane-open={open}
        {...stylex.props(
          styles.surface,
          styles.pane,
          !open && styles.closed,
          !shownWhenStacked && (open ? styles.stackedHidden : styles.hidden),
        )}
      >
        {children}
      </aside>
    );
  }
}

const styles = stylex.create({
  surface: {
    boxSizing: "border-box",
    minWidth: 0,
    minHeight: 0,
    flexShrink: 0,
    overflowX: "hidden",
    overflowY: { default: "auto", [breakpoints.teamStacked]: "visible" },
    padding: { default: space.s5, [breakpoints.teamStacked]: space.s4 },
    borderInlineStartWidth: { default: 1, [breakpoints.teamStacked]: 0 },
    borderInlineStartStyle: "solid",
    borderInlineStartColor: colors.borderSubtle,
    backgroundColor: colors.bgCanvas,
    scrollbarWidth: "thin",
  },
  pane: { order: { default: null, [breakpoints.teamStacked]: -1 } },
  closed: { display: { default: "none", [breakpoints.teamStacked]: "block" } },
  hidden: { display: "none" },
  stackedHidden: { display: { default: "block", [breakpoints.teamStacked]: "none" } },
  leaving: {
    position: "fixed",
    zIndex: 16,
    margin: 0,
    overflowY: "hidden",
    pointerEvents: "none",
  },
});
