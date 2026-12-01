import * as stylex from "@stylexjs/stylex";
import { useId } from "react";
import type { ReactNode } from "react";
import { Chip, LinkChip } from "./chip";
import type { QuestionRefItem } from "./question-form";
import { textStyles } from "./text";
import { colors, space } from "../tokens.stylex";

export interface HumanCheckBriefLabels {
  checks: string;
  risk: string;
  refs: string;
}

export interface HumanCheckBriefProps {
  headline: string;
  rest: ReadonlyArray<ReactNode>;
  checks: ReadonlyArray<ReactNode>;
  risk: ReadonlyArray<ReactNode>;
  refs: ReadonlyArray<QuestionRefItem>;
  labels: HumanCheckBriefLabels;
}

export function HumanCheckBrief({
  headline,
  rest,
  checks,
  risk,
  refs,
  labels,
}: HumanCheckBriefProps) {
  const checksId = useId();
  const riskId = useId();
  return (
    <div data-human-check-brief="" {...stylex.props(styles.brief)}>
      {headline === "" ? null : (
        <p {...stylex.props(textStyles("heading"), styles.text)}>{headline}</p>
      )}
      {rest.map((paragraph, index) => (
        <p key={index} {...stylex.props(textStyles("body"), styles.text, styles.secondary)}>
          {paragraph}
        </p>
      ))}
      {checks.length === 0 ? null : (
        <section aria-labelledby={checksId} {...stylex.props(styles.part)}>
          <span id={checksId} {...stylex.props(textStyles("label"))}>
            {labels.checks}
          </span>
          <ul {...stylex.props(styles.list)}>
            {checks.map((check, index) => (
              <li key={index} {...stylex.props(textStyles("body"), styles.item)}>
                <span aria-hidden="true" {...stylex.props(styles.dash)}>
                  –
                </span>
                <span>{check}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {risk.length === 0 ? null : (
        <section aria-labelledby={riskId} {...stylex.props(styles.part)}>
          <span id={riskId} {...stylex.props(textStyles("label"))}>
            {labels.risk}
          </span>
          {risk.map((line, index) => (
            <p key={index} {...stylex.props(textStyles("body"), styles.text)}>
              {line}
            </p>
          ))}
        </section>
      )}
      {refs.length === 0 ? null : (
        <ul aria-label={labels.refs} {...stylex.props(styles.refs)}>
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
      )}
    </div>
  );
}

const styles = stylex.create({
  brief: { display: "flex", flexDirection: "column", gap: space.s3, minWidth: 0 },
  text: { margin: 0, whiteSpace: "pre-line", overflowWrap: "anywhere" },
  secondary: { color: colors.textSecondary },
  part: { display: "flex", flexDirection: "column", gap: space.s1, minWidth: 0 },
  list: {
    display: "flex",
    flexDirection: "column",
    gap: space.s1,
    margin: 0,
    padding: 0,
    listStyle: "none",
  },
  item: {
    display: "grid",
    gridTemplateColumns: "auto minmax(0, 1fr)",
    columnGap: space.s2,
    overflowWrap: "anywhere",
  },
  dash: { color: colors.textTertiary },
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
