import * as stylex from "@stylexjs/stylex";
import { useEffect, useId, useRef, useState } from "react";
import type { FormEvent, KeyboardEvent } from "react";
import type { AnswerDraft, DecisionDraft } from "./answer-draft";
import {
  answerToSend,
  decisionAnswer,
  decisionDraft,
  emptyDraft,
  pickChoice,
  pickOther,
  writeOther,
} from "./answer-draft";
import { Button } from "./button";
import { Disclosure } from "./disclosure";
import { Field, Textarea } from "./field";
import { focusStyles } from "./focus";
import { RadioGroup, RadioOption } from "./radio";
import { Spinner } from "./spinner";
import { toneDotStyles } from "./status-dot";
import { textStyles } from "./text";
import { VisuallyHidden } from "./visually-hidden";
import { colors, fontSize, fontWeight, radius, space } from "../tokens.stylex";

export interface QuestionChoiceItem {
  marker: string | null;
  text: string;
  answer: string;
  recommended?: boolean;
  plus?: string | null;
  minus?: string | null;
}

export interface QuestionRefItem {
  text: string;
  href: string | null;
}

export interface QuestionStructureLabels {
  reasons: string;
  effects: string;
  refs: string;
  source: string;
  recommended: string;
  noteLabel: string;
  notePlaceholder: string;
  preselected: string;
}

export interface QuestionStructureItem {
  reasons: ReadonlyArray<string>;
  refs: ReadonlyArray<QuestionRefItem>;
  source: string;
  labels: QuestionStructureLabels;
}

export interface QuestionFormLabels {
  other: string;
  otherLabel: string;
  otherPlaceholder: string;
  answerLabel: string;
  pick: string;
  empty: string;
  note: string;
  shortcut: string;
  send: string;
  sending: string;
  failed: string;
}

export interface QuestionFormProps {
  lead: ReadonlyArray<string>;
  choices: ReadonlyArray<QuestionChoiceItem>;
  after?: ReadonlyArray<string>;
  structure?: QuestionStructureItem;
  labels: QuestionFormLabels;
  onSend: (answer: string) => Promise<void>;
}

type SendState = "idle" | "sending" | "failed";

function pickOnEnter(pick: () => void) {
  return (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    pick();
  };
}

function sendOnCommandEnter(send: () => void) {
  return (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== "Enter" || !(event.metaKey || event.ctrlKey)) return;
    event.preventDefault();
    send();
  };
}

export function QuestionForm({ structure, ...props }: QuestionFormProps) {
  return structure === undefined ? (
    <ProseQuestionForm {...props} />
  ) : (
    <DecisionQuestionForm {...props} structure={structure} />
  );
}

