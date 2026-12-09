import { V1_TEXT_MAX_LENGTH } from "@ganger/api";
import type { AppRunInput } from "@ganger/api";
import { humanCheckStatusKind, shortRefName } from "@ganger/app/question";
import type { QuestionRefName } from "@ganger/app/question";
import { useEffect, useRef, useState } from "react";
import type { ComponentRef, ReactNode } from "react";
import { StyleSheet, TextInput, View } from "react-native";

import {
  AnswerRow,
  Button,
  CodeBlock,
  DashList,
  NoteBox,
  NumberedList,
  SheetBody,
  SheetFooter,
  StatusList,
  TagList,
  TextField,
  UndoBar,
} from "../design/components";
import type { ButtonVariant, NoteItem } from "../design/components";
import { useKeyboardVisible } from "../design/keyboard";
import { Text, TextLink } from "../design/text";
import type { TextVariant } from "../design/text";
import { size, space } from "../design/tokens";
import { t } from "../i18n";
import { bodyParts } from "./body-parts";
import { UNDO_MS } from "./input-send";
import type { InputSender, Outgoing } from "./input-send";
import { useOpenLink } from "./link-opening";
import { SheetMessage } from "./sheet-message";

type QuestionInput = Extract<AppRunInput, { kind: "question" }>;
type HumanCheckInput = Extract<AppRunInput, { kind: "human-check" }>;
type PermissionInput = Extract<AppRunInput, { kind: "permission" }>;

interface Ref {
  text: string;
  href: string | null;
}

function RefChips({ label, refs }: { label: string; refs: ReadonlyArray<Ref> }) {
  const openLink = useOpenLink();
  if (refs.length === 0) return null;
  return (
    <TagList
      label={label}
      items={refs.map((ref) => {
        const { href } = ref;
        return { text: ref.text, onPress: href === null ? null : () => void openLink(href) };
      })}
    />
  );
}

function LinkedText({
  text,
  variant,
  numberOfLines,
  heading = false,
}: {
  text: string;
  variant: TextVariant;
  numberOfLines?: number;
  heading?: boolean;
}) {
  const openLink = useOpenLink();
  return (
    <Text
      variant={variant}
      tone="primary"
      heading={heading}
      {...(numberOfLines === undefined ? {} : { numberOfLines })}
    >
      {bodyParts(text).map((part, index) =>
        part.kind === "link" ? (
          <TextLink key={index} label={part.value} onPress={() => void openLink(part.value)} />
        ) : (
          part.value
        ),
      )}
    </Text>
  );
}

function Headline({ text, folded }: { text: string; folded: boolean }) {
  if (text === "") return null;
  return (
    <LinkedText text={text} variant="headline" heading {...(folded ? { numberOfLines: 2 } : {})} />
  );
}

function Composer({
  label,
  placeholder,
  sendLabel,
  sendVariant,
  required,
  cancellable,
  sender,
  disabled,
  onCancel,
  onSend,
}: {
  label: string;
  placeholder: string;
  sendLabel: string;
  sendVariant: ButtonVariant;
  required: boolean;
  cancellable: boolean;
  sender: InputSender;
  disabled: boolean;
  onCancel: () => void;
  onSend: (text: string) => void;
}) {
  const [text, setText] = useState("");
  const field = useRef<ComponentRef<typeof TextInput>>(null);
  useEffect(() => {
    if (cancellable) field.current?.focus();
  }, [cancellable]);
  const written = text.trim();
  const off = disabled || sender.sending || sender.locked || sender.pending !== null;
  return (
    <SheetFooter>
      <SheetMessage message={sender.message} tone={sender.messageTone} />
      <TextField
        ref={field}
        multiline
        composer
        labelHidden
        label={label}
        placeholder={placeholder}
        maxLength={V1_TEXT_MAX_LENGTH}
        value={text}
        onChangeText={setText}
      />
      <View style={styles.buttonRow}>
        {cancellable ? (
          <View style={styles.cancelSlot}>
            <Button
              large
              label={t("actions.answer.cancel")}
              disabled={sender.sending}
              onPress={onCancel}
            />
          </View>
        ) : null}
        <View style={styles.grow}>
          <Button
            large
            variant={sendVariant}
            label={sender.busyLabel ?? sendLabel}
            disabled={off || (required && written === "")}
            onPress={() => onSend(written)}
          />
        </View>
      </View>
    </SheetFooter>
  );
}

function PendingFooter({ sender }: { sender: InputSender }) {
  const { pending } = sender;
  if (pending === null) return null;
  return (
    <SheetFooter>
      <UndoBar
        label={t("actions.answer.undo.label", { answer: pending.sent.answer })}
        actionLabel={t("actions.answer.undo.action")}
        durationMs={UNDO_MS}
        secondsLabel={(seconds) => t("actions.answer.undo.seconds", { seconds })}
        onUndo={sender.undo}
      />
    </SheetFooter>
  );
}

