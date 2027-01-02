import * as stylex from "@stylexjs/stylex";
import { Component, createRef, type ReactNode } from "react";
import { breakpoints, shadow, space } from "../tokens.stylex";
import { Button } from "./button";
import { focusStyles } from "./focus";
import { prefersReducedMotion } from "./motion";

const END_WITHIN_PX = 40;

export interface BoardScrollerProps {
  label: string;
  newest: number;
  jumpLabel: string;
  notice?: ReactNode;
  children: ReactNode;
}

interface Place {
  atEnd: boolean;
  post: { seq: string; offset: number } | null;
}

interface State {
  unseen: boolean;
}

export class BoardScroller extends Component<BoardScrollerProps, State, Place | null> {
  override state: State = { unseen: false };
  private readonly scroller = createRef<HTMLDivElement>();
  private readonly content = createRef<HTMLDivElement>();
  private readonly spare = createRef<HTMLDivElement>();
  private place: Place = { atEnd: true, post: null };
  private hidden = false;
  private observer: ResizeObserver | null = null;

  override componentDidMount(): void {
    this.toEnd();
    this.place = this.placeNow() ?? this.place;
    const scroller = this.scroller.current;
    if (scroller === null) return;
    this.observer = new ResizeObserver(() => this.settle(this.place, false));
    this.observer.observe(scroller);
  }

  override componentWillUnmount(): void {
    this.observer?.disconnect();
  }

  override getSnapshotBeforeUpdate(): Place | null {
    return this.placeNow();
  }

  override componentDidUpdate(previous: BoardScrollerProps, _: State, before: Place | null): void {
    if (previous === this.props) return;
    const place = before ?? this.place;
    const arrived = previous.newest < this.props.newest;
    this.settle(place, arrived);
    if (arrived && !place.atEnd && !this.state.unseen) this.setState({ unseen: true });
  }

  private settle(place: Place, arrived: boolean): void {
    const scroller = this.scroller.current;
    if (scroller === null || scroller.clientHeight === 0) {
      this.place = place;
      this.hidden = true;
      return;
    }
    const wasHidden = this.hidden;
    this.hidden = false;
    if (place.atEnd && (arrived || wasHidden)) this.toEnd();
    else this.hold(place);
    this.place = this.placeNow() ?? place;
  }

  private placeNow(): Place | null {
    const scroller = this.scroller.current;
    if (scroller === null || scroller.clientHeight === 0) return null;
    const top = scroller.getBoundingClientRect().top;
    const post = [...scroller.querySelectorAll<HTMLElement>("[data-post]")].find(
      (candidate) => candidate.getBoundingClientRect().bottom > top + 1,
    );
    return {
      atEnd: scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < END_WITHIN_PX,
      post:
        post === undefined
          ? null
          : {
              seq: post.dataset["post"] ?? "",
              offset: post.getBoundingClientRect().top - top,
            },
    };
  }

  private hold({ post }: Place): void {
    const scroller = this.scroller.current;
    const content = this.content.current;
    if (scroller === null || content === null || post === null) return;
    const found = content.querySelector(`[data-post="${CSS.escape(post.seq)}"]`);
    if (found === null) return;
    const moved =
      found.getBoundingClientRect().top - scroller.getBoundingClientRect().top - post.offset;
    const target = scroller.scrollTop + moved;
    this.spareBelow(target - Math.max(0, content.offsetHeight - scroller.clientHeight));
    if (Math.abs(target - scroller.scrollTop) > 0.5) scroller.scrollTop = target;
  }

  private spareBelow(height: number): void {
    const spare = this.spare.current;
    if (spare !== null) spare.style.height = height > 1 ? `${Math.ceil(height)}px` : "";
  }

  private toEnd(): void {
    this.spareBelow(0);
    const scroller = this.scroller.current;
    if (scroller !== null) scroller.scrollTop = scroller.scrollHeight;
  }

  private readonly onScroll = (): void => {
    const place = this.placeNow();
    if (place === null) return;
    this.place = place;
    if (place.atEnd && this.state.unseen) this.setState({ unseen: false });
  };

  private readonly jump = (): void => {
    const scroller = this.scroller.current;
    if (scroller === null) return;
    this.spareBelow(0);
    scroller.focus({ preventScroll: true });
    scroller.scrollTo({
      top: scroller.scrollHeight,
      behavior: prefersReducedMotion() ? "auto" : "smooth",
    });
    this.setState({ unseen: false });
  };

  override render(): ReactNode {
    return (
      <div {...stylex.props(styles.frame)}>
        {this.props.notice == null ? null : (
          <div {...stylex.props(styles.notice)}>{this.props.notice}</div>
        )}
        <div
          ref={this.scroller}
          role="region"
          aria-label={this.props.label}
          tabIndex={0}
          data-board-scroller=""
          onScroll={this.onScroll}
          {...stylex.props(styles.scroller, focusStyles.ringInset)}
        >
          <div ref={this.content} {...stylex.props(styles.content)}>
            {this.props.children}
          </div>
          <div ref={this.spare} aria-hidden="true" />
        </div>
        {this.state.unseen ? (
          <div data-board-jump="" {...stylex.props(styles.jump)}>
            <Button onClick={this.jump}>{this.props.jumpLabel}</Button>
          </div>
        ) : null}
      </div>
    );
  }
}

const styles = stylex.create({
  frame: {
    position: "relative",
    display: "flex",
    flexDirection: "column",
    flexGrow: 1,
    minHeight: 0,
    minWidth: 0,
  },
  scroller: {
    flexGrow: 1,
    flexBasis: 0,
    minHeight: 0,
    overflowX: "hidden",
    overflowY: "auto",
    scrollbarWidth: "thin",
  },
  content: {
    display: "flex",
    flexDirection: "column",
    gap: space.s4,
    minWidth: 0,
    paddingBlock: space.s4,
    paddingInline: { default: space.s6, [breakpoints.teamStacked]: space.s4 },
  },
  notice: { flexShrink: 0, paddingBlock: space.s2, paddingInline: space.s6 },
  jump: {
    position: "absolute",
    bottom: space.s4,
    left: "50%",
    borderRadius: space.s2,
    boxShadow: shadow.popover,
    transform: "translateX(-50%)",
  },
});
