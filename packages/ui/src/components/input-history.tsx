import * as stylex from "@stylexjs/stylex";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { useId, useState } from "react";
import type { ReactNode } from "react";
import { cx } from "../cx";
import { colors, fontSize, fontWeight, size, space } from "../tokens.stylex";
import { Button } from "./button";
import { surfaceStyles } from "./card";
import { CodeBlock } from "./code-block";
import { focusStyles } from "./focus";
import { ChevronDownIcon, HumanCheckIcon, PermissionIcon, QuestionIcon } from "./icons";
import { PanelSection } from "./panel-section";
import { textStyles } from "./text";
import { VisuallyHidden } from "./visually-hidden";

export type InputHistoryKind = "question" | "human-check" | "permission";

export interface InputHistoryLine {
  text: string;
  picked?: boolean;
}

export interface InputHistoryRequest {
  text: string;
  code: boolean;
}

export interface InputHistoryEntry {
  id: string;
  kind: InputHistoryKind;
  kindLabel: string;
  title: string;
  time: ReactNode;
  answer: string;
  request?: InputHistoryRequest | null;
  lines?: ReadonlyArray<InputHistoryLine>;
}

export interface InputHistoryLabels {
  title: string;
  count: string;
  answer: string;
  picked: string;
  more: (hidden: number) => string;
}

export interface InputHistoryProps {
  entries: ReadonlyArray<InputHistoryEntry>;
  labels: InputHistoryLabels;
  divided?: boolean;
  visible?: number;
}

export const INPUT_HISTORY_VISIBLE = 5;

export function InputHistory({
  entries,
  labels,
  divided = false,
  visible = INPUT_HISTORY_VISIBLE,
}: InputHistoryProps) {
  const [all, setAll] = useState(false);
  const shown = all ? entries : entries.slice(0, visible);
  const hidden = entries.length - shown.length;
  return (
    <div data-input-history="" {...stylex.props(styles.history)}>
      {divided ? <hr {...stylex.props(styles.divider)} /> : null}
      <PanelSection title={labels.title} count={labels.count}>
        <ol {...stylex.props(styles.list)}>
          {shown.map((entry) => (
            <li key={`${entry.kind}:${entry.id}`} data-input-history-entry={entry.kind}>
              <HistoryRow entry={entry} labels={labels} />
            </li>
          ))}
        </ol>
        {hidden > 0 ? (
          <span {...stylex.props(styles.more)}>
            <Button variant="ghost" compact onClick={() => setAll(true)}>
              {labels.more(hidden)}
            </Button>
          </span>
        ) : null}
      </PanelSection>
    </div>
  );
}

function KindIcon({ kind }: { kind: InputHistoryKind }) {
  switch (kind) {
    case "question":
      return <QuestionIcon size={14} />;
    case "human-check":
      return <HumanCheckIcon size={14} />;
    case "permission":
      return <PermissionIcon size={14} />;
  }
}

