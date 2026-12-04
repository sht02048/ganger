import { V1_CONTINUE_MESSAGE_MAX_LENGTH, V1_TEXT_MAX_LENGTH } from "@ganger/api";
import type {
  AppPrReadDiagnosis,
  AppRunDetail,
  AppRunInput,
  AppRunRefusal,
  AppPrMerge,
  V1HumanCheckDecision,
  V1MergeMethod,
} from "@ganger/api";
import { questionTabDot, sheetTabs } from "@ganger/app/sheet-tabs";
import type { QuestionTabDot, SheetTab } from "@ganger/app/sheet-tabs";
import { createContext, useContext, useEffect, useRef, useState } from "react";
import type { ComponentRef, ReactNode } from "react";
import { AccessibilityInfo, Keyboard, ScrollView, StyleSheet, TextInput, View } from "react-native";

import { lastReadText } from "../connection/stale-band";
import type { DashboardRun } from "../dashboard/model";
import { canClearTodo, statusOf, timeOf } from "../dashboard/run-card";
import { useAnnounce } from "../design/accessibility";
import { BrandMark } from "../design/brand";
import {
  AnswerDock,
  Button,
  CheckList,
  Chip,
  ChoiceCard,
  DashList,
  DefinitionRow,
  Disclosure,
  FactCells,
  FoldedBand,
  FoldedText,
  LinkCard,
  NoticeBand,
  RadioRow,
  SegmentedControl,
  SentStatus,
  Sheet,
  SheetBody,
  SheetEmpty,
  SheetFooter,
  SheetSendRow,
  SheetSpacer,
  SplitButton,
  StatusPill,
  TagList,
  TextButton,
  TextField,
} from "../design/components";
import type { CheckItem, FactItem } from "../design/components";
import type { ChipTone, PillStatus } from "../design/components";
import { useKeyboardVisible } from "../design/keyboard";
import { Text, TextLink } from "../design/text";
import type { TextTone } from "../design/text";
import { size, space } from "../design/tokens";
import { agentName, formatDuration } from "../format";
import { t } from "../i18n";
import type { MessageKey } from "../i18n";
import { bodyParts, isWebLink } from "./body-parts";
import { useOpenLink } from "./link-opening";
import { openTicket } from "./open-link";
import { prProblemOf } from "./sheet-tab";
import type { RunPort, RunRead, RunWrite, RunWriteOutcome } from "./run-port";

export type OpenRunSheet =
  | { kind: "run"; run: DashboardRun; tab: SheetTab }
  | { kind: "cancel" | "retry"; run: DashboardRun }
  | { kind: "notice"; title: string; message: string };

function refusalKey(action: RunWrite["action"], reason: AppRunRefusal): MessageKey {
  if (action === "merge" && reason === "request-reused") {
    return "actions.refused.merge.request-reused";
  }
  if (action === "answer" && (reason === "already-answered" || reason === "not-found")) {
    return `actions.refused.answer.${reason}`;
  }
  if (action === "human-check" && (reason === "already-answered" || reason === "not-found")) {
    return `actions.refused.humanCheck.${reason}`;
  }
  if (action === "deny" && (reason === "already-denied" || reason === "resolved")) {
    return `actions.refused.deny.${reason}`;
  }
  if (action === "deny" && reason === "not-found") return "actions.refused.deny.not-found";
  switch (reason) {
    case "not-found":
    case "already-ended":
    case "not-paused":
    case "cancelling":
    case "request-reused":
    case "active-run":
    case "previous-agent":
    case "cannot-assign":
    case "unknown":
      return `actions.refused.run.${reason}`;
    case "already-answered":
    case "already-denied":
    case "resolved":
    case "state-changed":
      return "actions.refused.run.state-changed";
    case "no-write-access":
    case "blocked":
    case "head-changed":
    case "method-not-allowed":
    case "not-open":
    case "no-pull-request":
    case "pr-not-found":
    case "no-code-host":
    case "unauthorized":
    case "rate-limited":
    case "network":
    case "superseded":
      return `actions.refused.merge.${reason}`;
  }
}

export function outcomeMessage(
  action: RunWrite["action"],
  outcome: RunWriteOutcome,
): string | null {
  switch (outcome.kind) {
    case "sent":
      return null;
    case "demo":
      return t("common.demoAction");
    case "refused":
      return action === "merge" && outcome.reason === "blocked" && outcome.message !== undefined
        ? t("actions.refused.merge.blockedBecause", { message: outcome.message })
        : t(refusalKey(action, outcome.reason));
    case "unconfirmed":
      return t("actions.unconfirmed");
    case "failed":
      return t(`actions.failed.${outcome.cause}`);
  }
}

interface Lock {
  held: () => boolean;
  hold: () => boolean;
  release: () => void;
}

function createLock(): Lock {
  let held = false;
  return {
    held: () => held,
    hold: () => {
      if (held) return false;
      held = true;
      return true;
    },
    release: () => {
      held = false;
    },
  };
}

const SendingLock = createContext<Lock>(createLock());

function useCloseUnlessSending(onClose: () => void): () => void {
  const sending = useContext(SendingLock);
  return () => {
    if (!sending.held()) onClose();
  };
}

type WritePhase = "idle" | "sending" | "confirming";

function busyLabelOf(phase: WritePhase): string | null {
  switch (phase) {
    case "idle":
      return null;
    case "sending":
      return t("actions.sending");
    case "confirming":
      return t("actions.confirming");
  }
}

interface UnconfirmedWrite {
  value: boolean;
  set: (value: boolean) => void;
}

function useRunWrite(
  port: RunPort,
  run: DashboardRun,
  onSent: () => void,
  disabled: boolean,
  sharedUnconfirmed?: UnconfirmedWrite,
) {
  const [phase, setPhase] = useState<WritePhase>("idle");
  const [message, setMessage] = useState<string | null>(null);
  const [refused, setRefused] = useState(false);
  const [ownUnconfirmed, setOwnUnconfirmed] = useState(false);
  const unconfirmed = sharedUnconfirmed?.value ?? ownUnconfirmed;
  const setUnconfirmed = sharedUnconfirmed?.set ?? setOwnUnconfirmed;
  const [messageTone, setMessageTone] = useState<TextTone>("problem");
  const busy = useContext(SendingLock);
  const send = async (write: RunWrite): Promise<RunWriteOutcome | null> => {
    if (!busy.hold()) return null;
    setPhase("sending");
    setMessage(null);
    const outcome = await port.write(run, write, () => {
      setPhase("confirming");
      AccessibilityInfo.announceForAccessibility(t("actions.confirming"));
    });
    busy.release();
    setPhase("idle");
    if (outcome.kind === "sent") {
      onSent();
      return outcome;
    }
    setRefused(outcome.kind === "refused");
    if (outcome.kind === "unconfirmed") setUnconfirmed(true);
    setMessageTone(outcome.kind === "demo" ? "secondary" : "problem");
    setMessage(outcomeMessage(write.action, outcome));
    return outcome;
  };
  return {
    sending: phase !== "idle",
    busyLabel: busyLabelOf(phase),
    message: unconfirmed
      ? t(disabled ? "actions.unconfirmed" : "actions.unconfirmedRead")
      : message,
    messageTone: unconfirmed ? "secondary" : messageTone,
    locked: refused || unconfirmed,
    unconfirmed,
    send,
  };
}

interface RunDetailView {
  read: RunRead<AppRunDetail> | null;
  fresh: boolean;
  staleNotice: StaleNotice | null;
}

interface StaleNotice {
  fetchedAt: number;
  readAt: number;
}

function cachedView(port: RunPort, run: DashboardRun, useCache: boolean): RunDetailView {
  const cached = useCache ? (port.cachedDetail?.(run) ?? null) : null;
  return {
    read: cached === null ? null : { kind: "ok", value: cached.data },
    fresh: false,
    staleNotice: null,
  };
}

