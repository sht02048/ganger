import * as stylex from "@stylexjs/stylex";
import {
  Button,
  CodeBlock,
  DefinitionItem,
  DefinitionList,
  ExternalIconLink,
  FactCell,
  FactCells,
  Field,
  Input,
  PanelSection,
  PullRequestIcon,
  QuestionIcon,
  QuestionSent,
  RunIcon,
  Sheet,
  StatusPill,
  Tab,
  TabPanel,
  Tabs,
  Text,
  TextLink,
  buttonStyles,
  textStyles,
} from "@ganger/ui";
import type { PillStatus } from "@ganger/ui";
import { space } from "@ganger/ui/tokens.stylex";
import { useEffect, useRef, useState } from "react";
import type { ReactNode, RefObject } from "react";
import { useTranslations } from "use-intl";
import { LabeledTime } from "../format/labeled-time";
import { useTime } from "../format/time";
import type { InputHistoryItem } from "@ganger/app/home/input-history";
import type { HomeRun, InputWait } from "@ganger/app/home/model";
import { todoTagOf } from "@ganger/app/home/model";
import { readQuestion, sentAnswerOf } from "@ganger/app/question";
import { availableRunControl } from "@ganger/app/run-control-view";
import type { RunControl } from "@ganger/core";
import { HumanCheckAnswer } from "../question/human-check-answer";
import { QuestionAnswer } from "../question/question-answer";
import { runTicketHref } from "../run-ticket-href";
import type { SheetMode } from "./run-card";
import { RunKey, cardStatus, runHref, ticketHref, useRunText } from "./run-text";
import type { AnswerInput, DenyInput, HumanCheckInput } from "./home-screen";
import { answerRejection, denyRejection } from "./rejection";
import { PrTabContent } from "./sheet-pr-tab";
import type { CommitsLoader, MergeHandler } from "./sheet-pr-tab";
import {
  InputHistoryBlock,
  InputHistoryFailed,
  useInputHistory,
  useSharedInputHistoryLoader,
} from "./sheet-input-history";
import type { InputHistoryLoader, SharedInputHistoryLoader } from "./sheet-input-history";
import { hadInput, prTabDot, questionTabDot, sheetTabs } from "./sheet-tabs";
import type { SheetTab } from "./sheet-tabs";
import type { AnswerRejectReason, DenyRejectReason } from "./rejection";

type Permission = Extract<InputWait, { kind: "permission" }>;

type Question = Extract<InputWait, { kind: "question" }>;

interface SentQuestion {
  questionId: string;
  answer: string;
  body: string;
  options: ReadonlyArray<string>;
}

type AnsweredHandler = (sent: SentQuestion) => void;

interface SentView extends SentQuestion {
  delivered: boolean;
}

function sentViewOf(run: HomeRun, sent: SentQuestion | null): SentView | null {
  const input = run.state === "waiting-for-input" ? run.input : null;
  const last = run.lastAnswer ?? null;
  if (sent !== null) {
    const pending = input?.kind === "question" && input.questionId === sent.questionId;
    if (input !== null && !pending) return null;
    const delivered = last !== null && last.questionId === sent.questionId && last.sentAt !== null;
    if (run.state === "ended" && !delivered) return null;
    return { ...sent, delivered };
  }
  if (input?.kind !== "question" || !input.answered) return null;
  if (last === null || last.questionId !== input.questionId) return null;
  return {
    questionId: input.questionId,
    answer: last.text,
    body: input.body,
    options: input.choices,
    delivered: last.sentAt !== null,
  };
}

type SendState = "idle" | "sending" | "failed";

export interface SheetTarget {
  run: HomeRun;
  tagged: boolean;
  mode: SheetMode;
}

export type SheetSent = "answered" | "confirmed" | "changes-requested" | "denied" | "cleared";

export type ClearTodoHandler = (runId: HomeRun["id"]) => Promise<void>;

export type SheetSentHandler = (run: HomeRun, sent: SheetSent) => void;

