import * as stylex from "@stylexjs/stylex";
import { useId } from "react";
import type { ReactNode } from "react";
import { Chip, LinkChip } from "./chip";
import type { QuestionRefItem } from "./question-form";
import { textStyles } from "./text";
import { colors, fonts, fontWeight, radius, space } from "../tokens.stylex";

export interface HumanCheckBriefLabels {
  checks: string;
  effect: string;
  undo: string;
  refs: string;
}

export type HumanCheckStatusLook = "result" | "commit";

export interface HumanCheckStatusLine {
  text: ReactNode;
  look: HumanCheckStatusLook;
}

export interface HumanCheckCheckLine {
  text: ReactNode;
  note: ReactNode | null;
}

export interface HumanCheckBriefProps {
  headline: string;
  rest: ReadonlyArray<ReactNode>;
  status: ReadonlyArray<HumanCheckStatusLine>;
  checks: ReadonlyArray<HumanCheckCheckLine>;
  effect: ReadonlyArray<ReactNode>;
  undo: ReadonlyArray<ReactNode>;
  risk: ReadonlyArray<ReactNode>;
  refs: ReadonlyArray<QuestionRefItem>;
  labels: HumanCheckBriefLabels;
}

const STATUS_MARK: Record<HumanCheckStatusLook, string> = { result: "✓", commit: "#" };

export function HumanCheckBrief({
  headline,
  rest,
  status,
  checks,
  effect,
  undo,
  risk,
  refs,
  labels,
}: HumanCheckBriefProps) {
  const checksId = useId();
  const refsId = useId();
  const boxed = effect.length > 0 || undo.length > 0 || risk.length > 0;
  return (
    <div data-human-check-brief="" {...stylex.props(styles.brief)}>
      {headline === "" && rest.length === 0 ? null : (
        <div {...stylex.props(styles.lead)}>
          {headline === "" ? null : (
            <p {...stylex.props(textStyles("heading"), styles.text)}>{headline}</p>
          )}
          {rest.map((paragraph, index) => (
            <p key={index} {...stylex.props(textStyles("body"), styles.text, styles.secondary)}>
              {paragraph}
            </p>
          ))}
        </div>
      )}
      {status.length === 0 ? null : (
        <ul data-human-check-status="" {...stylex.props(styles.list)}>
          {status.map((line, index) => (
            <li
              key={index}
              data-status-look={line.look}
              {...stylex.props(
                line.look === "commit" ? textStyles("meta") : textStyles("body"),
                styles.statusLine,
                line.look === "commit" && styles.commitLine,
              )}
            >
              <span
                aria-hidden="true"
                {...stylex.props(
                  styles.mark,
                  line.look === "commit" ? styles.commitMark : styles.passMark,
                )}
              >
                {STATUS_MARK[line.look]}
              </span>
              <span>{line.text}</span>
            </li>
          ))}
        </ul>
      )}
      {boxed ? (
        <div data-human-check-effect="" {...stylex.props(styles.box)}>
          <BoxPart label={labels.effect} lines={effect} />
          <BoxPart label={labels.undo} lines={undo} />
          {risk.map((line, index) => (
            <p key={index} {...stylex.props(textStyles("ui"), styles.text, styles.secondary)}>
              {line}
            </p>
          ))}
        </div>
      ) : null}
      {checks.length === 0 ? null : (
        <section aria-labelledby={checksId} {...stylex.props(styles.part)}>
          <span id={checksId} {...stylex.props(textStyles("label"))}>
            {labels.checks}
          </span>
          <ol {...stylex.props(styles.list, styles.checks)}>
            {checks.map((check, index) => (
              <li key={index} {...stylex.props(textStyles("body"), styles.checkItem)}>
                <span aria-hidden="true" {...stylex.props(textStyles("meta"), styles.number)}>
                  {index + 1}
                </span>
                <span {...stylex.props(styles.checkText)}>
                  <span>{check.text}</span>
                  {check.note === null ? null : (
                    <span data-check-note="" {...stylex.props(textStyles("meta"), styles.note)}>
                      {check.note}
                    </span>
                  )}
                </span>
              </li>
            ))}
          </ol>
        </section>
      )}
      {refs.length === 0 ? null : (
        <section aria-labelledby={refsId} {...stylex.props(styles.part)}>
          <span id={refsId} {...stylex.props(textStyles("label"))}>
            {labels.refs}
          </span>
          <ul aria-labelledby={refsId} {...stylex.props(styles.refs)}>
            {refs.map((ref, index) => (
              <li key={index} {...stylex.props(styles.refItem)}>
                {ref.href === null ? (
                  <Chip wrapText>{ref.text}</Chip>
                ) : (
                  <LinkChip href={ref.href} title={ref.href}>
                    {ref.text}
                  </LinkChip>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function BoxPart({ label, lines }: { label: string; lines: ReadonlyArray<ReactNode> }) {
  if (lines.length === 0) return null;
  return (
    <div {...stylex.props(styles.boxPart)}>
      <span {...stylex.props(textStyles("label"))}>{label}</span>
      {lines.map((line, index) => (
        <p key={index} {...stylex.props(textStyles("ui"), styles.text, styles.secondary)}>
          {line}
        </p>
      ))}
    </div>
  );
}

const styles = stylex.create({
  brief: { display: "flex", flexDirection: "column", gap: space.s4, minWidth: 0 },
  lead: { display: "flex", flexDirection: "column", gap: space.s1, minWidth: 0 },
  text: { margin: 0, whiteSpace: "pre-line", overflowWrap: "anywhere" },
  secondary: { color: colors.textSecondary },
  part: { display: "flex", flexDirection: "column", gap: space.s2, minWidth: 0 },
  list: {
    display: "flex",
    flexDirection: "column",
    gap: space.s2,
    margin: 0,
    padding: 0,
    listStyle: "none",
  },
  statusLine: {
    display: "grid",
    gridTemplateColumns: `${space.s4} minmax(0, 1fr)`,
    columnGap: space.s2,
    alignItems: "baseline",
    overflowWrap: "anywhere",
  },
  commitLine: { color: colors.textTertiary, fontFamily: fonts.mono },
  mark: { textAlign: "center" },
  passMark: { color: colors.progress, fontWeight: fontWeight.semibold },
  commitMark: { color: colors.textTertiary },
  box: {
    display: "flex",
    flexDirection: "column",
    gap: space.s2,
    padding: space.s3,
    borderRadius: radius.control,
    backgroundColor: colors.bgControl,
    minWidth: 0,
  },
  boxPart: { display: "flex", flexDirection: "column", gap: space.px2, minWidth: 0 },
  checks: { gap: space.s3 },
  checkItem: {
    display: "grid",
    gridTemplateColumns: `${space.s5} minmax(0, 1fr)`,
    columnGap: space.s3,
    alignItems: "start",
    overflowWrap: "anywhere",
  },
  number: {
    display: "grid",
    placeItems: "center",
    width: space.s5,
    height: space.s5,
    borderRadius: radius.full,
    backgroundColor: colors.bgControl,
    color: colors.textSecondary,
  },
  checkText: { display: "flex", flexDirection: "column", gap: space.px2, minWidth: 0 },
  note: { color: colors.textTertiary },
  refs: {
    display: "flex",
    flexWrap: "wrap",
    gap: space.px6,
    margin: 0,
    padding: 0,
    listStyle: "none",
  },
  refItem: { display: "flex", minWidth: 0 },
});