function useRunDetail(
  port: RunPort,
  run: DashboardRun,
  disabled: boolean,
  useCache = false,
): RunDetailView & { reload: () => void } {
  const [view, setView] = useState<RunDetailView>(() => cachedView(port, run, useCache));
  const [attempt, setAttempt] = useState(0);
  const wasDisabled = useRef(disabled);
  useEffect(() => {
    const reconnected = wasDisabled.current && !disabled;
    wasDisabled.current = disabled;
    if (reconnected && !view.fresh) setAttempt((current) => current + 1);
  }, [disabled, view.fresh]);
  useEffect(() => {
    let live = true;
    const cached = useCache ? (port.cachedDetail?.(run) ?? null) : null;
    void port.detail(run).then((next) => {
      if (!live) return;
      setView(
        next.kind === "unavailable" && cached !== null
          ? {
              read: { kind: "ok", value: cached.data },
              fresh: false,
              staleNotice: { fetchedAt: cached.fetchedAt, readAt: Date.now() },
            }
          : { read: next, fresh: next.kind === "ok", staleNotice: null },
      );
    });
    return () => {
      live = false;
    };
  }, [port, run, attempt, useCache]);
  return { ...view, reload: () => setAttempt((current) => current + 1) };
}

function ContextLine({ run }: { run: DashboardRun }) {
  return (
    <Text variant="meta" numberOfLines={1}>
      {run.ticketKey} {run.ticketTitle}
    </Text>
  );
}

function SheetMessage({ message, tone = "problem" }: { message: string | null; tone?: TextTone }) {
  useAnnounce(tone === "problem" ? message : null);
  if (message === null) return null;
  return (
    <Text variant="meta" tone={tone} accessibilityRole="alert">
      {message}
    </Text>
  );
}

function DetailGate({
  read,
  staleNotice,
  failedExtra = null,
  children,
}: {
  read: RunRead<AppRunDetail> | null;
  staleNotice: StaleNotice | null;
  failedExtra?: ReactNode;
  children: (detail: AppRunDetail) => ReactNode;
}) {
  if (read === null) {
    return (
      <SheetBody>
        <Text variant="meta">{t("actions.loading")}</Text>
      </SheetBody>
    );
  }
  switch (read.kind) {
    case "ok":
      return (
        <>
          {staleNotice === null ? null : (
            <NoticeBand
              message={t("actions.cachedDetail")}
              detail={lastReadText(staleNotice.fetchedAt, staleNotice.readAt)}
            />
          )}
          {children(read.value)}
        </>
      );
    case "not-found":
      return (
        <SheetBody>
          <SheetMessage message={t("actions.notFound")} />
          {failedExtra}
        </SheetBody>
      );
    case "demo":
    case "unavailable":
      return (
        <SheetBody>
          <SheetMessage message={t("actions.loadFailed")} />
          {failedExtra}
        </SheetBody>
      );
  }
}

type QuestionInput = Extract<AppRunInput, { kind: "question" }>;

function FoldedRequest({ run, kind, text }: { run: DashboardRun; kind: PillStatus; text: string }) {
  const label = t("actions.folded.label", { key: run.ticketKey, kind: t(`status.${kind}`) });
  return (
    <FoldedText
      label={label}
      text={text}
      accessibilityLabel={t("actions.folded.accessibilityLabel", { label, text })}
      expandLabel={t("actions.folded.expand")}
      foldLabel={t("actions.folded.fold")}
    />
  );
}

interface SentAnswer {
  questionId: string;
  answer: string;
  note: string | null;
}

type SentState = "sending" | "delivered" | "moved-on";

const DELIVERY_POLL_MS = 2_000;

function sentStateOf(detail: AppRunDetail | null, sent: SentAnswer): SentState {
  if (detail === null) return "sending";
  const last = detail.lastAnswer;
  if (last?.questionId === sent.questionId && last.sentAt !== null) return "delivered";
  const { input } = detail;
  const pending = input?.kind === "question" && input.questionId === sent.questionId;
  if (input !== null && !pending) return "moved-on";
  if (last === undefined && input === null) return "delivered";
  if (detail.state === "ended") return "moved-on";
  return "sending";
}

function SentAnswerView({ sent, delivered }: { sent: SentAnswer; delivered: boolean }) {
  const detail =
    sent.note === null
      ? t("actions.answer.sent.detail", { answer: sent.answer })
      : t("actions.answer.sent.detailWithNote", { answer: sent.answer, note: sent.note });
  return (
    <SheetBody>
      <SentStatus
        delivered={delivered}
        label={t(delivered ? "actions.answer.sent.delivered" : "actions.answer.sent.sending")}
        detail={detail}
      />
    </SheetBody>
  );
}

interface AnswerFormProps {
  run: DashboardRun;
  input: QuestionInput;
  port: RunPort;
  disabled: boolean;
  onAnswered: (sent: SentAnswer) => void;
}

function AnswerForm(props: AnswerFormProps) {
  const { structure } = props.input;
  return structure === undefined ? (
    <ProseAnswerForm {...props} />
  ) : (
    <DecisionAnswerForm {...props} structure={structure} />
  );
}

type QuestionStructure = NonNullable<QuestionInput["structure"]>;
type DecisionPick = number | "other" | null;

function decisionAnswerOf(
  structure: QuestionStructure,
  pick: DecisionPick,
  note: string,
): { send: string; sent: Omit<SentAnswer, "questionId"> } | null {
  const written = note.trim();
  if (pick === null) return null;
  if (pick === "other") {
    return written === "" ? null : { send: written, sent: { answer: written, note: null } };
  }
  const choice = structure.choices[pick];
  if (choice === undefined) return null;
  return written === ""
    ? { send: choice.answer, sent: { answer: choice.text, note: null } }
    : { send: `${choice.answer}\n\n${written}`, sent: { answer: choice.text, note: written } };
}