export function RunSheet({
  target,
  open,
  onOpenChange,
  finalFocus,
  all,
  tab,
  onTabChange,
  onAnswer,
  onHumanCheck,
  onDeny,
  onSent,
  onControl,
  onMerge,
  onLoadCommits,
  onLoadInputHistory,
  onClearTodo,
}: {
  target: SheetTarget | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  finalFocus: () => HTMLElement | null;
  all: boolean;
  tab: SheetTab;
  onTabChange: (tab: SheetTab) => void;
  onAnswer: (input: AnswerInput) => Promise<void>;
  onHumanCheck: (input: HumanCheckInput) => Promise<void>;
  onDeny: (input: DenyInput) => Promise<void>;
  onSent: SheetSentHandler;
  onControl: SheetControl;
  onMerge: MergeHandler;
  onLoadCommits: CommitsLoader;
  onLoadInputHistory: InputHistoryLoader;
  onClearTodo: ClearTodoHandler;
}) {
  const t = useTranslations("home.sheet");
  const loadInputHistory = useSharedInputHistoryLoader(onLoadInputHistory);
  if (target === null) return null;
  const { run, tagged } = target;
  const tag = tagged ? todoTagOf(run) : null;
  const status = cardStatus(run, tag);
  const inputKind = run.state === "waiting-for-input" ? run.input?.kind : undefined;
  const tabs = sheetTabs(run);
  const showsMore = tabs.length > 1;
  const shownTab = tabs.includes(tab) ? tab : "run";
  const initialFocus =
    target.mode !== "answer"
      ? undefined
      : inputKind === "question"
        ? '[data-question] input[type="radio"], [data-question] textarea'
        : inputKind === "human-check"
          ? "[data-human-check] textarea"
          : undefined;
  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      status={<SheetStatus run={run} status={status} />}
      title={<RunKey run={run} size="panel" />}
      closeLabel={t("close")}
      {...(initialFocus === undefined ? {} : { initialFocus })}
      finalFocus={finalFocus}
    >
      <div key={run.id} {...stylex.props(styles.body)}>
        <Tabs<SheetTab>
          value={shownTab}
          onValueChange={onTabChange}
          label={t("tabs.label")}
          variant="icons"
          panels={
            <>
              <TabPanel value="run" keepMounted>
                <RunTabContent
                  run={run}
                  tagged={tag !== null}
                  all={all}
                  onSent={onSent}
                  onControl={onControl}
                  onClearTodo={onClearTodo}
                />
              </TabPanel>
              {showsMore ? (
                <TabPanel value="question" keepMounted>
                  <QuestionTabContent
                    run={run}
                    active={open && shownTab === "question"}
                    onLoadInputHistory={loadInputHistory}
                    onAnswer={onAnswer}
                    onHumanCheck={onHumanCheck}
                    onDeny={onDeny}
                    onSent={onSent}
                  />
                </TabPanel>
              ) : null}
              {showsMore ? (
                <TabPanel value="pr">
                  <PrTabContent run={run} onMerge={onMerge} onLoadCommits={onLoadCommits} />
                </TabPanel>
              ) : null}
            </>
          }
        >
          <Tab value="run" icon={{ glyph: <RunIcon />, label: t("tabs.run") }} />
          {showsMore ? <QuestionTab run={run} /> : null}
          {showsMore ? <PrTab run={run} /> : null}
        </Tabs>
      </div>
    </Sheet>
  );
}

function QuestionTab({ run }: { run: HomeRun }) {
  const t = useTranslations("home.sheet");
  const asked = hadInput(run);
  const dot = questionTabDot(run);
  return (
    <Tab
      value="question"
      icon={{
        glyph: <QuestionIcon />,
        label: asked ? t("tabs.question") : t("tabs.questionNone"),
        dim: !asked,
      }}
      {...(dot === null ? {} : { dot: { state: dot, label: t(`questionDot.${dot}`) } })}
    />
  );
}