function HistoryRow({ entry, labels }: { entry: InputHistoryEntry; labels: InputHistoryLabels }) {
  const [expanded, setExpanded] = useState(false);
  const bodyId = useId();
  const lines = entry.lines ?? [];
  return (
    <div {...stylex.props(surfaceStyles("card"), styles.row)}>
      <SdkButton
        aria-expanded={expanded}
        {...(expanded ? { "aria-controls": bodyId } : {})}
        onClick={() => setExpanded((open) => !open)}
        className={cx(styles.summary, focusStyles.ringInset)}
      >
        <span
          role="img"
          aria-label={entry.kindLabel}
          data-input-kind={entry.kind}
          {...stylex.props(
            styles.kind,
            entry.kind === "human-check" ? styles.check : styles.answer,
          )}
        >
          <KindIcon kind={entry.kind} />
        </span>
        <span title={entry.title} {...stylex.props(styles.title)}>
          {entry.title}
        </span>
        <span {...stylex.props(styles.time)}>{entry.time}</span>
        <span {...stylex.props(styles.chevron, expanded && styles.chevronOpen)}>
          <ChevronDownIcon />
        </span>
        <span {...stylex.props(styles.answerLine)}>
          {labels.answer} <span {...stylex.props(styles.answerValue)}>{entry.answer}</span>
        </span>
      </SdkButton>
      {expanded ? (
        <div id={bodyId} {...stylex.props(styles.body)}>
          {entry.request === undefined || entry.request === null ? null : entry.request.code ? (
            <CodeBlock>{entry.request.text}</CodeBlock>
          ) : (
            <p {...stylex.props(textStyles("ui"), styles.request)}>{entry.request.text}</p>
          )}
          {lines.length === 0 ? null : (
            <ul {...stylex.props(styles.lines)}>
              {lines.map((line, index) => (
                <li
                  key={index}
                  {...(line.picked === true ? { "data-picked": "" } : {})}
                  {...stylex.props(styles.line, line.picked === true && styles.linePicked)}
                >
                  <span
                    aria-hidden="true"
                    {...stylex.props(styles.mark, line.picked === true && styles.markPicked)}
                  />
                  {line.picked === true ? (
                    <VisuallyHidden>{`${labels.picked} `}</VisuallyHidden>
                  ) : null}
                  <span {...stylex.props(styles.lineText)}>{line.text}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}
    </div>
  );
}

const styles = stylex.create({
  history: { display: "flex", flexDirection: "column", gap: space.s5, minWidth: 0 },
  divider: {
    width: "100%",
    margin: 0,
    borderWidth: 0,
    borderTopWidth: 1,
    borderTopStyle: "solid",
    borderTopColor: colors.borderSubtle,
  },
  list: {
    display: "flex",
    flexDirection: "column",
    gap: space.px6,
    margin: 0,
    padding: 0,
    listStyle: "none",
    minWidth: 0,
  },
  row: { padding: 0, overflow: "hidden", minWidth: 0 },
  summary: {
    display: "grid",
    gridTemplateColumns: `${size.icon} minmax(0, 1fr) auto ${size.icon}`,
    alignItems: "center",
    columnGap: space.s2,
    rowGap: space.px2,
    width: "100%",
    paddingBlock: space.s2,
    paddingInline: space.s3,
    borderWidth: 0,
    backgroundColor: {
      default: "transparent",
      ":hover": { default: null, "@media (hover: hover)": colors.bgCardHover },
    },
    color: colors.textPrimary,
    font: "inherit",
    textAlign: "start",
    cursor: "pointer",
  },
  kind: { display: "inline-flex", gridColumn: 1, gridRow: 1 },
  answer: { color: colors.answer },
  check: { color: colors.check },
  title: {
    gridColumn: 2,
    gridRow: 1,
    minWidth: 0,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    fontSize: fontSize.ui,
    fontWeight: fontWeight.medium,
  },
  time: {
    gridColumn: 3,
    gridRow: 1,
    color: colors.textTertiary,
    fontSize: fontSize.small,
    whiteSpace: "nowrap",
    fontVariantNumeric: "tabular-nums",
  },
  chevron: {
    display: "inline-flex",
    gridColumn: 4,
    gridRow: 1,
    color: colors.textTertiary,
  },
  chevronOpen: { transform: "rotate(180deg)" },
  answerLine: {
    gridColumn: "2 / 5",
    gridRow: 2,
    minWidth: 0,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    color: colors.textTertiary,
    fontSize: fontSize.small,
  },
  answerValue: { color: colors.textSecondary, fontWeight: fontWeight.medium },
  body: {
    display: "flex",
    flexDirection: "column",
    gap: space.s2,
    paddingBlock: space.s2,
    paddingInlineStart: `calc(${space.s3} + ${size.icon} + ${space.s2})`,
    paddingInlineEnd: space.s3,
    borderTopWidth: 1,
    borderTopStyle: "solid",
    borderTopColor: colors.borderSubtle,
    minWidth: 0,
  },
  request: {
    margin: 0,
    color: colors.textSecondary,
    whiteSpace: "pre-line",
    overflowWrap: "anywhere",
  },
  lines: {
    display: "flex",
    flexDirection: "column",
    gap: space.s1,
    margin: 0,
    padding: 0,
    listStyle: "none",
    minWidth: 0,
  },
  line: {
    display: "flex",
    alignItems: "baseline",
    gap: space.px6,
    color: colors.textTertiary,
    fontSize: fontSize.small,
    minWidth: 0,
  },
  linePicked: { color: colors.textPrimary },
  mark: {
    flexShrink: 0,
    width: size.dot,
    height: size.dot,
    borderRadius: "50%",
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: colors.borderStrong,
    transform: "translateY(-1px)",
  },
  markPicked: { borderColor: colors.answer, backgroundColor: colors.answer },
  lineText: { minWidth: 0, whiteSpace: "pre-line", overflowWrap: "anywhere" },
  more: { display: "flex", paddingTop: space.s1 },
});