function DecisionAnswerForm({
  run,
  input,
  port,
  disabled,
  onAnswered,
  structure,
}: AnswerFormProps & { structure: QuestionStructure }) {
  const openLink = useOpenLink();
  const free = structure.choices.length === 0;
  const recommended = structure.choices.findIndex((choice) => choice.recommended);
  const [pick, setPick] = useState<DecisionPick>(
    free ? "other" : recommended === -1 ? null : recommended,
  );
  const [repicked, setRepicked] = useState(false);
  const [note, setNote] = useState("");
  const [otherPicks, setOtherPicks] = useState(0);
  const field = useRef<ComponentRef<typeof TextInput>>(null);
  useEffect(() => {
    if (otherPicks > 0) field.current?.focus();
  }, [otherPicks]);
  const answer = decisionAnswerOf(structure, pick, note);
  const { sending, busyLabel, message, messageTone, locked, send } = useRunWrite(
    port,
    run,
    () => {
      if (answer !== null) onAnswered({ questionId: input.questionId, ...answer.sent });
    },
    disabled,
  );
  const choose = (next: DecisionPick) => {
    setRepicked(true);
    setPick(next);
    if (next === "other") setOtherPicks((count) => count + 1);
  };
  const otherPicked = pick === "other";
  const hint =
    pick === null
      ? t("actions.answer.structure.pick")
      : !repicked && recommended !== -1 && pick === recommended
        ? t("actions.answer.structure.preselected")
        : t("actions.answer.irreversible");
  return (
    <>
      <SheetBody>
        {structure.headline === "" ? null : (
          <Text variant="panel" tone="primary" heading>
            {structure.headline}
          </Text>
        )}
        {structure.details.map((paragraph, index) => (
          <Text key={`${index}:${paragraph}`} variant="body" tone="primary">
            {paragraph}
          </Text>
        ))}
        {structure.reasons.length === 0 ? null : (
          <DashList label={t("actions.answer.structure.reasons")} items={structure.reasons} />
        )}
        {free ? null : (
          <View
            accessibilityRole="radiogroup"
            accessibilityLabel={t("actions.answer.choices")}
            style={styles.group}
          >
            {structure.choices.map((choice, index) => (
              <ChoiceCard
                key={`${index}:${choice.answer}`}
                label={choice.text}
                badge={choice.recommended ? t("actions.answer.structure.recommended") : null}
                plus={choice.plus}
                minus={choice.minus}
                effectLabel={t("actions.answer.structure.effects")}
                selected={pick === index}
                onPress={() => choose(index)}
              />
            ))}
            <ChoiceCard
              label={t("actions.answer.structure.other")}
              effectLabel={t("actions.answer.structure.effects")}
              selected={otherPicked}
              onPress={() => choose("other")}
            />
          </View>
        )}
        {structure.after.map((paragraph, index) => (
          <Text key={`${index}:${paragraph}`} variant="meta">
            {paragraph}
          </Text>
        ))}
        {structure.refs.length === 0 ? null : (
          <TagList
            label={t("actions.answer.structure.refs")}
            items={structure.refs.map((ref) => {
              const { href } = ref;
              return {
                text: ref.text,
                onPress: href === null ? null : () => void openLink(href),
              };
            })}
          />
        )}
        <Disclosure
          summary={t("actions.answer.structure.source")}
          expandLabel={t("actions.folded.expand")}
          foldLabel={t("actions.folded.fold")}
        >
          <Text variant="meta" tone="secondary">
            {structure.source}
          </Text>
        </Disclosure>
      </SheetBody>
      <SheetFooter>
        <TextField
          ref={field}
          multiline
          labelHidden
          label={
            free || otherPicked
              ? t("actions.answer.otherLabel")
              : t("actions.answer.structure.noteLabel")
          }
          placeholder={
            free || otherPicked
              ? t("actions.answer.otherPlaceholder")
              : t("actions.answer.structure.notePlaceholder")
          }
          maxLength={V1_TEXT_MAX_LENGTH}
          value={note}
          onChangeText={setNote}
        />
        <SheetMessage message={message} tone={messageTone} />
        <SheetSendRow note={hint}>
          <Button
            variant="primary"
            label={busyLabel ?? t("actions.answer.send")}
            disabled={disabled || sending || locked || answer === null}
            onPress={() => {
              if (answer === null) return;
              void send({ action: "answer", questionId: input.questionId, answer: answer.send });
            }}
          />
        </SheetSendRow>
      </SheetFooter>
    </>
  );
}

function ProseAnswerForm({ run, input, port, disabled, onAnswered }: AnswerFormProps) {
  const [picked, setPicked] = useState<number | "other" | null>(
    input.choices.length === 0 ? "other" : null,
  );
  const [other, setOther] = useState("");
  const [otherPicks, setOtherPicks] = useState(0);
  const field = useRef<ComponentRef<typeof TextInput>>(null);
  const body = useRef<ComponentRef<typeof ScrollView>>(null);
  const keyboard = useKeyboardVisible();
  const folded = keyboard && picked === "other";
  useEffect(() => {
    if (otherPicks === 0) return;
    field.current?.focus();
    body.current?.scrollToEnd();
  }, [otherPicks]);
  const pickOther = () => {
    setPicked("other");
    setOtherPicks((count) => count + 1);
  };
  const answer =
    picked === "other"
      ? other.trim()
      : picked === null
        ? ""
        : (input.choices[picked]?.answer ?? "");
  const shown =
    picked === "other" || picked === null ? answer : (input.choices[picked]?.text ?? answer);
  const { sending, busyLabel, message, messageTone, locked, send } = useRunWrite(
    port,
    run,
    () => onAnswered({ questionId: input.questionId, answer: shown, note: null }),
    disabled,
  );
  const otherField = (
    <TextField
      ref={field}
      multiline
      grow={folded}
      labelHidden={input.choices.length > 0}
      label={t("actions.answer.otherLabel")}
      placeholder={t("actions.answer.otherPlaceholder")}
      maxLength={V1_TEXT_MAX_LENGTH}
      value={other}
      onChangeText={setOther}
    />
  );
  return (
    <>
      <SheetBody ref={body} fill={folded}>
        {folded ? (
          <FoldedRequest run={run} kind="question" text={input.lead.join("\n")} />
        ) : (
          input.lead.map((paragraph, index) => (
            <Text key={`${index}:${paragraph}`} variant="body" tone="primary">
              {paragraph}
            </Text>
          ))
        )}
        {input.choices.length === 0 ? (
          otherField
        ) : (
          <View
            accessibilityRole="radiogroup"
            accessibilityLabel={t("actions.answer.choices")}
            style={[styles.group, folded ? styles.grow : null]}
          >
            {folded ? (
              <TextButton
                label={t("actions.answer.foldedChoices", { count: input.choices.length })}
                onPress={() => Keyboard.dismiss()}
              />
            ) : (
              input.choices.map((choice, index) => (
                <RadioRow
                  key={`${index}:${choice.answer}`}
                  label={choice.text}
                  selected={picked === index}
                  onPress={() => setPicked(index)}
                />
              ))
            )}
            <RadioRow
              label={t("actions.answer.other")}
              selected={picked === "other"}
              onPress={pickOther}
              contentOnly={folded}
            >
              {picked === "other" ? otherField : null}
            </RadioRow>
          </View>
        )}
        {folded
          ? null
          : input.after.map((paragraph, index) => (
              <Text key={`${index}:${paragraph}`} variant="meta">
                {paragraph}
              </Text>
            ))}
      </SheetBody>
      <SheetFooter>
        <SheetMessage message={message} tone={messageTone} />
        <SheetSendRow note={t("actions.answer.irreversible")}>
          <Button
            variant="primary"
            label={busyLabel ?? t("actions.answer.send")}
            disabled={disabled || sending || locked || answer === ""}
            onPress={() => void send({ action: "answer", questionId: input.questionId, answer })}
          />
        </SheetSendRow>
      </SheetFooter>
    </>
  );
}

function RequestBody({ body }: { body: string }) {
  const openLink = useOpenLink();
  return (
    <Text variant="body" tone="primary">
      {bodyParts(body).map((part, index) =>
        part.kind === "link" ? (
          <TextLink key={index} label={part.value} onPress={() => void openLink(part.value)} />
        ) : (
          part.value
        ),
      )}
    </Text>
  );
}

type HumanCheckInput = Extract<AppRunInput, { kind: "human-check" }>;

const CHECKS_SHOWN = 4;

function HumanCheckBrief({ input }: { input: HumanCheckInput }) {
  const openLink = useOpenLink();
  const [allChecks, setAllChecks] = useState(false);
  const { structure } = input;
  if (structure === undefined) return <RequestBody body={input.body} />;
  const hidden = structure.checks.length - CHECKS_SHOWN;
  const checks =
    allChecks || hidden <= 0 ? structure.checks : structure.checks.slice(0, CHECKS_SHOWN);
  const lead = structure.rest[0];
  return (
    <>
      {structure.headline === "" ? null : (
        <Text variant="panel" tone="primary" heading>
          {structure.headline}
        </Text>
      )}
      {lead === undefined ? null : (
        <Text variant="body" tone="secondary">
          {lead}
        </Text>
      )}
      {checks.length === 0 ? null : (
        <View style={styles.lines}>
          <Text variant="meta" heading>
            {t("sheet.humanCheck.checks")}
          </Text>
          <DashList label={t("sheet.humanCheck.checks")} items={checks} />
          {allChecks || hidden <= 0 ? null : (
            <View style={styles.start}>
              <TextButton
                label={t("sheet.humanCheck.more", { count: hidden })}
                onPress={() => setAllChecks(true)}
              />
            </View>
          )}
        </View>
      )}
      {structure.risk.length === 0 ? null : (
        <View testID="human-check-risk" style={styles.lines}>
          <Text variant="meta" heading>
            {t("sheet.humanCheck.risk")}
          </Text>
          {structure.risk.map((line, index) => (
            <Text key={`${index}:${line}`} variant="body" tone="primary">
              {line}
            </Text>
          ))}
        </View>
      )}
      {structure.refs.length === 0 ? null : (
        <TagList
          label={t("sheet.humanCheck.refs")}
          items={structure.refs.map((ref) => {
            const { href } = ref;
            return { text: ref.text, onPress: href === null ? null : () => void openLink(href) };
          })}
        />
      )}
    </>
  );
}