function PrTab({ run }: { run: HomeRun }) {
  const t = useTranslations("home.sheet");
  const pr = run.pullRequest;
  if (pr === null)
    return (
      <Tab value="pr" icon={{ glyph: <PullRequestIcon />, label: t("tabs.prNone"), dim: true }} />
    );
  const dot = prTabDot(pr);
  return (
    <Tab
      value="pr"
      icon={{ glyph: <PullRequestIcon />, label: t("tabs.prWithId", { pr: pr.displayId }) }}
      {...(dot === null ? {} : { dot: { state: dot.state, label: t(`prDot.${dot.reason}`) } })}
    />
  );
}

export function SheetStatus({ run, status }: { run: HomeRun; status: PillStatus }) {
  const t = useTranslations("home.sheet");
  const { statusName } = useRunText();
  const { ago, elapsed } = useTime();
  const since = ((): ReactNode => {
    switch (run.state) {
      case "queued":
        return t("since.waiting", { elapsed: elapsed(run.waitMs) });
      case "running":
        return run.executionMs === null
          ? null
          : t("since.running", { elapsed: elapsed(run.executionMs) });
      case "paused":
        return run.pausedMs === null ? null : t("since.paused", { elapsed: elapsed(run.pausedMs) });
      case "waiting-for-input":
        return run.waitingMs === null
          ? null
          : t("since.waiting", { elapsed: elapsed(run.waitingMs) });
      case "disconnected":
        return null;
      case "ended":
        return (
          <LabeledTime dateTime={run.endedAt} label={t("since.endedLabel")}>
            {ago(run.endedAt, run.endedAgoMs)}
          </LabeledTime>
        );
    }
  })();
  return (
    <>
      <StatusPill status={status}>{statusName(status)}</StatusPill>
      {since === null ? null : <span>{since}</span>}
    </>
  );
}

function RunTabContent({
  run,
  tagged,
  all,
  onSent,
  onControl,
  onClearTodo,
}: {
  run: HomeRun;
  tagged: boolean;
  all: boolean;
  onSent: SheetSentHandler;
  onControl: SheetControl;
  onClearTodo: ClearTodoHandler;
}) {
  return (
    <div {...stylex.props(styles.tab)}>
      <RunSummary run={run} />
      <RunRows run={run} tagged={tagged} all={all} />
      <RunAction
        run={run}
        tagged={tagged}
        onControl={onControl}
        onClearTodo={onClearTodo}
        onSent={onSent}
      />
    </div>
  );
}

function QuestionTabContent({
  run,
  active,
  onLoadInputHistory,
  onAnswer,
  onHumanCheck,
  onDeny,
  onSent,
}: {
  run: HomeRun;
  active: boolean;
  onLoadInputHistory: SharedInputHistoryLoader;
  onAnswer: (input: AnswerInput) => Promise<void>;
  onHumanCheck: (input: HumanCheckInput) => Promise<void>;
  onDeny: (input: DenyInput) => Promise<void>;
  onSent: SheetSentHandler;
}) {
  const [sent, setSent] = useState<SentQuestion | null>(null);
  const sentView = sentViewOf(run, sent);
  const input = run.state === "waiting-for-input" ? run.input : null;
  const asked = hadInput(run);
  const history = useInputHistory(run, active && asked, onLoadInputHistory);
  const current: CurrentInput | null =
    sentView !== null
      ? { permission: false, id: sentView.questionId }
      : input === null
        ? null
        : currentInputOf(input);
  const past = (history.items ?? []).filter((item) => !isCurrentInput(item, current));
  const hasCurrent = sentView !== null || input !== null;
  const pastBlock =
    past.length > 0 ? (
      <InputHistoryBlock items={past} divided={hasCurrent} />
    ) : history.failed ? (
      <InputHistoryFailed onRetry={history.retry} />
    ) : null;
  return (
    <div {...stylex.props(styles.tab)}>
      {sentView !== null ? (
        <SentBlock view={sentView} justSent={sent !== null} />
      ) : input !== null ? (
        <InputForm
          run={run}
          input={input}
          onAnswer={onAnswer}
          onAnswered={setSent}
          onHumanCheck={onHumanCheck}
          onDeny={onDeny}
          onSent={onSent}
        />
      ) : pastBlock !== null || (asked && history.items === null) ? null : (
        <NoQuestion run={run} />
      )}
      {pastBlock}
    </div>
  );
}

