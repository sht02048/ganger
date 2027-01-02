import * as stylex from "@stylexjs/stylex";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { useId, useState, type ReactNode } from "react";
import { cx } from "../cx";
import { colors, fontSize, motion, radius, size, space } from "../tokens.stylex";
import { Expand } from "./expand";
import { focusStyles } from "./focus";
import {
  CheckFailedIcon,
  CheckPassedIcon,
  ChevronDownIcon,
  ExternalIcon,
  UnknownIcon,
} from "./icons";
import { Spinner } from "./spinner";
import { VisuallyHidden } from "./visually-hidden";

export type CheckRunState = "fail" | "pending" | "pass" | "unknown";

export interface CheckRunItem {
  id: string;
  name: string;
  state: CheckRunState;
  href: string | null;
}

export interface CheckRunListProps {
  unsettled: ReadonlyArray<CheckRunItem>;
  passed: ReadonlyArray<CheckRunItem>;
  passedSummary: string;
  rest?: string | null;
  stateLabels: Record<CheckRunState, string>;
  newTabLabel: string;
}

export function CheckRunList({
  unsettled,
  passed,
  passedSummary,
  rest = null,
  stateLabels,
  newTabLabel,
}: CheckRunListProps) {
  const [open, setOpen] = useState(false);
  const passedId = useId();
  const row = (item: CheckRunItem) => (
    <li key={item.id}>
      <CheckRunRow item={item} stateLabel={stateLabels[item.state]} newTabLabel={newTabLabel} />
    </li>
  );
  return (
    <div {...stylex.props(styles.root)}>
      {unsettled.length === 0 ? null : <ul {...stylex.props(styles.list)}>{unsettled.map(row)}</ul>}
      {passed.length === 0 ? null : (
        <>
          <SdkButton
            aria-expanded={open}
            {...(open ? { "aria-controls": passedId } : {})}
            onClick={() => setOpen((shown) => !shown)}
            className={cx(styles.row, styles.hover, styles.summary, focusStyles.ringInset)}
          >
            <CheckRunIcon state="pass" />
            <span {...stylex.props(styles.name)}>{passedSummary}</span>
            <span {...stylex.props(styles.chevron, open && styles.chevronOpen)}>
              <ChevronDownIcon />
            </span>
          </SdkButton>
          <Expand open={open}>
            <ul id={passedId} {...stylex.props(styles.list)}>
              {passed.map(row)}
            </ul>
          </Expand>
        </>
      )}
      {rest === null ? null : <p {...stylex.props(styles.rest)}>{rest}</p>}
    </div>
  );
}

function CheckRunRow({
  item,
  stateLabel,
  newTabLabel,
}: {
  item: CheckRunItem;
  stateLabel: string;
  newTabLabel: string;
}) {
  const content: ReactNode = (
    <>
      <CheckRunIcon state={item.state} />
      <VisuallyHidden>{stateLabel} </VisuallyHidden>
      <span title={item.name} {...stylex.props(styles.name)}>
        {item.name}
      </span>
    </>
  );
  if (item.href === null) {
    return (
      <span data-check-run={item.state} {...stylex.props(styles.row)}>
        {content}
      </span>
    );
  }
  return (
    <a
      data-check-run={item.state}
      href={item.href}
      target="_blank"
      rel="noreferrer"
      {...stylex.props(styles.row, styles.hover, focusStyles.ringInset)}
    >
      {content}
      <VisuallyHidden> ({newTabLabel})</VisuallyHidden>
      <span {...stylex.props(styles.external)}>
        <ExternalIcon />
      </span>
    </a>
  );
}

function CheckRunIcon({ state }: { state: CheckRunState }) {
  return (
    <span aria-hidden="true" {...stylex.props(styles.icon, state === "fail" && styles.iconFail)}>
      <CheckRunGlyph state={state} />
    </span>
  );
}

function CheckRunGlyph({ state }: { state: CheckRunState }) {
  switch (state) {
    case "fail":
      return <CheckFailedIcon />;
    case "pending":
      return <Spinner tone="accent" />;
    case "pass":
      return <CheckPassedIcon />;
    case "unknown":
      return <UnknownIcon />;
  }
}

const styles = stylex.create({
  root: { display: "flex", flexDirection: "column", minWidth: 0 },
  list: { margin: 0, padding: 0, listStyle: "none", minWidth: 0 },
  row: {
    position: "relative",
    display: "flex",
    alignItems: "center",
    gap: space.s2,
    boxSizing: "border-box",
    width: "100%",
    minWidth: 0,
    minHeight: size.panelListRow,
    paddingBlock: 0,
    paddingInline: space.s3,
    borderWidth: 0,
    borderRadius: radius.control,
    backgroundColor: "transparent",
    color: colors.textPrimary,
    font: "inherit",
    fontSize: fontSize.ui,
    textAlign: "start",
    textDecorationLine: "none",
  },
  hover: {
    backgroundColor: {
      default: "transparent",
      ":hover": { default: null, "@media (hover: hover)": colors.bgHover },
    },
    transitionProperty: "background-color",
    transitionDuration: motion.durationFast,
    transitionTimingFunction: motion.easeOut,
  },
  summary: {
    color: {
      default: colors.textTertiary,
      ":hover": { default: null, "@media (hover: hover)": colors.textSecondary },
    },
    fontVariantNumeric: "tabular-nums",
    cursor: "pointer",
  },
  name: {
    flexGrow: 1,
    minWidth: 0,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  icon: {
    display: "inline-flex",
    flexShrink: 0,
    alignItems: "center",
    justifyContent: "center",
    width: size.checkRunIcon,
    color: colors.textTertiary,
  },
  iconFail: { color: colors.problem },
  external: { display: "inline-flex", flexShrink: 0, color: colors.textTertiary },
  chevron: {
    display: "inline-flex",
    flexShrink: 0,
    transitionProperty: "transform",
    transitionDuration: {
      default: motion.durationFast,
      "@media (prefers-reduced-motion: reduce)": "0s",
    },
    transitionTimingFunction: motion.easeOut,
  },
  chevronOpen: { transform: "rotate(180deg)" },
  rest: {
    margin: 0,
    paddingBlock: space.s2,
    paddingInline: space.s3,
    color: colors.textTertiary,
    fontSize: fontSize.ui,
    fontVariantNumeric: "tabular-nums",
  },
});