function headlineOf(input: HumanCheckInput): string {
  const headline = input.structure?.headline ?? "";
  return headline === "" ? (input.body.trim().split("\n")[0] ?? "") : headline;
}

function HumanCheckForm({
  run,
  input,
  port,
  disabled,
  composing,
  onComposingChange,
  onSent,
}: {
  run: DashboardRun;
  input: HumanCheckInput;
  port: RunPort;
  disabled: boolean;
  composing: boolean;
  onComposingChange: (composing: boolean) => void;
  onSent: () => void;
}) {
  const [note, setNote] = useState("");
  const [folded, setFolded] = useState(false);
  const field = useRef<ComponentRef<typeof TextInput>>(null);
  useEffect(() => {
    if (composing) field.current?.focus();
  }, [composing]);
  const { sending, busyLabel, message, messageTone, locked, send } = useRunWrite(
    port,
    run,
    onSent,
    disabled,
  );
  const [pressed, setPressed] = useState<V1HumanCheckDecision | null>(null);
  const decide = (decision: V1HumanCheckDecision, written: string) => {
    setPressed(decision);
    void send({ action: "human-check", questionId: input.questionId, decision, note: written });
  };
  const labelOf = (decision: V1HumanCheckDecision, idle: string) =>
    pressed === decision ? (busyLabel ?? idle) : idle;
  const off = disabled || sending || locked;
  if (composing) {
    return (
      <>
        <SheetBody fill>
          <Text variant="meta" numberOfLines={2}>
            {headlineOf(input)}
          </Text>
          <TextField
            ref={field}
            multiline
            grow
            labelHidden
            label={t("actions.humanCheck.noteLabel")}
            placeholder={t("actions.humanCheck.noteLabel")}
            maxLength={V1_TEXT_MAX_LENGTH}
            value={note}
            onChangeText={setNote}
          />
        </SheetBody>
        <SheetFooter>
          <SheetMessage message={message} tone={messageTone} />
          <View style={styles.buttonRow}>
            <View style={styles.cancelSlot}>
              <Button
                large
                label={t("actions.humanCheck.cancelNote")}
                disabled={sending}
                onPress={() => onComposingChange(false)}
              />
            </View>
            <View style={styles.grow}>
              <Button
                large
                variant="confirm"
                label={labelOf("changes-requested", t("actions.humanCheck.sendNote"))}
                disabled={off}
                onPress={() => decide("changes-requested", note.trim())}
              />
            </View>
          </View>
        </SheetFooter>
      </>
    );
  }
  return (
    <>
      <SheetBody>
        <HumanCheckBrief input={input} />
      </SheetBody>
      <AnswerDock>
        <SheetMessage message={message} tone={messageTone} />
        {folded ? (
          <FoldedBand
            label={t("sheet.questionDot.check")}
            actionLabel={t("actions.humanCheck.unfold")}
            onPress={() => setFolded(false)}
          />
        ) : (
          <>
            <Button
              large
              variant="confirm"
              label={labelOf("confirmed", t("actions.humanCheck.confirm"))}
              disabled={off}
              onPress={() => decide("confirmed", "")}
            />
            <Button
              large
              label={t("actions.humanCheck.requestChanges")}
              disabled={off}
              onPress={() => onComposingChange(true)}
            />
            <View style={styles.center}>
              <TextButton label={t("actions.humanCheck.later")} onPress={() => setFolded(true)} />
            </View>
          </>
        )}
      </AnswerDock>
    </>
  );
}

type PermissionInput = Extract<AppRunInput, { kind: "permission" }>;

function DenyForm({
  run,
  input,
  port,
  disabled,
  onSent,
}: {
  run: DashboardRun;
  input: PermissionInput;
  port: RunPort;
  disabled: boolean;
  onSent: () => void;
}) {
  const [reason, setReason] = useState("");
  const folded = useKeyboardVisible();
  const { sending, busyLabel, message, messageTone, locked, send } = useRunWrite(
    port,
    run,
    onSent,
    disabled,
  );
  return (
    <>
      <SheetBody fill={folded}>
        {folded ? (
          <FoldedRequest run={run} kind="permission" text={input.detail} />
        ) : (
          <Text variant="body" tone="primary">
            {input.detail}
          </Text>
        )}
        {folded ? null : <Text variant="meta">{t("actions.deny.allowOnRunner")}</Text>}
        <TextField
          multiline
          grow={folded}
          label={t("actions.deny.reasonLabel")}
          maxLength={V1_TEXT_MAX_LENGTH}
          value={reason}
          onChangeText={setReason}
        />
      </SheetBody>
      <SheetFooter>
        <SheetMessage message={message} tone={messageTone} />
        <Button
          variant="danger"
          label={busyLabel ?? t("actions.deny.send")}
          disabled={disabled || sending || locked}
          onPress={() =>
            void send({ action: "deny", promptId: input.promptId, reason: reason.trim() })
          }
        />
      </SheetFooter>
    </>
  );
}

type InputRef =
  | { kind: "question" | "human-check"; questionId: string }
  | { kind: "permission"; promptId: string }
  | { kind: "unknown" };

function inputIdOf(input: InputRef): string | null {
  switch (input.kind) {
    case "question":
    case "human-check":
      return input.questionId;
    case "permission":
      return input.promptId;
    case "unknown":
      return null;
  }
}

function waitingInputOf(detail: AppRunDetail | null, run: DashboardRun) {
  if (detail !== null) return detail.state === "waiting-for-input" ? detail.input : null;
  return run.state === "waiting-for-input" ? run.input : null;
}

function questionDotOf(
  detail: AppRunDetail | null,
  run: DashboardRun,
  handled: ReadonlySet<string>,
): QuestionTabDot | null {
  const input = waitingInputOf(detail, run);
  if (input === null) return null;
  const id = inputIdOf(input);
  if (id !== null && handled.has(id)) return null;
  return questionTabDot(input);
}

function handledLineOf(input: AppRunInput): MessageKey {
  switch (input.kind) {
    case "question":
      return "sheet.waitingFor.questionAnswered";
    case "human-check":
      return "sheet.waitingFor.humanCheckAnswered";
    case "permission":
      return "sheet.waitingFor.permissionDenied";
    case "unknown":
      return "sheet.inputUnknown";
  }
}

function NoQuestion({ run, detail }: { run: DashboardRun; detail: AppRunDetail }) {
  const asked = run.state === "waiting-for-input" && run.input !== null;
  if (asked || (detail.lastAnswer ?? null) !== null) {
    return <SheetEmpty title={t("sheet.question.noneWaiting")} />;
  }
  if (detail.state === "ended") return <SheetEmpty title={t("sheet.question.noneEnded")} />;
  return <SheetEmpty title={t("sheet.question.none")} detail={t("sheet.question.noneYet")} />;
}

interface QuestionTabProps {
  run: DashboardRun;
  detail: AppRunDetail;
  port: RunPort;
  disabled: boolean;
  handled: ReadonlySet<string>;
  composing: boolean;
  onComposingChange: (composing: boolean) => void;
  onHandled: (id: string) => void;
  onAnswered: (sent: SentAnswer) => void;
}