interface CurrentInput {
  permission: boolean;
  id: string;
}

function currentInputOf(input: InputWait): CurrentInput {
  return input.kind === "permission"
    ? { permission: true, id: input.promptId }
    : { permission: false, id: input.questionId };
}

function isCurrentInput(item: InputHistoryItem, current: CurrentInput | null): boolean {
  if (current === null) return false;
  return (item.kind === "permission") === current.permission && item.id === current.id;
}

function NoQuestion({ run }: { run: HomeRun }) {
  const t = useTranslations("home.sheet.question");
  if (hadInput(run))
    return (
      <Text variant="body" tone="muted">
        {t("noneWaiting")}
      </Text>
    );
  if (run.state === "ended") return <Text variant="body">{t("noneEnded")}</Text>;
  return (
    <div {...stylex.props(styles.empty)}>
      <Text variant="body">{t("none")}</Text>
      <Text variant="ui" tone="muted" as="p">
        {t("noneYet")}
      </Text>
    </div>
  );
}

function InputForm({
  run,
  input,
  onAnswer,
  onAnswered,
  onHumanCheck,
  onDeny,
  onSent,
}: {
  run: HomeRun;
  input: InputWait;
  onAnswer: (input: AnswerInput) => Promise<void>;
  onAnswered: AnsweredHandler;
  onHumanCheck: (input: HumanCheckInput) => Promise<void>;
  onDeny: (input: DenyInput) => Promise<void>;
  onSent: SheetSentHandler;
}) {
  switch (input.kind) {
    case "permission":
      return <DenyBlock run={run} permission={input} onDeny={onDeny} onSent={onSent} />;
    case "question":
      return (
        <AnswerBlock
          key={input.questionId}
          run={run}
          question={input}
          onAnswer={onAnswer}
          onAnswered={onAnswered}
          onSent={onSent}
        />
      );
    case "human-check":
      return (
        <HumanCheckBlock
          key={input.questionId}
          run={run}
          check={input}
          onHumanCheck={onHumanCheck}
          onSent={onSent}
        />
      );
  }
}

function RunSummary({ run }: { run: HomeRun }) {
  const t = useTranslations("home.sheet");
  const text = useRunText();
  const { elapsed } = useTime();
  return (
    <FactCells>
      <FactCell label={t("runner")} empty={run.runner === null}>
        {run.runner?.name ?? t("noRunner")}
      </FactCell>
      <FactCell label={t("agent")}>{text.agentName(run.agent)}</FactCell>
      <FactCell label={t("worked")} empty={run.executionMs === null}>
        {run.executionMs === null ? t("notStarted") : elapsed(run.executionMs)}
      </FactCell>
    </FactCells>
  );
}

function useNowText(run: HomeRun, tagged: boolean): ReactNode {
  const t = useTranslations("home.sheet");
  const text = useRunText();
  switch (run.state) {
    case "queued":
      return text.queued(run);
    case "running":
      return t("running");
    case "paused":
      return t(`paused.${run.pauseSource}`);
    case "disconnected":
      return (
        <span {...stylex.props(styles.lines)}>
          <span>{text.unreachable(run)}</span>
          <Text variant="ui" tone="muted">
            {t("disconnected")}
          </Text>
        </span>
      );
    case "waiting-for-input": {
      const input = run.input;
      if (input === null) return t("inputUnknown");
      if (input.kind === "permission")
        return t(input.denied ? "waitingFor.permissionDenied" : "waitingFor.permission");
      if (input.kind === "question")
        return t(input.answered ? "waitingFor.questionAnswered" : "waitingFor.question");
      return t(input.answered ? "waitingFor.humanCheckAnswered" : "waitingFor.humanCheck");
    }
    case "ended":
      return tagged && run.summary === "failed" ? t("failed") : null;
  }
}