function ProseQuestionForm({
  lead,
  choices,
  after = [],
  labels,
  onSend,
}: Omit<QuestionFormProps, "structure">) {
  const [draft, setDraft] = useState<AnswerDraft>(emptyDraft);
  const [state, setState] = useState<SendState>("idle");
  const [missing, setMissing] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const otherRef = useRef<HTMLTextAreaElement>(null);
  const name = useId();
  const leadId = useId();
  const hintId = useId();
  const problemId = useId();
  const free = choices.length === 0;
  const answers = choices.map((choice) => choice.answer);
  const answer = answerToSend(answers, free ? pickOther(draft) : draft);
  const sending = state === "sending";
  const otherPicked = draft.pick?.kind === "other";

  const writeAfterPick = useRef(false);

  useEffect(() => {
    if (!otherPicked) {
      writeAfterPick.current = false;
      return;
    }
    if (!writeAfterPick.current) return;
    writeAfterPick.current = false;
    otherRef.current?.focus();
  }, [otherPicked]);

  const change = (next: (draft: AnswerDraft) => AnswerDraft) => {
    setMissing(false);
    setDraft(next);
  };

  const pickOtherToWrite = () => {
    if (otherPicked) {
      otherRef.current?.focus();
      return;
    }
    writeAfterPick.current = true;
    change(pickOther);
  };

  const send = () => {
    if (sending) return;
    if (answer === null) {
      setMissing(true);
      (
        otherRef.current ??
        formRef.current?.querySelector<HTMLElement>("textarea, input[type=radio]")
      )?.focus();
      return;
    }
    setState("sending");
    onSend(answer).then(
      () => setState("idle"),
      () => setState("failed"),
    );
  };
  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    send();
  };
  const onTextKeyDown = sendOnCommandEnter(send);
  const writing = free || otherPicked;
  const hint = writing ? labels.shortcut : draft.pick === null ? labels.pick : labels.note;
  const problem =
    state === "failed" ? labels.failed : missing ? (writing ? labels.empty : labels.pick) : null;
  const describedBy = `${problemId} ${hintId}`;

  return (
    <form ref={formRef} onSubmit={onSubmit} data-question="" {...stylex.props(styles.form)}>
      <div id={leadId} {...stylex.props(styles.paragraphs)}>
        {lead.map((paragraph, index) => (
          <p key={index} {...stylex.props(textStyles("body"), styles.paragraph)}>
            {paragraph}
          </p>
        ))}
      </div>
      <fieldset disabled={sending} {...stylex.props(styles.fieldset)}>
        {free ? (
          <Field label={labels.answerLabel}>
            <Textarea
              name="answer"
              rows={3}
              value={draft.otherText}
              placeholder={labels.otherPlaceholder}
              aria-describedby={`${leadId} ${describedBy}`}
              onValueChange={(text) => change((d) => writeOther(d, text))}
              onKeyDown={onTextKeyDown}
            />
          </Field>
        ) : (
          <>
            <RadioGroup labelledBy={leadId}>
              {choices.map((choice, index) => (
                <RadioOption
                  key={`${index}:${choice.answer}`}
                  name={name}
                  value={String(index)}
                  checked={draft.pick?.kind === "choice" && draft.pick.index === index}
                  onCheck={() => change((d) => pickChoice(d, index))}
                  onKeyDown={pickOnEnter(() => change((d) => pickChoice(d, index)))}
                >
                  {choice.marker === null ? (
                    choice.text
                  ) : (
                    <span {...stylex.props(styles.marked)}>
                      <span {...stylex.props(styles.marker)}>{choice.marker}</span>{" "}
                      <span>{choice.text}</span>
                    </span>
                  )}
                </RadioOption>
              ))}
              <span
                onPointerDown={() => (writeAfterPick.current = true)}
                {...stylex.props(styles.contents)}
              >
                <RadioOption
                  name={name}
                  value="other"
                  checked={otherPicked}
                  onCheck={() => change(pickOther)}
                  onKeyDown={pickOnEnter(pickOtherToWrite)}
                >
                  {labels.other}
                </RadioOption>
              </span>
            </RadioGroup>
            {after.length === 0 ? null : (
              <div {...stylex.props(styles.paragraphs)}>
                {after.map((paragraph, index) => (
                  <p
                    key={index}
                    {...stylex.props(textStyles("ui"), styles.paragraph, styles.after)}
                  >
                    {paragraph}
                  </p>
                ))}
              </div>
            )}
            {otherPicked ? (
              <Textarea
                ref={otherRef}
                name="answer"
                rows={3}
                value={draft.otherText}
                placeholder={labels.otherPlaceholder}
                aria-label={labels.otherLabel}
                aria-describedby={describedBy}
                onValueChange={(text) => change((d) => writeOther(d, text))}
                onKeyDown={onTextKeyDown}
              />
            ) : null}
          </>
        )}
      </fieldset>
      <p
        id={problemId}
        role="alert"
        {...stylex.props(textStyles("ui", "problem"), problem === null && styles.contents)}
      >
        {problem}
      </p>
      <div {...stylex.props(styles.foot)}>
        <span id={hintId} {...stylex.props(textStyles("label"))}>
          {problem === null ? hint : null}
        </span>
        <Button variant="primary" type="submit" disabled={sending}>
          {sending ? labels.sending : labels.send}
        </Button>
      </div>
    </form>
  );
}