function MessageFooter({ sender }: { sender: InputSender }) {
  if (sender.message === null) return null;
  return (
    <SheetFooter>
      <SheetMessage message={sender.message} tone={sender.messageTone} />
    </SheetFooter>
  );
}

interface ChoiceView {
  label: string;
  answer: string;
  badge: string | null;
  plus: string | null;
  minus: string | null;
}

interface QuestionView {
  headline: string;
  details: ReadonlyArray<string>;
  reasons: ReadonlyArray<string>;
  choices: ReadonlyArray<ChoiceView>;
  after: ReadonlyArray<string>;
  refs: ReadonlyArray<Ref>;
}

function questionViewOf(input: QuestionInput): QuestionView {
  const { structure } = input;
  if (structure === undefined) {
    const [headline = "", ...details] = input.lead;
    return {
      headline,
      details,
      reasons: [],
      choices: input.choices.map((choice) => ({
        label: choice.text,
        answer: choice.answer,
        badge: null,
        plus: null,
        minus: null,
      })),
      after: input.after,
      refs: [],
    };
  }
  const [first = "", ...rest] = structure.details;
  const titled = structure.headline !== "";
  return {
    headline: titled ? structure.headline : first,
    details: titled ? structure.details : rest,
    reasons: structure.reasons,
    choices: structure.choices.map((choice) => ({
      label: choice.text,
      answer: choice.answer,
      badge: choice.recommended ? t("actions.answer.structure.recommended") : null,
      plus: choice.plus,
      minus: choice.minus,
    })),
    after: structure.after,
    refs: structure.refs,
  };
}

function choiceLabelOf(choice: ChoiceView): string {
  const effect = [choice.plus, choice.minus].filter((part) => part !== null).join(" · ");
  return [
    choice.label,
    choice.badge,
    effect === "" ? null : `${t("actions.answer.structure.effects")}: ${effect}`,
  ]
    .filter((part) => part !== null)
    .join(", ");
}

interface FormProps<Input> {
  input: Input;
  sender: InputSender;
  disabled: boolean;
  top: ReactNode;
}

export function QuestionForm({ input, sender, disabled, top }: FormProps<QuestionInput>) {
  const keyboard = useKeyboardVisible();
  const [writing, setWriting] = useState(false);
  const view = questionViewOf(input);
  const free = view.choices.length === 0;
  const composing = writing || free;
  const folded = keyboard && composing;
  const off = disabled || sender.sending || sender.locked || sender.pending !== null;
  const answerWith = (choice: ChoiceView): Outgoing => ({
    write: { action: "answer", questionId: input.questionId, answer: choice.answer },
    sent: { kind: "question", id: input.questionId, answer: choice.label, note: null },
  });
  const footer =
    sender.pending !== null ? (
      <PendingFooter sender={sender} />
    ) : composing ? (
      <Composer
        label={t("actions.answer.otherLabel")}
        placeholder={t("actions.answer.otherPlaceholder")}
        sendLabel={t("actions.answer.send")}
        sendVariant="primary"
        required
        cancellable={!free}
        sender={sender}
        disabled={disabled}
        onCancel={() => setWriting(false)}
        onSend={(text) =>
          sender.sendNow({
            write: { action: "answer", questionId: input.questionId, answer: text },
            sent: { kind: "question", id: input.questionId, answer: text, note: null },
          })
        }
      />
    ) : (
      <MessageFooter sender={sender} />
    );
  return (
    <>
      <SheetBody fill={folded}>
        {folded ? null : top}
        <View style={styles.lead}>
          <Headline text={view.headline} folded={folded} />
          {folded
            ? null
            : view.details.map((paragraph, index) => (
                <Text key={`${index}:${paragraph}`} variant="body" tone="primary">
                  {paragraph}
                </Text>
              ))}
          {folded || view.reasons.length === 0 ? null : (
            <DashList label={t("actions.answer.structure.reasons")} items={view.reasons} />
          )}
        </View>
        {folded || free ? null : (
          <View accessibilityLabel={t("actions.answer.choices")} style={styles.choices}>
            {view.choices.map((choice, index) => (
              <AnswerRow
                key={`${index}:${choice.answer}`}
                label={choice.label}
                badge={choice.badge}
                plus={choice.plus}
                minus={choice.minus}
                accessibilityLabel={choiceLabelOf(choice)}
                accessibilityHint={t("actions.answer.rowHint")}
                disabled={off}
                onPress={() => sender.hold(answerWith(choice))}
              />
            ))}
            {writing ? null : (
              <AnswerRow
                label={t("actions.answer.other")}
                accessibilityLabel={t("actions.answer.other")}
                write
                disabled={off}
                onPress={() => setWriting(true)}
              />
            )}
          </View>
        )}
        {folded
          ? null
          : view.after.map((paragraph, index) => (
              <Text key={`${index}:${paragraph}`} variant="meta">
                {paragraph}
              </Text>
            ))}
        {folded ? null : <RefChips label={t("actions.answer.structure.refs")} refs={view.refs} />}
      </SheetBody>
      {footer}
    </>
  );
}