function RunRows({ run, tagged, all }: { run: HomeRun; tagged: boolean; all: boolean }) {
  const t = useTranslations("home.sheet");
  const text = useRunText();
  const now = useNowText(run, tagged);
  return (
    <DefinitionList>
      {now === null ? null : <DefinitionItem label={t("now")}>{now}</DefinitionItem>}
      {run.state === "ended" ? (
        <DefinitionItem label={t("agentResult")}>{text.agentResult(run)}</DefinitionItem>
      ) : null}
      <DefinitionItem label={t("ticket")}>
        <span {...stylex.props(styles.ticketLine)}>
          <span {...stylex.props(styles.ticketText)}>
            {t("ticketValue", { key: run.ticketKey, project: run.trackerProject })}
          </span>
          <span {...stylex.props(styles.ticketLinkSlot)}>
            <ExternalIconLink
              href={runTicketHref(run.id)}
              label={`${t("openInTracker")} (${t("newTab")})`}
            />
          </span>
        </span>
      </DefinitionItem>
      {all ? <DefinitionItem label={t("workspace")}>{run.workspace.name}</DefinitionItem> : null}
      <DefinitionItem label={t("record")}>
        <TextLink href={runHref(run)}>{t("runDetail")}</TextLink>
      </DefinitionItem>
    </DefinitionList>
  );
}

function RunAction({
  run,
  tagged,
  onControl,
  onClearTodo,
  onSent,
}: {
  run: HomeRun;
  tagged: boolean;
  onControl: SheetControl;
  onClearTodo: ClearTodoHandler;
  onSent: SheetSentHandler;
}) {
  if (run.state === "running" || run.state === "paused")
    return <ControlBlock run={run} onControl={onControl} />;
  if (run.state === "ended" && tagged && run.summary === "failed")
    return <FailedActions key={run.id} run={run} onClearTodo={onClearTodo} onSent={onSent} />;
  return null;
}

function FailedActions({
  run,
  onClearTodo,
  onSent,
}: {
  run: HomeRun;
  onClearTodo: ClearTodoHandler;
  onSent: SheetSentHandler;
}) {
  const t = useTranslations("home.sheet");
  const statusRef = useRef<HTMLParagraphElement>(null);
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState(false);
  const clear = (): void => {
    if (sending) return;
    setSending(true);
    setFailed(false);
    onClearTodo(run.id).then(
      () => {
        setSending(false);
        onSent(run, "cleared");
      },
      () => {
        setSending(false);
        setFailed(true);
        statusRef.current?.focus();
      },
    );
  };
  return (
    <div {...stylex.props(styles.controlGroup)}>
      <Text variant="ui" as="p" ref={statusRef} role="status" tabIndex={-1} tone="problem">
        {failed ? t("clearTodoFailed") : null}
      </Text>
      <div {...stylex.props(styles.actionRow, failed && styles.controlBelowStatus)}>
        <a
          href={ticketHref(run)}
          data-variant="secondary"
          {...stylex.props(...buttonStyles("secondary"))}
        >
          {t("retry")}
        </a>
        <Button
          variant="secondary"
          busy={{ active: sending, label: t("clearingTodo") }}
          onClick={clear}
        >
          {t("clearTodo")}
        </Button>
      </div>
    </div>
  );
}

type SheetControl = (
  run: HomeRun,
  control: RunControl,
  focusAfter?: () => void,
) => Promise<boolean>;