function QuestionTabBody({
  run,
  detail,
  port,
  disabled,
  handled,
  composing,
  onComposingChange,
  onHandled,
  onAnswered,
}: QuestionTabProps) {
  const input = detail.state === "waiting-for-input" ? detail.input : null;
  if (input === null) {
    return (
      <SheetBody>
        <NoQuestion run={run} detail={detail} />
      </SheetBody>
    );
  }
  const id = inputIdOf(input);
  const open = id !== null && !handled.has(id);
  if (input.kind === "question" && open && !input.answered) {
    return (
      <AnswerForm
        key={input.questionId}
        run={run}
        input={input}
        port={port}
        disabled={disabled}
        onAnswered={onAnswered}
      />
    );
  }
  if (input.kind === "human-check" && open && !input.answered) {
    return (
      <HumanCheckForm
        key={input.questionId}
        run={run}
        input={input}
        port={port}
        disabled={disabled}
        composing={composing}
        onComposingChange={onComposingChange}
        onSent={() => onHandled(input.questionId)}
      />
    );
  }
  if (input.kind === "permission" && open && !input.denied) {
    return (
      <DenyForm
        key={input.promptId}
        run={run}
        input={input}
        port={port}
        disabled={disabled}
        onSent={() => onHandled(input.promptId)}
      />
    );
  }
  return (
    <SheetBody>
      <SheetMessage message={t(handledLineOf(input))} tone="secondary" />
    </SheetBody>
  );
}

function CancelConfirm({
  run,
  port,
  disabled,
  onClose,
}: {
  run: DashboardRun;
  port: RunPort;
  disabled: boolean;
  onClose: () => void;
}) {
  const { sending, busyLabel, message, messageTone, locked, send } = useRunWrite(
    port,
    run,
    () => {
      AccessibilityInfo.announceForAccessibility(t("actions.cancel.done"));
      onClose();
    },
    disabled,
  );
  const closeSheet = useCloseUnlessSending(onClose);
  return (
    <>
      <ContextLine run={run} />
      <Text variant="body">{t("actions.cancel.body")}</Text>
      <SheetMessage message={message} tone={messageTone} />
      <Button
        variant="danger"
        label={busyLabel ?? t("actions.cancel.confirm")}
        disabled={disabled || sending || locked}
        onPress={() => void send({ action: "cancel" })}
      />
      <Button label={t("common.close")} disabled={sending} onPress={closeSheet} />
    </>
  );
}

function CancelSheet({
  run,
  port,
  disabled,
  onClose,
}: {
  run: DashboardRun;
  port: RunPort;
  disabled: boolean;
  onClose: () => void;
}) {
  const closeSheet = useCloseUnlessSending(onClose);
  return (
    <Sheet
      visible
      title={t("actions.cancel.title")}
      closeLabel={t("common.close")}
      onClose={closeSheet}
    >
      <CancelConfirm run={run} port={port} disabled={disabled} onClose={onClose} />
    </Sheet>
  );
}

function RetryForm({
  run,
  detail,
  port,
  disabled,
  sharedUnconfirmed,
  onContinue,
  onClose,
}: {
  run: DashboardRun;
  detail: AppRunDetail;
  port: RunPort;
  disabled: boolean;
  sharedUnconfirmed: UnconfirmedWrite;
  onContinue: () => void;
  onClose: () => void;
}) {
  const { sending, busyLabel, message, messageTone, locked, unconfirmed, send } = useRunWrite(
    port,
    run,
    () => {
      AccessibilityInfo.announceForAccessibility(t("actions.retry.done"));
      onClose();
    },
    disabled,
    sharedUnconfirmed,
  );
  const { retry, continue: continueOffer } = detail.nextActions;
  if (retry === "not-offered" || retry === "unknown") {
    return (
      <SheetBody>
        <ContextLine run={run} />
        <SheetMessage message={t("actions.refused.run.state-changed")} tone="secondary" />
      </SheetBody>
    );
  }
  return (
    <>
      <SheetBody>
        <ContextLine run={run} />
        {retry === "available" ? (
          <>
            <Text variant="body" tone="primary">
              {t("actions.retry.body")}
            </Text>
            <Text variant="meta">
              {t("actions.retry.same", {
                runner: detail.runner?.name ?? t("card.noRunner"),
                agent: agentName(detail.agent),
              })}
            </Text>
          </>
        ) : (
          <SheetMessage message={t("actions.retry.unavailable")} tone="secondary" />
        )}
        {continueOffer === "agent-running" ? (
          <Text variant="meta">{t("actions.continue.agentRunning")}</Text>
        ) : null}
      </SheetBody>
      <SheetFooter>
        <SheetMessage message={message} tone={messageTone} />
        <Button
          variant="primary"
          label={busyLabel ?? t("actions.retry.confirm")}
          disabled={disabled || sending || locked || retry !== "available"}
          onPress={() => void send({ action: "retry" })}
        />
        {continueOffer === "available" ? (
          <Button
            label={t("actions.continue.open")}
            disabled={disabled || sending || unconfirmed}
            onPress={onContinue}
          />
        ) : null}
      </SheetFooter>
    </>
  );
}

function ContinueForm({
  run,
  port,
  disabled,
  sharedUnconfirmed,
  onBack,
  onClose,
}: {
  run: DashboardRun;
  port: RunPort;
  disabled: boolean;
  sharedUnconfirmed: UnconfirmedWrite;
  onBack: () => void;
  onClose: () => void;
}) {
  const [text, setText] = useState("");
  const { sending, busyLabel, message, messageTone, locked, send } = useRunWrite(
    port,
    run,
    onClose,
    disabled,
    sharedUnconfirmed,
  );
  const trimmed = text.trim();
  return (
    <>
      <SheetBody>
        <ContextLine run={run} />
        <Text variant="body" tone="primary">
          {t("actions.continue.body")}
        </Text>
        <TextField
          multiline
          label={t("actions.continue.messageLabel")}
          placeholder={t("actions.continue.messagePlaceholder")}
          maxLength={V1_CONTINUE_MESSAGE_MAX_LENGTH}
          value={text}
          onChangeText={setText}
        />
      </SheetBody>
      <SheetFooter>
        <SheetMessage message={message} tone={messageTone} />
        <Button
          variant="primary"
          label={busyLabel ?? t("actions.continue.confirm")}
          disabled={disabled || sending || locked || trimmed === ""}
          onPress={() => void send({ action: "continue", message: trimmed })}
        />
        <Button label={t("actions.continue.back")} disabled={sending} onPress={onBack} />
      </SheetFooter>
    </>
  );
}

function RetrySheet({
  run,
  port,
  disabled,
  onClose,
}: {
  run: DashboardRun;
  port: RunPort;
  disabled: boolean;
  onClose: () => void;
}) {
  const { read, staleNotice } = useRunDetail(port, run, disabled);
  const [continuing, setContinuing] = useState(false);
  const [unconfirmed, setUnconfirmed] = useState(false);
  const sharedUnconfirmed = { value: unconfirmed, set: setUnconfirmed };
  const closeSheet = useCloseUnlessSending(onClose);
  return (
    <Sheet
      visible
      composed
      title={continuing ? t("actions.continue.title") : t("actions.retry.title")}
      closeLabel={t("common.close")}
      onClose={closeSheet}
    >
      <DetailGate read={read} staleNotice={staleNotice}>
        {(detail) =>
          continuing && detail.nextActions.continue === "available" ? (
            <ContinueForm
              run={run}
              port={port}
              disabled={disabled}
              sharedUnconfirmed={sharedUnconfirmed}
              onBack={() => setContinuing(false)}
              onClose={onClose}
            />
          ) : (
            <RetryForm
              run={run}
              detail={detail}
              port={port}
              disabled={disabled}
              sharedUnconfirmed={sharedUnconfirmed}
              onContinue={() => setContinuing(true)}
              onClose={onClose}
            />
          )
        }
      </DetailGate>
    </Sheet>
  );
}

