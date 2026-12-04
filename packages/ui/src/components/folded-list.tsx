import * as stylex from "@stylexjs/stylex";
import { Fragment, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { space } from "../tokens.stylex";
import { Button } from "./button";

export interface FoldedListLabels {
  more: (hidden: number) => string;
  collapse: string;
}

export interface FoldedListGap {
  label: string;
  hidden: number;
  onExpand: () => void;
}

export interface FoldedListProps<T> {
  items: ReadonlyArray<T>;
  itemKey: (item: T) => string;
  renderItem: (item: T, place: { last: boolean }) => ReactNode;
  labels: FoldedListLabels;
  limit?: number;
  keepHead?: number;
  keepTail?: number;
  renderGap?: (gap: FoldedListGap) => ReactNode;
  renderCollapse?: (collapse: { label: string; onCollapse: () => void }) => ReactNode;
}

export const FOLDED_LIST_LIMIT = 6;
export const FOLDED_LIST_HEAD = 1;
export const FOLDED_LIST_TAIL = 3;

type Focus = "revealed" | "gap" | null;

export function FoldedList<T>({
  items,
  itemKey,
  renderItem,
  labels,
  limit = FOLDED_LIST_LIMIT,
  keepHead = FOLDED_LIST_HEAD,
  keepTail = FOLDED_LIST_TAIL,
  renderGap = DefaultGap,
  renderCollapse = DefaultCollapse,
}: FoldedListProps<T>) {
  const [open, setOpen] = useState(false);
  const [focus, setFocus] = useState<Focus>(null);
  const listRef = useRef<HTMLOListElement>(null);
  const foldable = items.length > Math.max(limit, keepHead + keepTail);
  const folded = foldable && !open;
  const hidden = folded ? items.length - keepHead - keepTail : 0;
  const head = folded ? items.slice(0, keepHead) : items;
  const tail = folded ? items.slice(items.length - keepTail) : [];
  useEffect(() => {
    if (focus === null) return;
    const list = listRef.current;
    const target =
      focus === "gap"
        ? list?.querySelector<HTMLElement>("[data-folded-gap] button")
        : list?.children.item(keepHead);
    if (target instanceof HTMLElement) {
      if (focus === "revealed" && !target.hasAttribute("tabindex")) target.tabIndex = -1;
      target.focus();
    }
    setFocus(null);
  }, [focus, keepHead]);
  const expand = () => {
    setOpen(true);
    setFocus("revealed");
  };
  const collapse = () => {
    setOpen(false);
    setFocus("gap");
  };
  const lastIndex = items.length - 1;
  return (
    <div data-folded-list={folded ? "folded" : "open"} {...stylex.props(styles.root)}>
      <ol ref={listRef} {...stylex.props(styles.list)}>
        {head.map((item, index) => (
          <Fragment key={itemKey(item)}>
            {renderItem(item, { last: !folded && index === lastIndex })}
          </Fragment>
        ))}
        {folded ? renderGap({ label: labels.more(hidden), hidden, onExpand: expand }) : null}
        {tail.map((item, index) => (
          <Fragment key={itemKey(item)}>
            {renderItem(item, { last: index === tail.length - 1 })}
          </Fragment>
        ))}
      </ol>
      {foldable && open ? renderCollapse({ label: labels.collapse, onCollapse: collapse }) : null}
    </div>
  );
}

function DefaultGap({ label, onExpand }: FoldedListGap) {
  return (
    <li data-folded-gap="">
      <Button variant="ghost" compact onClick={onExpand}>
        {label}
      </Button>
    </li>
  );
}

function DefaultCollapse({ label, onCollapse }: { label: string; onCollapse: () => void }) {
  return (
    <span {...stylex.props(styles.collapse)}>
      <Button variant="ghost" compact onClick={onCollapse}>
        {label}
      </Button>
    </span>
  );
}

const styles = stylex.create({
  root: { display: "flex", flexDirection: "column", alignItems: "stretch", minWidth: 0 },
  list: {
    display: "flex",
    flexDirection: "column",
    margin: 0,
    padding: 0,
    listStyle: "none",
    minWidth: 0,
  },
  collapse: { display: "flex", paddingTop: space.s1 },
});