function ControlBlock({ run, onControl }: { run: HomeRun; onControl: SheetControl }) {
  const t = useTranslations("home");
  const domain = useTranslations("domain");
  const statusRef = useRef<HTMLParagraphElement>(null);
  const [sending, setSending] = useState(false);
  const [rejected, setRejected] = useState(false);
  const control = run.control;
  const available = availableRunControl(run.state, run.cancelling, control);
  const pending =
    control?.status === "pending"
      ? t(control.control === "pause" ? "card.pausing" : "card.resuming")
      : null;
  const failure = rejected
    ? t("card.requestFailed")
    : control?.status === "failed"
      ? t(control.control === "pause" ? "card.pauseFailed" : "card.resumeFailed", {
          reason: domain(`runControlFailure.${control.reason}`),
        })
      : null;
  return (
    <div {...stylex.props(styles.controlGroup)}>
      <Text
        variant="ui"
        as="p"
        ref={statusRef}
        role="status"
        tabIndex={-1}
        {...(failure === null ? { tone: "muted" as const } : { tone: "problem" as const })}
      >
        {failure ?? pending}
      </Text>
      {available === null ? null : (
        <div {...stylex.props((failure ?? pending) !== null && styles.controlBelowStatus)}>
          <Button
            variant={available === "resume" ? "primary" : "secondary"}
            aria-disabled={sending}
            aria-busy={sending}
            onClick={() => {
              if (sending) return;
              setSending(true);
              setRejected(false);
              void onControl(run, available, () => statusRef.current?.focus())
                .then((reached) => setRejected(!reached))
                .finally(() => setSending(false));
            }}
          >
            {t(available === "resume" ? "card.resume" : "card.pause")}
          </Button>
        </div>
      )}
    </div>
  );
}

function useRejectionFocus(rejected: boolean) {
  const resultRef = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (rejected) resultRef.current?.focus();
  }, [rejected]);
  return resultRef;
}

function ResultText({
  resultRef,
  children,
}: {
  resultRef: RefObject<HTMLSpanElement | null>;
  children: string;
}) {
  return (
    <span
      ref={resultRef}
      role="status"
      tabIndex={-1}
      {...stylex.props(textStyles("body"), styles.result)}
    >
      {children}
    </span>
  );
}

function SentBlock({ view, justSent }: { view: SentView; justSent: boolean }) {
  const t = useTranslations("home.question");
  const q = useTranslations("question");
  const { choices } = readQuestion(view.body, view.options);
  const { answer, note } = sentAnswerOf(view.answer, choices);
  const detail =
    note === null ? q("sent.detail", { answer }) : q("sent.detailWithNote", { answer, note });
  return (
    <PanelSection title={t("title")}>
      <QuestionSent
        delivered={view.delivered}
        detail={detail}
        focusOnMount={justSent}
        labels={{ sending: q("sent.sending"), delivered: q("sent.delivered") }}
      />
    </PanelSection>
  );
}

function AnswerBlock({
  run,
  question,
  onAnswer,
  onAnswered,
  onSent,
}: {
  run: HomeRun;
  question: Question;
  onAnswer: (input: AnswerInput) => Promise<void>;
  onAnswered: AnsweredHandler;
  onSent: SheetSentHandler;
}) {
  const t = useTranslations("home.question");
  const [rejected, setRejected] = useState<AnswerRejectReason | null>(null);
  const resultRef = useRejectionFocus(rejected !== null);
  return (
    <PanelSection title={t("title")}>
      {rejected !== null ? (
        <ResultText resultRef={resultRef}>{t(`rejected.${rejected}`)}</ResultText>
      ) : question.answered ? (
        <ResultText resultRef={resultRef}>{t("answered")}</ResultText>
      ) : (
        <QuestionAnswer
          body={question.body}
          options={question.choices}
          onSend={async (answer) => {
            try {
              await onAnswer({ runId: run.id, questionId: question.questionId, answer });
            } catch (error) {
              const reason = answerRejection(error);
              if (reason === null) throw error;
              setRejected(reason);
              return;
            }
            onAnswered({
              questionId: question.questionId,
              answer,
              body: question.body,
              options: question.choices,
            });
            onSent(run, "answered");
          }}
        />
      )}
    </PanelSection>
  );
}