function DecisionQuestionForm({
  lead,
  choices,
  structure,
  labels,
  onSend,
}: Omit<QuestionFormProps, "after" | "structure"> & { structure: QuestionStructureItem }) {
  const recommended = choices.findIndex((choice) => choice.recommended === true);
  const [draft, setDraft] = useState<DecisionDraft>(() =>
    decisionDraft(recommended === -1 ? null : recommended),
  );
  const [state, setState] = useState<SendState>("idle");
  const [missing, setMissing] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const noteRef = useRef<HTMLTextAreaElement>(null);
  const writeAfterPick = useRef(false);
  const name = useId();
  const headId = useId();
  const hintId = useId();
  const problemId = useId();
  const [headline = "", ...rest] = lead;
  const { reasons, refs, source } = structure;
  const words = structure.labels;
  const answer = decisionAnswer(
    choices.map((choice) => choice.answer),
    draft,
  );
  const sending = state === "sending";
  const otherPicked = draft.pick?.kind === "other";

  useEffect(() => {
    if (!otherPicked) {
      writeAfterPick.current = false;
      return;
    }
    if (!writeAfterPick.current) return;
    writeAfterPick.current = false;
    noteRef.current?.focus();
  }, [otherPicked]);

  const change = (next: (draft: DecisionDraft) => DecisionDraft) => {
    setMissing(false);
    setDraft(next);
  };
  const pick = (index: number) => change((d) => ({ ...d, pick: { kind: "choice", index } }));
  const pickOtherToWrite = () => {
    if (otherPicked) {
      noteRef.current?.focus();
      return;
    }
    writeAfterPick.current = true;
    change((d) => ({ ...d, pick: { kind: "other" } }));
  };

  const send = () => {
    if (sending) return;
    if (answer === null) {
      setMissing(true);
      if (otherPicked) noteRef.current?.focus();
      else formRef.current?.querySelector<HTMLElement>("input[type=radio]")?.focus();
      return;
    }
    setState("sending");
    onSend(answer).then(
      () => setState("idle"),
      () => setState("failed"),
    );
  };
  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    send();
  };
  const recommendedPicked =
    recommended !== -1 && draft.pick?.kind === "choice" && draft.pick.index === recommended;
  const hint =
    draft.pick === null ? labels.pick : recommendedPicked ? words.preselected : labels.shortcut;
  const problem =
    state === "failed"
      ? labels.failed
      : missing
        ? otherPicked
          ? labels.empty
          : labels.pick
        : null;

  return (
    <form
      ref={formRef}
      onSubmit={onSubmit}
      onKeyDown={sendOnCommandEnter(send)}
      data-question=""
      data-structured=""
      {...stylex.props(styles.form)}
    >
      <div {...stylex.props(styles.paragraphs)}>
        <p id={headId} {...stylex.props(textStyles("heading"), styles.headline)}>
          {headline}
        </p>
        {rest.map((paragraph, index) => (
          <p key={index} {...stylex.props(textStyles("body"), styles.paragraph)}>
            {paragraph}
          </p>
        ))}
        {reasons.length === 0 ? null : (
          <ul aria-label={words.reasons} {...stylex.props(styles.reasons)}>
            {reasons.map((reason, index) => (
              <li key={index} {...stylex.props(textStyles("ui"), styles.reason)}>
                <span aria-hidden="true" {...stylex.props(styles.dash)}>
                  –
                </span>
                <span>{reason}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
      <fieldset disabled={sending} {...stylex.props(styles.fieldset)}>
        <RadioGroup labelledBy={headId}>
          {choices.map((choice, index) => (
            <RadioOption
              key={`${index}:${choice.answer}`}
              card
              name={name}
              value={String(index)}
              checked={draft.pick?.kind === "choice" && draft.pick.index === index}
              onCheck={() => pick(index)}
              onKeyDown={pickOnEnter(() => pick(index))}
            >
              <span {...stylex.props(styles.choice)}>
                <span {...stylex.props(styles.choiceName)}>
                  <span>{choice.text}</span>
                  {choice.recommended === true ? (
                    <span data-recommended="" {...stylex.props(styles.badge)}>
                      {words.recommended}
                    </span>
                  ) : null}
                </span>
                <Effect choice={choice} label={words.effects} />
              </span>
            </RadioOption>
          ))}
          <span
            onPointerDown={() => (writeAfterPick.current = true)}
            {...stylex.props(styles.contents)}
          >
            <RadioOption
              card
              name={name}
              value="other"
              checked={otherPicked}
              onCheck={() => change((d) => ({ ...d, pick: { kind: "other" } }))}
              onKeyDown={pickOnEnter(pickOtherToWrite)}
            >
              <span {...stylex.props(styles.choiceName)}>{labels.other}</span>
            </RadioOption>
          </span>
        </RadioGroup>
      </fieldset>
      {refs.length === 0 ? null : (
        <ul aria-label={words.refs} {...stylex.props(styles.refs)}>
          {refs.map((ref, index) => (
            <li key={index} {...stylex.props(styles.refItem)}>
              {ref.href === null ? (
                <span {...stylex.props(styles.ref)}>{ref.text}</span>
              ) : (
                <a
                  href={ref.href}
                  target="_blank"
                  rel="noreferrer"
                  {...stylex.props(styles.ref, styles.refLink, focusStyles.ring)}
                >
                  {ref.text}
                </a>
              )}
            </li>
          ))}
        </ul>
      )}
      <div data-question-source="">
        <Disclosure flat summary={words.source}>
          <p {...stylex.props(textStyles("ui"), styles.paragraph, styles.source)}>{source}</p>
        </Disclosure>
      </div>
      <fieldset disabled={sending} {...stylex.props(styles.fieldset)}>
        <Textarea
          ref={noteRef}
          name="note"
          rows={2}
          value={draft.note}
          placeholder={otherPicked ? labels.otherPlaceholder : words.notePlaceholder}
          aria-label={otherPicked ? labels.otherLabel : words.noteLabel}
          aria-describedby={`${problemId} ${hintId}`}
          onValueChange={(note) => change((d) => ({ ...d, note }))}
        />
      </fieldset>
      <p
        id={problemId}
        role="alert"
        {...stylex.props(textStyles("ui", "problem"), problem === null && styles.contents)}
      >
        {problem}
      </p>
      <div {...stylex.props(styles.foot)}>
        <span id={hintId} {...stylex.props(textStyles("label"))}>
          {problem === null ? hint : null}
        </span>
        <Button variant="primary" type="submit" disabled={sending}>
          {sending ? labels.sending : labels.send}
        </Button>
      </div>
    </form>
  );
}

function Effect({ choice, label }: { choice: QuestionChoiceItem; label: string }) {
  const plus = choice.plus ?? null;
  const minus = choice.minus ?? null;
  if (plus === null && minus === null) return null;
  return (
    <span data-effect="" {...stylex.props(textStyles("ui"), styles.effect)}>
      <VisuallyHidden>{label}: </VisuallyHidden>
      {plus}
      {minus === null ? null : (
        <span {...stylex.props(styles.minus)}>
          {plus === null ? "" : " · "}
          {minus}
        </span>
      )}
    </span>
  );
}

export interface QuestionSentLabels {
  sending: string;
  delivered: string;
}

export interface QuestionSentProps {
  delivered: boolean;
  answer: string;
  note: string | null;
  labels: QuestionSentLabels;
}

export function QuestionSent({ delivered, answer, note, labels }: QuestionSentProps) {
  return (
    <div
      role="status"
      data-question-sent={delivered ? "delivered" : "sending"}
      {...stylex.props(styles.sent)}
    >
      <span {...stylex.props(textStyles("body"), styles.sentState)}>
        {delivered ? (
          <span aria-hidden="true" {...stylex.props(toneDotStyles("progress"))} />
        ) : (
          <Spinner />
        )}
        {delivered ? labels.delivered : labels.sending}
      </span>
      <span {...stylex.props(textStyles("ui"), styles.paragraph, styles.sentWhat)}>
        “{answer}”{note === null ? null : ` — ${note}`}
      </span>
    </div>
  );
}

const styles = stylex.create({
  form: { display: "flex", flexDirection: "column", gap: space.s4, minWidth: 0 },
  paragraphs: { display: "flex", flexDirection: "column", gap: space.s2, minWidth: 0 },
  paragraph: { margin: 0, whiteSpace: "pre-line", overflowWrap: "anywhere" },
  after: { color: colors.textSecondary },
  fieldset: {
    display: "flex",
    flexDirection: "column",
    gap: space.s3,
    minWidth: 0,
    margin: 0,
    padding: 0,
    borderWidth: 0,
  },
  contents: { display: "contents" },
  marked: {
    display: "grid",
    gridTemplateColumns: "auto minmax(0, 1fr)",
    columnGap: space.s2,
  },
  marker: {
    color: colors.textSecondary,
    fontWeight: fontWeight.semibold,
    fontVariantNumeric: "tabular-nums",
  },
  headline: { margin: 0, textWrap: "pretty", overflowWrap: "anywhere" },
  reasons: {
    display: "flex",
    flexDirection: "column",
    gap: space.s1,
    margin: 0,
    padding: 0,
    listStyle: "none",
  },
  reason: {
    display: "grid",
    gridTemplateColumns: "auto minmax(0, 1fr)",
    columnGap: space.s2,
    color: colors.textSecondary,
    overflowWrap: "anywhere",
  },
  dash: { color: colors.textDisabled },
  choice: { display: "flex", flexDirection: "column", gap: space.px2, minWidth: 0 },
  choiceName: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    gap: space.s2,
    fontWeight: fontWeight.medium,
  },
  badge: {
    paddingInline: space.px6,
    borderRadius: radius.pill,
    backgroundColor: colors.answerSoft,
    color: colors.answer,
    fontSize: fontSize.label,
    fontWeight: fontWeight.semibold,
  },
  effect: { color: colors.textSecondary },
  minus: { color: colors.textTertiary },
  refs: {
    display: "flex",
    flexWrap: "wrap",
    gap: space.px6,
    margin: 0,
    padding: 0,
    listStyle: "none",
  },
  refItem: { display: "flex", minWidth: 0 },
  ref: {
    minWidth: 0,
    paddingBlock: space.px2,
    paddingInline: space.s2,
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: colors.borderSubtle,
    borderRadius: radius.pill,
    backgroundColor: colors.bgRaised,
    color: colors.textSecondary,
    fontSize: fontSize.small,
    overflowWrap: "anywhere",
  },
  refLink: {
    textDecoration: "underline",
    textUnderlineOffset: "0.2em",
    color: { default: colors.textSecondary, ":hover": colors.textPrimary },
    borderColor: { default: colors.borderSubtle, ":hover": colors.borderDefault },
  },
  source: { color: colors.textSecondary },
  sent: {
    display: "flex",
    flexDirection: "column",
    gap: space.px6,
    padding: space.s3,
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: colors.borderDefault,
    borderRadius: radius.control,
    backgroundColor: colors.bgCard,
    minWidth: 0,
  },
  sentState: {
    display: "flex",
    alignItems: "center",
    gap: space.s2,
    fontWeight: fontWeight.medium,
  },
  sentWhat: { color: colors.textSecondary },
  foot: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: space.s3,
  },
});
