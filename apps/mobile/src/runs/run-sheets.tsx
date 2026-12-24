import { V1_CONTINUE_MESSAGE_MAX_LENGTH } from "@ganger/api";
import type {
  AppPrReadDiagnosis,
  AppRunDetail,
  AppRunInput,
  AppPrMerge,
  V1MergeMethod,
} from "@ganger/api";
import { questionTabDot, sheetTabs } from "@ganger/app/sheet-tabs";
import type { QuestionTabDot, SheetTab } from "@ganger/app/sheet-tabs";
import { useContext, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { AccessibilityInfo, Keyboard, StyleSheet, View } from "react-native";

import { lastReadText } from "../connection/stale-band";
import type { DashboardRun } from "../dashboard/model";
import { canClearTodo, statusOf, timeOf } from "../dashboard/run-card";
import { BrandMark } from "../design/brand";
import {
  Button,
  CheckList,
  Chip,
  DefinitionRow,
  FactCells,
  LinkCard,
  NoticeBand,
  RadioRow,
  SegmentedControl,
  SentStatus,
  Sheet,
  SheetBody,
  SheetEmpty,
  SheetFooter,
  SheetOpenRequest,
  SheetSpacer,
  SplitButton,
  StatusPill,
  TextField,
} from "../design/components";
import type { CheckItem, ChipTone, FactItem, SentState } from "../design/components";
import { useKeyboardVisible } from "../design/keyboard";
import { Text } from "../design/text";
import { space } from "../design/tokens";
import { agentName, formatDuration } from "../format";
import { t } from "../i18n";
import type { MessageKey } from "../i18n";
import { isWebLink } from "./body-parts";
import { InputHistorySection, useInputHistory } from "./input-history";
import type { InputHistory } from "./input-history";
import { useInputSend } from "./input-send";
import type { InputSender, SentInput } from "./input-send";
import { useOpenLink } from "./link-opening";
import { openTicket } from "./open-link";
import { HumanCheckForm, PermissionForm, QuestionForm } from "./question-tab";
import type { RunPort, RunRead } from "./run-port";
import { SendingLock, createLock, useCloseUnlessSending, useRunWrite } from "./run-write";
import type { UnconfirmedWrite } from "./run-write";
import { SheetMessage } from "./sheet-message";
import { prProblemOf } from "./sheet-tab";

export { outcomeMessage } from "./run-write";

export type OpenRunSheet =
  | { kind: "run"; run: DashboardRun; tab: SheetTab }
  | { kind: "cancel" | "retry"; run: DashboardRun }
  | { kind: "notice"; id: number; title: string; message: string };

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

type SentPhase = "sending" | "delivered" | "moved-on";

const DELIVERY_POLL_MS = 2_000;
const LATE_DELIVERY_POLL_MS = 10_000;
const UNCONFIRMED_DELIVERY_MS = 30_000;

function sameInput(input: AppRunInput | null, sent: SentInput): boolean {
  if (input === null || input.kind !== sent.kind) return false;
  return inputIdOf(input) === sent.id;
}

function sentPhaseOf(detail: AppRunDetail | null, sent: SentInput): SentPhase {
  if (detail === null) return "sending";
  const { input } = detail;
  const waiting = sameInput(input, sent);
  if (sent.kind === "question") {
    const last = detail.lastAnswer;
    if (last?.questionId === sent.id && last.sentAt !== null) return "delivered";
    if (input !== null && !waiting) return "moved-on";
    if (last === undefined && input === null) return "delivered";
    if (detail.state === "ended") return "moved-on";
    return "sending";
  }
  if (input !== null && !waiting) return "moved-on";
  if (input === null) return detail.state === "ended" ? "moved-on" : "delivered";
  return "sending";
}

function sentStateLabel(state: SentState): string {
  switch (state) {
    case "sending":
      return t("actions.answer.sent.sending");
    case "delivered":
      return t("actions.answer.sent.delivered");
    case "unconfirmed":
      return t("actions.answer.sent.unconfirmed");
  }
}

function SentCard({ sent, state }: { sent: SentInput; state: SentState }) {
  return (
    <SentStatus
      title={t("actions.answer.sent.title")}
      answer={
        sent.note === null
          ? sent.answer
          : t("actions.answer.sent.withNote", { answer: sent.answer, note: sent.note })
      }
      state={state}
      stateLabel={sentStateLabel(state)}
    />
  );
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

function openInputOf(
  detail: AppRunDetail,
  handled: ReadonlySet<string>,
): Exclude<AppRunInput, { kind: "unknown" }> | null {
  const input = detail.state === "waiting-for-input" ? detail.input : null;
  if (input === null || input.kind === "unknown") return null;
  if (handled.has(inputIdOf(input) ?? "")) return null;
  if (input.kind === "permission") return input.denied ? null : input;
  return input.answered ? null : input;
}

interface QuestionTabProps {
  run: DashboardRun;
  detail: AppRunDetail;
  disabled: boolean;
  handled: ReadonlySet<string>;
  sender: InputSender;
  history: InputHistory;
  sentCard: ReactNode;
  sentId: string | null;
}

function QuestionTabBody({
  run,
  detail,
  disabled,
  handled,
  sender,
  history,
  sentCard,
  sentId,
}: QuestionTabProps) {
  const open = openInputOf(detail, handled);
  const top = (
    <InputHistorySection
      history={history}
      waiting={open !== null}
      currentId={sentCard === null ? null : sentId}
    />
  );
  if (sentCard !== null) {
    return (
      <SheetBody>
        {top}
        {sentCard}
      </SheetBody>
    );
  }
  if (open === null) {
    const input = detail.state === "waiting-for-input" ? detail.input : null;
    const hasHistory = history.view.kind === "ok";
    return (
      <SheetBody>
        {top}
        {input !== null ? (
          <SheetMessage message={t(handledLineOf(input))} tone="secondary" />
        ) : hasHistory ? null : (
          <NoQuestion run={run} detail={detail} />
        )}
      </SheetBody>
    );
  }
  switch (open.kind) {
    case "question":
      return (
        <QuestionForm
          key={open.questionId}
          input={open}
          sender={sender}
          disabled={disabled}
          top={top}
        />
      );
    case "human-check":
      return (
        <HumanCheckForm
          key={open.questionId}
          input={open}
          sender={sender}
          disabled={disabled}
          top={top}
        />
      );
    case "permission":
      return (
        <PermissionForm
          key={open.promptId}
          input={open}
          sender={sender}
          disabled={disabled}
          top={top}
        />
      );
  }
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
  onSent = onClose,
}: {
  run: DashboardRun;
  port: RunPort;
  disabled: boolean;
  onClose: () => void;
  onSent?: (() => void) | undefined;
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
              onClose={onSent}
            />
          ) : (
            <RetryForm
              run={run}
              detail={detail}
              port={port}
              disabled={disabled}
              sharedUnconfirmed={sharedUnconfirmed}
              onContinue={() => setContinuing(true)}
              onClose={onSent}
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
  const closeUnlessSending = useCloseUnlessSending(onClose);
  const keyboard = useKeyboardVisible();
  const [tab, setTab] = useState<SheetTab>(openedTab);
  const [lastOpened, setLastOpened] = useState<SheetTab>(openedTab);
  const { pressed } = useContext(SheetOpenRequest);
  const [lastPressed, setLastPressed] = useState(pressed);
  if (lastOpened !== openedTab || lastPressed !== pressed) {
    setLastOpened(openedTab);
    setLastPressed(pressed);
    setTab(openedTab);
  }
  const [handled, setHandled] = useState<ReadonlySet<string>>(new Set());
  const [sent, setSent] = useState<SentInput | null>(null);
  const [late, setLate] = useState(false);
  const [merged, setMerged] = useState(false);
  const detail = read?.kind === "ok" ? read.value : null;
  const questionRead = questionReadOf(view);
  const questionDetail = questionRead?.kind === "ok" ? questionRead.value : null;
  const sentPhase = sent === null ? null : sentPhaseOf(questionDetail, sent);
  const waitingDelivery = sentPhase === "sending";
  useEffect(() => {
    if (!waitingDelivery) return;
    const timer = setTimeout(reload, late ? LATE_DELIVERY_POLL_MS : DELIVERY_POLL_MS);
    return () => clearTimeout(timer);
  }, [waitingDelivery, late, read, reload]);
  useEffect(() => {
    if (!waitingDelivery) return;
    const timer = setTimeout(() => setLate(true), UNCONFIRMED_DELIVERY_MS);
    return () => clearTimeout(timer);
  }, [waitingDelivery, sent]);
  const sender = useInputSend(port, run, disabled, (next) => {
    setSent(next);
    setLate(false);
    setHandled((current) => new Set(current).add(next.id));
    reload();
  });
  const tabs = sheetTabs(detail?.state ?? run.state);
  const shownTab = tabs.includes(tab) ? tab : "run";
  const waiting = questionDetail !== null && openInputOf(questionDetail, handled) !== null;
  const history = useInputHistory(
    port,
    run,
    questionDetail === null
      ? null
      : JSON.stringify([
          questionDetail.state,
          questionDetail.input,
          questionDetail.lastAnswer ?? null,
        ]),
    shownTab === "question",
    waiting,
  );
  const sentState: SentState | null =
    sentPhase === null || sentPhase === "moved-on"
      ? null
      : sentPhase === "sending" && late
        ? "unconfirmed"
        : sentPhase;
  const sentCard =
    sent === null || sentState === null ? null : <SentCard sent={sent} state={sentState} />;
  const onMerged = () => {
    setMerged(true);
    AccessibilityInfo.announceForAccessibility(t("runDetail.merge.done"));
    reload();
  };
  const dot = questionDotOf(detail, run, handled);
  const prDot = prDotOf(detail, run);
  const header = keyboard ? undefined : (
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
        if (sentCard !== null && questionDetail === null) return <SheetBody>{sentCard}</SheetBody>;
        return (
          <DetailGate read={questionRead} staleNotice={null}>
            {(loaded) => (
              <QuestionTabBody
                run={run}
                detail={loaded}
                disabled={disabled}
                handled={handled}
                sender={sender}
                history={history}
                sentCard={sentCard}
                sentId={sent?.id ?? null}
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
      fill={keyboard}
      title={run.ticketTitle ?? run.ticketKey}
      {...(keyboard ? {} : { eyebrow: <RunEyebrow run={run} /> })}
      {...(header === undefined ? {} : { header })}
      closeLabel={t("common.close")}
      onClose={closeUnlessSending}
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
  onSent?: () => void;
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

function OpenSheet({
  sheet,
  port,
  disabled,
  onClose,
  onSent,
}: RunSheetsProps & { sheet: OpenRunSheet }) {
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
          onSent={onSent}
        />
      );
    case "notice":
      return (
        <SheetOpenRequest value={{ request: sheet.id, pressed: 0 }}>
          <Sheet visible title={sheet.title} closeLabel={t("common.close")} onClose={onClose}>
            <Text variant="body" accessibilityRole="alert">
              {sheet.message}
            </Text>
            <Button label={t("common.close")} onPress={onClose} />
          </Sheet>
        </SheetOpenRequest>
      );
  }
}

const styles = StyleSheet.create({
  group: { gap: space.s2 },
  grow: { flexGrow: 1, flexShrink: 1, flexBasis: 0 },
  buttonRow: { flexDirection: "row", gap: space.s2 },
  prTitle: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: space.s2 },
  eyebrow: { flexDirection: "row", alignItems: "center", gap: space.s2 },
  merge: { gap: space.px6 },
});