function HumanCheckBlock({
  run,
  check,
  onHumanCheck,
  onSent,
}: {
  run: HomeRun;
  check: Extract<InputWait, { kind: "human-check" }>;
  onHumanCheck: (input: HumanCheckInput) => Promise<void>;
  onSent: SheetSentHandler;
}) {
  const t = useTranslations("home.humanCheck");
  const [rejected, setRejected] = useState<AnswerRejectReason | null>(null);
  const resultRef = useRejectionFocus(rejected !== null);
  return (
    <PanelSection title={t("title")}>
      {rejected !== null ? (
        <ResultText resultRef={resultRef}>{t(`rejected.${rejected}`)}</ResultText>
      ) : check.answered ? (
        <ResultText resultRef={resultRef}>{t("answered")}</ResultText>
      ) : (
        <HumanCheckAnswer
          body={check.body}
          onSend={async (decision, note) => {
            try {
              await onHumanCheck({ runId: run.id, questionId: check.questionId, decision, note });
            } catch (error) {
              const reason = answerRejection(error);
              if (reason === null) throw error;
              setRejected(reason);
              return;
            }
            onSent(run, decision);
          }}
        />
      )}
    </PanelSection>
  );
}

function DenyBlock({
  run,
  permission,
  onDeny,
  onSent,
}: {
  run: HomeRun;
  permission: Permission;
  onDeny: (input: DenyInput) => Promise<void>;
  onSent: SheetSentHandler;
}) {
  const t = useTranslations("home.permission");
  const [reason, setReason] = useState("");
  const [state, setState] = useState<SendState>("idle");
  const [rejected, setRejected] = useState<DenyRejectReason | null>(null);
  const resultRef = useRejectionFocus(rejected !== null);
  if (rejected !== null)
    return <ResultText resultRef={resultRef}>{t(`rejected.${rejected}`)}</ResultText>;
  if (permission.denied) return <ResultText resultRef={resultRef}>{t("denied")}</ResultText>;
  const sending = state === "sending";
  return (
    <form
      {...stylex.props(styles.block)}
      onSubmit={(event) => {
        event.preventDefault();
        if (sending) return;
        setState("sending");
        onDeny({ runId: run.id, promptId: permission.promptId, reason: reason.trim() }).then(
          () => {
            setState("idle");
            onSent(run, "denied");
          },
          (error: unknown) => {
            const reason = denyRejection(error);
            if (reason === null) {
              setState("failed");
              return;
            }
            setState("idle");
            setRejected(reason);
          },
        );
      }}
    >
      <CodeBlock>{permission.detail}</CodeBlock>
      <Text variant="body">{t("allowOnRunner")}</Text>
      <Field
        label={t("reasonLabel")}
        description={t("reasonDescription")}
        error={state === "failed" ? t("failed") : undefined}
      >
        <Input name="reason" value={reason} onValueChange={setReason} autoComplete="off" />
      </Field>
      <div {...stylex.props(styles.foot)}>
        <Button variant="danger" type="submit" disabled={sending}>
          {sending ? t("denying") : t("send")}
        </Button>
      </div>
    </form>
  );
}

const styles = stylex.create({
  body: { display: "flex", flexDirection: "column", minWidth: 0 },
  tab: {
    display: "flex",
    flexDirection: "column",
    gap: space.s5,
    minWidth: 0,
    paddingTop: space.s3,
  },
  lines: { display: "flex", flexDirection: "column", gap: space.s1 },
  empty: { display: "flex", flexDirection: "column", gap: space.s1 },
  block: { display: "flex", flexDirection: "column", gap: space.s3, minWidth: 0 },
  controlGroup: { display: "flex", flexDirection: "column", alignItems: "flex-start", minWidth: 0 },
  controlBelowStatus: { paddingTop: space.s2 },
  actionRow: { display: "flex", flexWrap: "wrap", gap: space.s2 },
  foot: { display: "flex", justifyContent: "flex-end", gap: space.s3 },
  result: { outline: "none" },
  ticketLine: { display: "flex", alignItems: "flex-start", gap: space.s2, minWidth: 0 },
  ticketText: { minWidth: 0 },
  ticketLinkSlot: { display: "flex", alignItems: "center", flexShrink: 0, height: "1lh" },
});
