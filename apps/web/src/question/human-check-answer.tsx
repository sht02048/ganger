import * as stylex from "@stylexjs/stylex";
import { Actions, Button, Field, HumanCheckBrief, Text, Textarea, TextLink } from "@ganger/ui";
import { space } from "@ganger/ui/tokens.stylex";
import type { HumanCheckDecision } from "@ganger/app/home/actions";
import {
  HUMAN_CHECK_NOTE_MAX,
  humanCheckStatusKind,
  isHumanCheckNoteTooLong,
  readHumanCheck,
} from "@ganger/app/question";
import type { HumanCheckStructure, QuestionRef } from "@ganger/app/question";
import { useState } from "react";
import { useTranslations } from "use-intl";
import { refNameText } from "./question-answer";

const URL_PATTERN = /https?:\/\/[A-Za-z0-9\-._~:/?#[\]@!$&*+,;=%()]+/g;
const TRAILING_PUNCTUATION = ".,;:!?*";
const CLOSING_BRACKETS: Readonly<Record<string, string>> = { ")": "(", "]": "[" };

function countOf(text: string, character: string): number {
  return text.split(character).length - 1;
}

function withoutTrailingPunctuation(url: string): string {
  let end = url.length;
  while (end > 0) {
    const last = url.charAt(end - 1);
    const opening = CLOSING_BRACKETS[last];
    const kept = url.slice(0, end);
    const unmatched = opening !== undefined && countOf(kept, last) > countOf(kept, opening);
    if (!TRAILING_PUNCTUATION.includes(last) && !unmatched) break;
    end -= 1;
  }
  return url.slice(0, end);
}

export type BodyPart = { kind: "text" | "link"; value: string };

export function bodyParts(body: string): BodyPart[] {
  const parts: BodyPart[] = [];
  const addText = (value: string) => {
    if (value === "") return;
    const last = parts.at(-1);
    if (last?.kind === "text") last.value += value;
    else parts.push({ kind: "text", value });
  };
  let cursor = 0;
  for (const match of body.matchAll(URL_PATTERN)) {
    const url = withoutTrailingPunctuation(match[0]);
    addText(body.slice(cursor, match.index));
    parts.push({ kind: "link", value: url });
    cursor = match.index + url.length;
  }
  addText(body.slice(cursor));
  return parts;
}

function Linked({ text }: { text: string }) {
  return bodyParts(text).map((part, index) =>
    part.kind === "link" ? (
      <TextLink key={index} href={part.value} external>
        {part.value}
      </TextLink>
    ) : (
      part.value
    ),
  );
}

function linked(texts: ReadonlyArray<string>) {
  return texts.map((text, index) => <Linked key={index} text={text} />);
}

const FILE_PATH = /^[^\s/]*(?:\/[^\s/]+)*\/[^\s/]+\.[A-Za-z0-9]+$/;

function legacyRiskLine(structure: HumanCheckStructure): string[] {
  if (structure.effect.length > 0 || structure.undo.length > 0) return [];
  return structure.risk.length === 0 ? [] : [structure.risk.join(" · ")];
}

function refText(ref: QuestionRef, t: ReturnType<typeof useTranslations<"question">>): string {
  if (ref.name.kind === "text" && FILE_PATH.test(ref.text)) return ref.text.split("/").at(-1) ?? "";
  return refNameText(ref.name, t);
}

export function HumanCheckRequest({
  body,
  withoutHeadline = false,
}: {
  body: string;
  withoutHeadline?: boolean;
}) {
  const t = useTranslations("question");
  const structure = readHumanCheck(body);
  if (structure !== null)
    return (
      <HumanCheckBrief
        headline={withoutHeadline ? "" : structure.headline}
        rest={linked(structure.rest)}
        status={structure.status.map((item) => ({
          text: <Linked text={item} />,
          look: humanCheckStatusKind(item),
        }))}
        checks={structure.checkItems.map((item) => ({
          text: <Linked text={item.text} />,
          note: item.note === null ? null : <Linked text={item.note} />,
        }))}
        effect={linked(structure.effect)}
        undo={linked(structure.undo)}
        risk={linked(legacyRiskLine(structure))}
        refs={structure.refs.map((ref) => ({ text: refText(ref, t), href: ref.href }))}
        labels={{
          checks: t("humanCheck.checks"),
          effect: t("humanCheck.effect"),
          undo: t("humanCheck.undo"),
          refs: t("structure.refs"),
        }}
      />
    );
  return (
    <Text variant="body" as="p" wrap="pre">
      <Linked text={body} />
    </Text>
  );
}

export function HumanCheckAnswer({
  body,
  placement = "page",
  onSend,
}: {
  body: string;
  placement?: "page" | "panel";
  onSend: (decision: HumanCheckDecision, note: string) => Promise<void>;
}) {
  const t = useTranslations("question.humanCheck");
  const [note, setNote] = useState("");
  const [sending, setSending] = useState<HumanCheckDecision | null>(null);
  const [failed, setFailed] = useState(false);
  const trimmed = note.trim();
  const tooLong = isHumanCheckNoteTooLong(trimmed);
  const blocked = sending !== null || tooLong;
  const send = (decision: HumanCheckDecision) => {
    if (blocked) return;
    setSending(decision);
    setFailed(false);
    onSend(decision, trimmed).then(
      () => setSending(null),
      () => {
        setSending(null);
        setFailed(true);
      },
    );
  };
  const confirm = (
    <Button
      key="confirmed"
      variant="primary"
      disabled={blocked}
      busy={{ active: sending === "confirmed", label: t("sending") }}
      onClick={() => {
        send("confirmed");
      }}
    >
      {t("confirm")}
    </Button>
  );
  const requestChanges = (
    <Button
      key="changes-requested"
      variant="secondary"
      disabled={blocked}
      busy={{ active: sending === "changes-requested", label: t("sending") }}
      onClick={() => {
        send("changes-requested");
      }}
    >
      {t("requestChanges")}
    </Button>
  );
  return (
    <div data-human-check {...stylex.props(styles.stack)}>
      <HumanCheckRequest body={body} />
      <Field
        label={t("noteLabel")}
        error={tooLong ? t("noteTooLong", { max: HUMAN_CHECK_NOTE_MAX }) : undefined}
      >
        <Textarea name="note" value={note} onValueChange={setNote} />
      </Field>
      <Actions placement={placement === "panel" ? "end" : "start"}>
        {placement === "panel" ? [requestChanges, confirm] : [confirm, requestChanges]}
      </Actions>
      {failed ? (
        <Text variant="ui" tone="problem" as="p" role="alert">
          {t("failed")}
        </Text>
      ) : null}
    </div>
  );
}

const styles = stylex.create({
  stack: { display: "flex", flexDirection: "column", gap: space.s3, minWidth: 0 },
});