function prReadDiagnosisText(diagnosis: AppPrReadDiagnosis): string | null {
  if (diagnosis.kind === "unknown") return null;
  const { server } = diagnosis;
  if (server.kind === "unknown") return null;
  const serverLogins = server.kind === "gh" ? server.logins.join(", ") : "";
  if (diagnosis.kind === "runner-unknown") {
    return server.kind === "gh"
      ? t("runDetail.prReadDiagnosis.runnerUnknownGh", { runner: diagnosis.runner, serverLogins })
      : t("runDetail.prReadDiagnosis.runnerUnknownToken", { runner: diagnosis.runner });
  }
  const values = { runner: diagnosis.runner, runnerLogin: diagnosis.runnerLogin, serverLogins };
  return server.kind === "gh"
    ? t("runDetail.prReadDiagnosis.differentGh", values)
    : t("runDetail.prReadDiagnosis.differentToken", values);
}

type DetailPullRequest = NonNullable<AppRunDetail["pullRequest"]>;

function hasPrProblem(pr: DetailPullRequest): boolean {
  if (pr.state === "merged" || pr.state === "closed") return false;
  return pr.problems.some((problem) => problem.kind === "ci-failed" || problem.kind === "conflict");
}

function prDotOf(detail: AppRunDetail | null, run: DashboardRun): boolean {
  if (detail === null) return prProblemOf(run);
  return detail.pullRequest !== null && hasPrProblem(detail.pullRequest);
}

function prStateChip(pr: DetailPullRequest): { label: string; tone: ChipTone } | null {
  switch (pr.state) {
    case "open":
      return {
        label: t("sheet.prPage.state.open"),
        tone: hasPrProblem(pr) ? "problem" : "progress",
      };
    case "merged":
      return { label: t("sheet.prPage.state.merged"), tone: "merged" };
    case "closed":
      return { label: t("sheet.prPage.state.closed"), tone: "neutral" };
    case "unknown":
    case null:
      return null;
  }
}

function ciCheckOf(ci: DetailPullRequest["ci"]): Pick<CheckItem, "value" | "mark"> {
  switch (ci) {
    case "success":
      return { value: t("sheet.prPage.ciState.success"), mark: "ok" };
    case "failure":
      return { value: t("sheet.prPage.ciState.failure"), mark: "bad" };
    case "pending":
      return { value: t("sheet.prPage.ciState.pending"), mark: "none" };
    case "none":
    case "unavailable":
    case "unknown":
      return { value: t(`runDetail.ci.${ci}`), mark: "none" };
  }
}

function prChecksOf(pr: DetailPullRequest, merged: boolean): CheckItem[] {
  const conflict = pr.problems.some((problem) => problem.kind === "conflict");
  const done = merged || pr.state === "merged";
  const mergeState = done
    ? "merged"
    : pr.state === "closed"
      ? "closed"
      : mergeableOf(pr) === null
        ? "blocked"
        : "ready";
  return [
    { key: "ci", label: t("sheet.prPage.ci"), ...ciCheckOf(pr.ci) },
    {
      key: "conflict",
      label: t("sheet.prPage.conflict"),
      value: t(conflict ? "sheet.prPage.conflictState.yes" : "sheet.prPage.conflictState.no"),
      mark: conflict ? "bad" : "ok",
    },
    {
      key: "merge",
      label: t("sheet.prPage.merge"),
      value: t(`sheet.prPage.mergeState.${mergeState}`),
      mark: done ? "ok" : "none",
    },
  ];
}

function prUnreadLine(detail: AppRunDetail): string | null {
  if (detail.prReadError === null) return null;
  const diagnosis =
    detail.prReadDiagnosis === null ? null : prReadDiagnosisText(detail.prReadDiagnosis);
  return diagnosis ?? t(`runDetail.prUnread.${detail.prReadError}`);
}

interface MergeSlot {
  run: DashboardRun;
  port: RunPort;
  disabled: boolean;
  merged: boolean;
  onMerged: () => void;
  reload: () => void;
}

function waitingHumanCheck(detail: AppRunDetail): boolean {
  return detail.input?.kind === "human-check" && !detail.input.answered;
}

function mergeBlockedText(merge: AppPrMerge): string | null {
  if (merge.noPermission) return t("runDetail.merge.noPermission");
  return merge.blocked === null ? null : t(`runDetail.merge.blocked.${merge.blocked}`);
}

function mergeableOf(pr: DetailPullRequest): AppPrMerge | null {
  if (pr.state !== "open" || pr.merge === null) return null;
  return mergeBlockedText(pr.merge) === null ? pr.merge : null;
}

function MergeControl({
  merge,
  humanCheck,
  slot,
}: {
  merge: AppPrMerge;
  humanCheck: boolean;
  slot: MergeSlot;
}) {
  const [picked, setPicked] = useState<V1MergeMethod>(merge.defaultMethod);
  const [choosing, setChoosing] = useState(false);
  const method = merge.methods.includes(picked) ? picked : merge.defaultMethod;
  const { sending, busyLabel, message, messageTone, unconfirmed, send } = useRunWrite(
    slot.port,
    slot.run,
    slot.onMerged,
    slot.disabled,
  );
  const blocked = mergeBlockedText(merge);
  const hint = blocked === null && humanCheck ? t("runDetail.merge.humanCheck") : null;
  return (
    <View style={styles.merge}>
      <SplitButton
        label={
          busyLabel === null ? t(`runDetail.merge.button.${method}`) : t("runDetail.merge.busy")
        }
        groupLabel={t("runDetail.merge.group")}
        menuLabel={t("runDetail.merge.menu")}
        disabled={blocked !== null || slot.disabled || sending || unconfirmed}
        onPress={() =>
          void send({ action: "merge", method, expectedHead: merge.headCommit }).then((outcome) => {
            if (outcome?.kind === "refused") slot.reload();
          })
        }
        {...(merge.methods.length > 1 ? { onMenuPress: () => setChoosing(true) } : {})}
      />
      {blocked === null ? null : (
        <Text variant="small" tone="problem">
          {blocked}
        </Text>
      )}
      {hint === null ? null : <Text variant="small">{hint}</Text>}
      <SheetMessage message={message} tone={messageTone} />
      <Sheet
        visible={choosing}
        title={t("runDetail.merge.methodTitle")}
        closeLabel={t("common.close")}
        onClose={() => setChoosing(false)}
      >
        <View accessibilityRole="radiogroup" accessibilityLabel={t("runDetail.merge.methodTitle")}>
          {merge.methods.map((option) => (
            <RadioRow
              key={option}
              label={t(`runDetail.merge.option.${option}`)}
              selected={option === method}
              onPress={() => {
                setPicked(option);
                setChoosing(false);
                AccessibilityInfo.announceForAccessibility(
                  t("runDetail.merge.picked", {
                    method: t(`runDetail.merge.button.${option}`),
                  }),
                );
              }}
            />
          ))}
        </View>
      </Sheet>
    </View>
  );
}

function PrTitle({ detail }: { detail: AppRunDetail }) {
  const pr = detail.pullRequest;
  const state = pr === null ? null : prStateChip(pr);
  return (
    <View testID="pr-title" style={styles.prTitle}>
      {pr === null ? null : (
        <>
          <BrandMark name="github" />
          <Text variant="panel">{t("runDetail.prLink", { pr: pr.displayId })}</Text>
        </>
      )}
      {state === null ? null : <Chip label={state.label} tone={state.tone} size="row" />}
      {detail.prReadError === null ? null : (
        <Chip label={t("runDetail.prUnreadChip")} tone="problem" size="row" />
      )}
    </View>
  );
}