function headlineOf(input: HumanCheckInput): string {
  const headline = input.structure?.headline ?? "";
  return headline === "" ? (input.body.trim().split("\n")[0] ?? "") : headline;
}

type HumanCheckStructure = NonNullable<HumanCheckInput["structure"]>;

function refNameText(name: QuestionRefName): string {
  switch (name.kind) {
    case "pull-request":
      return t("sheet.humanCheck.refName.pullRequest", { number: name.number });
    case "issue":
      return t("sheet.humanCheck.refName.issue", { number: name.number });
    case "ci-run":
      return t("sheet.humanCheck.refName.ciRun");
    case "commit":
      return t("sheet.humanCheck.refName.commit", { sha: name.sha });
    case "link":
    case "text":
      return name.text;
  }
}

function shortRefs(refs: ReadonlyArray<Ref>): Ref[] {
  return refs.map((ref) => {
    const name = refNameText(shortRefName(ref));
    return {
      text: ref.href === null ? name : t("sheet.humanCheck.linkRef", { name }),
      href: ref.href,
    };
  });
}

function mergeNotesOf(structure: HumanCheckStructure): NoteItem[] {
  const effect = structure.effect ?? [];
  const undo = structure.undo ?? [];
  if (effect.length === 0 && undo.length === 0) {
    return structure.risk.length === 0 ? [] : [{ label: null, text: structure.risk.join(" · ") }];
  }
  return [
    ...(effect.length === 0
      ? []
      : [{ label: t("sheet.humanCheck.effect"), text: effect.join(" · ") }]),
    ...(undo.length === 0 ? [] : [{ label: t("sheet.humanCheck.undo"), text: undo.join(" · ") }]),
  ];
}

function HumanCheckSections({
  structure,
  checkItems,
}: {
  structure: HumanCheckStructure;
  checkItems: NonNullable<HumanCheckStructure["checkItems"]>;
}) {
  const description = structure.rest[0];
  const status = structure.status ?? [];
  const notes = mergeNotesOf(structure);
  return (
    <>
      {description === undefined ? null : <LinkedText text={description} variant="body" />}
      <View style={styles.sections}>
        {status.length === 0 ? null : (
          <StatusList
            label={t("sheet.humanCheck.status")}
            items={status.map((text) => ({ text, kind: humanCheckStatusKind(text) }))}
          />
        )}
        {notes.length === 0 ? null : <NoteBox testID="human-check-notes" items={notes} />}
        {checkItems.length === 0 ? null : (
          <View style={styles.lines}>
            <Text variant="small" heading>
              {t("sheet.humanCheck.checks")}
            </Text>
            <NumberedList label={t("sheet.humanCheck.checks")} items={checkItems} />
          </View>
        )}
        {structure.refs.length === 0 ? null : (
          <View style={styles.lines}>
            <Text variant="small" heading>
              {t("sheet.humanCheck.notes")}
            </Text>
            <RefChips label={t("sheet.humanCheck.notes")} refs={shortRefs(structure.refs)} />
          </View>
        )}
      </View>
    </>
  );
}

function HumanCheckBrief({ input }: { input: HumanCheckInput }) {
  const { structure } = input;
  if (structure === undefined) {
    const rest = input.body.trim().split("\n").slice(1).join("\n").trim();
    return rest === "" ? null : <LinkedText text={rest} variant="body" />;
  }
  const { checkItems } = structure;
  if (checkItems !== undefined) {
    return <HumanCheckSections structure={structure} checkItems={checkItems} />;
  }
  const verdict = structure.rest[0];
  return (
    <>
      {verdict === undefined ? null : (
        <Text variant="body" tone="secondary">
          {verdict}
        </Text>
      )}
      {structure.checks.length === 0 ? null : (
        <View style={styles.lines}>
          <Text variant="meta" heading>
            {t("sheet.humanCheck.checks")}
          </Text>
          <DashList label={t("sheet.humanCheck.checks")} items={structure.checks} />
        </View>
      )}
      {structure.risk.length === 0 ? null : (
        <View testID="human-check-risk">
          <Text variant="meta" tone="secondary">
            {t("sheet.humanCheck.riskLine", { risk: structure.risk.join(" · ") })}
          </Text>
        </View>
      )}
      <RefChips label={t("sheet.humanCheck.refs")} refs={structure.refs} />
    </>
  );
}