function PrPage({ detail, mergeSlot }: { detail: AppRunDetail; mergeSlot: MergeSlot }) {
  const openLink = useOpenLink();
  const [linkFailure, setLinkFailure] = useState<"demo" | "failed" | null>(null);
  const openPr = async (url: string) => {
    setLinkFailure(null);
    const outcome = await openLink(url);
    setLinkFailure(outcome === "opened" ? null : outcome);
  };
  const pr = detail.pullRequest;
  const line = prUnreadLine(detail);
  const blocked = pr?.state === "open" && pr.merge !== null ? mergeBlockedText(pr.merge) : null;
  const merge = pr === null || mergeSlot.merged ? null : mergeableOf(pr);
  return (
    <SheetBody>
      {mergeSlot.merged ? (
        <Text variant="meta" tone="secondary">
          {t("runDetail.merge.done")}
        </Text>
      ) : null}
      <PrTitle detail={detail} />
      {pr === null ? null : <CheckList items={prChecksOf(pr, mergeSlot.merged)} />}
      {blocked === null || mergeSlot.merged ? null : (
        <Text variant="meta" tone="problem">
          {blocked}
        </Text>
      )}
      {line === null ? null : (
        <Text variant="meta" tone="secondary">
          {line}
        </Text>
      )}
      <SheetSpacer />
      {merge === null ? null : (
        <MergeControl merge={merge} humanCheck={waitingHumanCheck(detail)} slot={mergeSlot} />
      )}
      {pr === null || !isWebLink(pr.url) ? null : (
        <Button label={t("sheet.prPage.openGithub")} onPress={() => void openPr(pr.url)} />
      )}
      <SheetMessage
        message={linkFailure === null ? null : prOpenMessage(linkFailure)}
        tone={linkFailure === "demo" ? "secondary" : "problem"}
      />
    </SheetBody>
  );
}

function factsOf(detail: AppRunDetail): FactItem[] {
  const facts: FactItem[] = [
    {
      key: "runner",
      label: t("sheet.runner"),
      value: detail.runner?.name ?? t("sheet.noRunner"),
      empty: detail.runner === null,
    },
    { key: "agent", label: t("sheet.agent"), value: agentName(detail.agent) },
  ];
  const { executionMs } = detail;
  if (executionMs !== undefined) {
    facts.push({
      key: "worked",
      label: t("sheet.worked"),
      value: executionMs === null ? t("sheet.notStarted") : formatDuration(executionMs),
      empty: executionMs === null,
      tabular: true,
    });
  }
  return facts;
}

type ControlSheet = "cancel" | "retry" | null;

function RunControls({
  run,
  detail,
  port,
  disabled,
  reload,
}: {
  run: DashboardRun;
  detail: AppRunDetail;
  port: RunPort;
  disabled: boolean;
  reload: () => void;
}) {
  const [opened, setOpened] = useState<ControlSheet>(null);
  const [cleared, setCleared] = useState(false);
  const { sending, busyLabel, message, messageTone, locked, send } = useRunWrite(
    port,
    run,
    reload,
    disabled,
  );
  const clearing = useRunWrite(port, run, () => undefined, disabled);
  const clearTodo = async () => {
    const outcome = await clearing.send({ action: "clear-todo" });
    if (outcome?.kind !== "sent") return;
    setCleared(true);
    AccessibilityInfo.announceForAccessibility(t("actions.clearTodo.done"));
  };
  const { retry } = detail.nextActions;
  const canResume = detail.availableControl === "resume";
  const canRetry = retry === "available" || retry === "unavailable";
  const canClear = canClearTodo(run) && !cleared;
  const canCancel = detail.state !== "ended" && detail.state !== "unknown" && !detail.cancelling;
  if (!canResume && !canRetry && !canClear && !canCancel) return null;
  const closeControl = () => {
    setOpened(null);
    reload();
  };
  return (
    <View style={styles.group}>
      <SheetMessage message={message} tone={messageTone} />
      <SheetMessage message={clearing.message} tone={clearing.messageTone} />
      <View style={styles.buttonRow}>
        {canResume ? (
          <View style={styles.grow}>
            <Button
              label={busyLabel ?? t("card.resume")}
              disabled={disabled || sending || locked}
              onPress={() => void send({ action: "resume" })}
            />
          </View>
        ) : null}
        {canRetry ? (
          <View style={styles.grow}>
            <Button label={t("card.retry")} onPress={() => setOpened("retry")} />
          </View>
        ) : null}
        {canClear ? (
          <View style={styles.grow}>
            <Button
              label={clearing.busyLabel ?? t("actions.menu.clearTodo")}
              accessibilityLabel={t("actions.menu.clearTodo")}
              accessibilityHint={t("cardSheet.clearTodoHint")}
              disabled={disabled || clearing.sending || clearing.locked}
              onPress={() => void clearTodo()}
            />
          </View>
        ) : null}
        {canCancel ? (
          <View style={styles.grow}>
            <Button
              variant="danger"
              label={t("actions.menu.cancel")}
              onPress={() => setOpened("cancel")}
            />
          </View>
        ) : null}
      </View>
      {opened === "cancel" ? (
        <CancelSheet run={run} port={port} disabled={disabled} onClose={closeControl} />
      ) : null}
      {opened === "retry" ? (
        <RetrySheet run={run} port={port} disabled={disabled} onClose={closeControl} />
      ) : null}
    </View>
  );
}

function RunTabBody({
  run,
  detail,
  port,
  disabled,
  reload,
}: {
  run: DashboardRun;
  detail: AppRunDetail;
  port: RunPort;
  disabled: boolean;
  reload: () => void;
}) {
  const { agentResult, startError } = detail.summary;
  return (
    <SheetBody>
      <TicketCard run={run} port={port} project={detail.trackerProject} />
      <FactCells items={factsOf(detail)} />
      <View>
        <DefinitionRow label={t("sheet.agentResult")}>
          <Text variant="body" tone={agentResult === null ? "tertiary" : "primary"}>
            {agentResult === null ? t("sheet.noAgentResult") : t(`card.agentResult.${agentResult}`)}
          </Text>
          {startError === null ? null : (
            <Text variant="meta" tone="problem">
              {startError}
            </Text>
          )}
        </DefinitionRow>
      </View>
      <SheetSpacer />
      <RunControls run={run} detail={detail} port={port} disabled={disabled} reload={reload} />
    </SheetBody>
  );
}

function PrTabBody({ detail, mergeSlot }: { detail: AppRunDetail; mergeSlot: MergeSlot }) {
  if (detail.pullRequest === null && detail.prReadError === null) {
    return (
      <SheetBody>
        <SheetEmpty
          title={t("sheet.pr.none")}
          detail={t(detail.state === "ended" ? "sheet.pr.noneEnded" : "sheet.pr.noneYet")}
        />
      </SheetBody>
    );
  }
  return <PrPage detail={detail} mergeSlot={mergeSlot} />;
}

function questionReadOf(view: RunDetailView): RunRead<AppRunDetail> | null {
  if (view.fresh) return view.read;
  if (view.read !== null && view.read.kind !== "ok") return view.read;
  return view.staleNotice === null ? null : { kind: "unavailable" };
}

function RunSheet({
  run,
  tab: openedTab,
  port,
  disabled,
  onClose,
}: {
  run: DashboardRun;
  tab: SheetTab;
  port: RunPort;
  disabled: boolean;
  onClose: () => void;
}) {
  const view = useRunDetail(port, run, disabled, true);
  const { read, staleNotice, reload } = view;
  const closeSheet = useCloseUnlessSending(onClose);
  const keyboard = useKeyboardVisible();
  const [tab, setTab] = useState<SheetTab>(openedTab);
  const [lastOpened, setLastOpened] = useState<SheetTab>(openedTab);
  if (lastOpened !== openedTab) {
    setLastOpened(openedTab);
    setTab(openedTab);
  }
  const [composing, setComposing] = useState(false);
  const [handled, setHandled] = useState<ReadonlySet<string>>(new Set());
  const [sent, setSent] = useState<SentAnswer | null>(null);
  const [merged, setMerged] = useState(false);
  const detail = read?.kind === "ok" ? read.value : null;
  const questionRead = questionReadOf(view);
  const sentState =
    sent === null
      ? null
      : sentStateOf(questionRead?.kind === "ok" ? questionRead.value : null, sent);
  const waitingDelivery = sentState === "sending";
  useEffect(() => {
    if (!waitingDelivery) return;
    const timer = setTimeout(reload, DELIVERY_POLL_MS);
    return () => clearTimeout(timer);
  }, [waitingDelivery, read, reload]);
  const markHandled = (id: string) => {
    setHandled((current) => new Set(current).add(id));
    setComposing(false);
  };
  const handle = (id: string) => {
    markHandled(id);
    reload();
  };
  const answered = (next: SentAnswer) => {
    setSent(next);
    markHandled(next.questionId);
  };
  const onMerged = () => {
    setMerged(true);
    AccessibilityInfo.announceForAccessibility(t("runDetail.merge.done"));
    reload();
  };
  const tabs = sheetTabs(detail?.state ?? run.state);
  const shownTab = tabs.includes(tab) ? tab : "run";
  const dot = questionDotOf(detail, run, handled);
  const prDot = prDotOf(detail, run);
  const header =
    composing || keyboard ? undefined : (
      <SegmentedControl<SheetTab>
        label={t("sheet.tabs.label")}
        options={tabs.map((value) => ({
          value,
          label: t(`sheet.tabs.${value}`),
          dot:
            value === "question" && dot !== null
              ? { tone: dot, label: t(`sheet.questionDot.${dot}`) }
              : value === "pr" && prDot
                ? { tone: "problem", label: t("sheet.prDot") }
                : null,
        }))}
        value={shownTab}
        onChange={(next) => {
          Keyboard.dismiss();
          setTab(next);
        }}
      />
    );
  const body = (() => {
    switch (shownTab) {
      case "run":
        return (
          <DetailGate
            read={read}
            staleNotice={staleNotice}
            failedExtra={<TicketCard run={run} port={port} />}
          >
            {(loaded) => (
              <RunTabBody
                run={run}
                detail={loaded}
                port={port}
                disabled={disabled}
                reload={reload}
              />
            )}
          </DetailGate>
        );
      case "pr":
        return (
          <DetailGate read={read} staleNotice={staleNotice}>
            {(loaded) => (
              <PrTabBody
                detail={loaded}
                mergeSlot={{ run, port, disabled, merged, onMerged, reload }}
              />
            )}
          </DetailGate>
        );
      case "question":
        if (sent !== null && sentState !== null && sentState !== "moved-on") {
          return <SentAnswerView sent={sent} delivered={sentState === "delivered"} />;
        }
        return (
          <DetailGate read={questionRead} staleNotice={null}>
            {(loaded) => (
              <QuestionTabBody
                run={run}
                detail={loaded}
                port={port}
                disabled={disabled}
                handled={handled}
                composing={composing}
                onComposingChange={setComposing}
                onHandled={handle}
                onAnswered={answered}
              />
            )}
          </DetailGate>
        );
    }
  })();
  return (
    <Sheet
      visible
      composed
      fixed
      fill={keyboard || composing}
      title={
        composing ? t("actions.humanCheck.requestChanges") : (run.ticketTitle ?? run.ticketKey)
      }
      {...(composing || keyboard ? {} : { eyebrow: <RunEyebrow run={run} /> })}
      {...(header === undefined ? {} : { header })}
      closeLabel={t("common.close")}
      onClose={closeSheet}
    >
      {body}
    </Sheet>
  );
}

export function ticketOpenMessage(outcome: "demo" | "failed"): string {
  return outcome === "demo" ? t("common.demoLink") : t("actions.menu.ticketFailed");
}

export function prOpenMessage(outcome: "demo" | "failed"): string {
  return outcome === "demo" ? t("common.demoLink") : t("actions.menu.prFailed");
}

function TicketCard({
  run,
  port,
  project,
}: {
  run: DashboardRun;
  port: RunPort;
  project?: string | undefined;
}) {
  const [opening, setOpening] = useState(false);
  const [failure, setFailure] = useState<"demo" | "failed" | null>(null);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const open = async () => {
    setOpening(true);
    setFailure(null);
    const outcome = await openTicket(port, run);
    if (!mounted.current) return;
    setOpening(false);
    setFailure(outcome === "opened" ? null : outcome);
  };
  return (
    <>
      <LinkCard
        mark="linear"
        title={run.ticketKey}
        caption={
          project === undefined
            ? t("sheet.ticketCard.caption")
            : t("sheet.ticketCard.captionWithProject", { project })
        }
        actionLabel={t("sheet.ticketCard.open")}
        accessibilityLabel={t("cardSheet.ticketTileLabel", { key: run.ticketKey })}
        disabled={opening}
        onPress={() => void open()}
      />
      <SheetMessage
        message={failure === null ? null : ticketOpenMessage(failure)}
        tone={failure === "demo" ? "secondary" : "problem"}
      />
    </>
  );
}

function RunEyebrow({ run }: { run: DashboardRun }) {
  const status = statusOf(run);
  const time = timeOf(run);
  return (
    <View style={styles.eyebrow}>
      <Text variant="meta">{run.ticketKey}</Text>
      <StatusPill status={status} label={t(`status.${status}`)} />
      {time === null ? null : (
        <Text variant="meta" tabular>
          {t("cardSheet.time", { time })}
        </Text>
      )}
    </View>
  );
}

interface RunSheetsProps {
  sheet: OpenRunSheet | null;
  port: RunPort;
  disabled: boolean;
  onClose: () => void;
}

export function RunSheets({ sheet, ...rest }: RunSheetsProps) {
  const [sendingLock] = useState(createLock);
  if (sheet === null) return null;
  return (
    <SendingLock.Provider value={sendingLock}>
      <OpenSheet sheet={sheet} {...rest} />
    </SendingLock.Provider>
  );
}

function OpenSheet({ sheet, port, disabled, onClose }: RunSheetsProps & { sheet: OpenRunSheet }) {
  switch (sheet.kind) {
    case "run":
      return (
        <RunSheet
          key={sheet.run.id}
          run={sheet.run}
          tab={sheet.tab}
          port={port}
          disabled={disabled}
          onClose={onClose}
        />
      );
    case "cancel":
      return (
        <CancelSheet
          key={sheet.run.id}
          run={sheet.run}
          port={port}
          disabled={disabled}
          onClose={onClose}
        />
      );
    case "retry":
      return (
        <RetrySheet
          key={sheet.run.id}
          run={sheet.run}
          port={port}
          disabled={disabled}
          onClose={onClose}
        />
      );
    case "notice":
      return (
        <Sheet visible title={sheet.title} closeLabel={t("common.close")} onClose={onClose}>
          <Text variant="body" accessibilityRole="alert">
            {sheet.message}
          </Text>
          <Button label={t("common.close")} onPress={onClose} />
        </Sheet>
      );
  }
}

const styles = StyleSheet.create({
  group: { gap: space.s2 },
  lines: { gap: space.s1 },
  grow: { flexGrow: 1, flexShrink: 1, flexBasis: 0 },
  buttonRow: { flexDirection: "row", gap: space.s2 },
  cancelSlot: { width: size.cancelSlot },
  start: { alignItems: "flex-start" },
  center: { alignItems: "center" },
  prTitle: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: space.s2 },
  eyebrow: { flexDirection: "row", alignItems: "center", gap: space.s2 },
  merge: { gap: space.px6 },
});