export function HumanCheckForm({ input, sender, disabled, top }: FormProps<HumanCheckInput>) {
  const keyboard = useKeyboardVisible();
  const [writing, setWriting] = useState(false);
  const folded = keyboard && writing;
  const off = disabled || sender.sending || sender.locked || sender.pending !== null;
  const confirm = () =>
    sender.hold({
      write: {
        action: "human-check",
        questionId: input.questionId,
        decision: "confirmed",
        note: "",
      },
      sent: {
        kind: "human-check",
        id: input.questionId,
        answer: t("actions.humanCheck.confirm"),
        note: null,
      },
    });
  const footer =
    sender.pending !== null ? (
      <PendingFooter sender={sender} />
    ) : writing ? (
      <Composer
        label={t("actions.humanCheck.noteLabel")}
        placeholder={t("actions.humanCheck.noteLabel")}
        sendLabel={t("actions.humanCheck.sendNote")}
        sendVariant="primary"
        required={false}
        cancellable
        sender={sender}
        disabled={disabled}
        onCancel={() => setWriting(false)}
        onSend={(note) =>
          sender.sendNow({
            write: {
              action: "human-check",
              questionId: input.questionId,
              decision: "changes-requested",
              note,
            },
            sent: {
              kind: "human-check",
              id: input.questionId,
              answer: t("actions.humanCheck.requestChanges"),
              note: note === "" ? null : note,
            },
          })
        }
      />
    ) : (
      <SheetFooter>
        <SheetMessage message={sender.message} tone={sender.messageTone} />
        <View style={styles.buttonRow}>
          <View style={styles.grow}>
            <Button
              large
              label={t("actions.humanCheck.requestChanges")}
              disabled={off}
              onPress={() => setWriting(true)}
            />
          </View>
          <View style={styles.grow}>
            <Button
              large
              variant="confirm"
              label={sender.busyLabel ?? t("actions.humanCheck.confirm")}
              disabled={off}
              onPress={confirm}
            />
          </View>
        </View>
      </SheetFooter>
    );
  return (
    <>
      <SheetBody fill={folded}>
        {folded ? null : top}
        <View style={styles.lead}>
          <Headline text={headlineOf(input)} folded={folded} />
          {folded ? null : <HumanCheckBrief input={input} />}
        </View>
      </SheetBody>
      {footer}
    </>
  );
}

export function PermissionForm({ input, sender, disabled, top }: FormProps<PermissionInput>) {
  const keyboard = useKeyboardVisible();
  const [writing, setWriting] = useState(false);
  const folded = keyboard && writing;
  const off = disabled || sender.sending || sender.locked;
  const footer = writing ? (
    <Composer
      label={t("actions.deny.reasonLabel")}
      placeholder={t("actions.deny.reasonLabel")}
      sendLabel={t("actions.deny.send")}
      sendVariant="danger"
      required={false}
      cancellable
      sender={sender}
      disabled={disabled}
      onCancel={() => setWriting(false)}
      onSend={(reason) =>
        sender.sendNow({
          write: { action: "deny", promptId: input.promptId, reason },
          sent: {
            kind: "permission",
            id: input.promptId,
            answer: t("actions.deny.sent"),
            note: reason === "" ? null : reason,
          },
        })
      }
    />
  ) : (
    <SheetFooter>
      <SheetMessage message={sender.message} tone={sender.messageTone} />
      <Button
        large
        variant="danger"
        label={t("actions.deny.open")}
        disabled={off}
        onPress={() => setWriting(true)}
      />
    </SheetFooter>
  );
  return (
    <>
      <SheetBody fill={folded}>
        {folded ? null : top}
        <View style={styles.lead}>
          <Headline text={t("actions.deny.title")} folded={folded} />
          <CodeBlock text={input.detail} />
          {folded ? null : <Text variant="meta">{t("actions.deny.allowOnRunner")}</Text>}
        </View>
      </SheetBody>
      {footer}
    </>
  );
}

const styles = StyleSheet.create({
  lead: { gap: space.s2, paddingTop: space.s2 },
  lines: { gap: space.s1 },
  sections: { gap: space.s4, paddingTop: space.s2 },
  choices: { gap: space.s2 },
  grow: { flexGrow: 1, flexShrink: 1, flexBasis: 0 },
  buttonRow: { flexDirection: "row", gap: space.s2 },
  cancelSlot: { width: size.cancelSlot },
});
