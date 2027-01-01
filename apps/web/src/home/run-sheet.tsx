import * as stylex from "@stylexjs/stylex";
import {
  Actions,
  ArrowUpRightIcon,
  Button,
  ChevronRightIcon,
  CodeBlock,
  FactCell,
  FactCells,
  Field,
  Input,
  LinearMark,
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
  buttonStyles,
  showToast,
  textStyles,
} from "@ganger/ui";
import type { PillStatus } from "@ganger/ui";
import { space } from "@ganger/ui/tokens.stylex";
import { useContext, useEffect, useRef, useState } from "react";
import type { MouseEvent, ReactNode, RefObject } from "react";
import { useTranslations } from "use-intl";
import { LabeledTime } from "../format/labeled-time";
import { useTime } from "../format/time";
import type { InputHistoryItem } from "@ganger/app/home/input-history";
import type { HomeRun, InputWait } from "@ganger/app/home/model";
import { todoTagOf } from "@ganger/app/home/model";
import { readQuestion, sentAnswerOf } from "@ganger/app/question";
import { availableRunControl } from "@ganger/app/run-control-view";
import type { RunControlOutcome } from "@ganger/app/run-control-view";
import { outcomeNeedsOperator } from "@ganger/core";
import type { RunControl } from "@ganger/core";
import { HumanCheckAnswer } from "../question/human-check-answer";
import { QuestionAnswer } from "../question/question-answer";
import { isWebUrl } from "@ganger/app/format/url";
import { isPlainLinkClick } from "../navigation/in-app-links";
import { runTicketHref } from "../run-ticket-href";
import type { SheetMode } from "./run-card";
import { RunKey, cardStatus, href, runHref, useRunText } from "./run-text";
import { PanelFailedRunContext } from "../failed-run/panel-failed-run-context";
import { ConfirmDanger, stopsTeam } from "../run-detail/confirm-danger";
import type { AnswerInput, ControlInput, DenyInput, HumanCheckInput } from "./home-screen";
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
import { PrLink } from "../team/pr-link";
import { RunTimeline } from "./sheet-timeline";
import { TeamSheetStatus, TeamSheetTabs } from "./team-sheet";
import type { TeamLoaders } from "../team/queries";
import { RUN_LOG_HASH } from "../navigation/back-target";
import type { PanelTimelineLoader } from "./sheet-timeline";
import {
  hadInput,
  prHasProblem,
  prTabDot,
  questionTabDot,
  sheetTabs,
  showsTeam,
} from "./sheet-tabs";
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

export type CancelRunHandler = (runId: HomeRun["id"]) => Promise<void>;

export type SheetSentHandler = (run: HomeRun, sent: SheetSent) => void;

export interface DetailLink {
  href: (run: HomeRun) => string;
  onOpen: (run: HomeRun) => void;
}

export function RunSheet({
  target,
  open,
  onOpenChange,
  finalFocus,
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
  onLoadTimeline,
  onClearTodo,
  onCancel,
  detailLink,
  teamLoaders,
}: {
  target: SheetTarget | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  finalFocus: () => HTMLElement | null;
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
  onLoadTimeline: PanelTimelineLoader;
  onClearTodo: ClearTodoHandler;
  onCancel: CancelRunHandler;
  detailLink?: DetailLink | undefined;
  teamLoaders?: TeamLoaders | undefined;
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
  const team = teamLoaders !== undefined && showsTeam(run) ? teamLoaders : null;
  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      status={
        team === null ? (
          <SheetStatus run={run} status={status} />
        ) : (
          <TeamSheetStatus
            run={run}
            open={open}
            loaders={team}
            fallback={<SheetStatus run={run} status={status} />}
          />
        )
      }
      title={<RunKey run={run} size="panel" />}
      closeLabel={t("close")}
      {...(initialFocus === undefined ? {} : { initialFocus })}
      finalFocus={finalFocus}
      {...(team !== null && hasRunAction(run)
        ? {
            footer:
              run.state === "ended" ? (
                <RunAction
                  run={run}
                  tagged={tag !== null}
                  onControl={onControl}
                  onClearTodo={onClearTodo}
                  onCancel={onCancel}
                  onSent={onSent}
                />
              ) : (
                <TeamStop run={run} onCancel={onCancel} />
              ),
          }
        : {})}
    >
      <div key={run.id} {...stylex.props(styles.body)}>
        {team !== null ? (
          <TeamSheetTabs
            run={run}
            open={open}
            tab={tab}
            onTabChange={onTabChange}
            loaders={team}
            links={<RunLinks run={run} detailLink={detailLink} />}
            detailHref={detailLink?.href(run) ?? runHref(run)}
            prTab={<PrTab run={run} text={t("tabs.pr")} />}
            pullRequests={
              <PrTabContent run={run} onMerge={onMerge} onLoadCommits={onLoadCommits} />
            }
          />
        ) : (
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
                    active={open && shownTab === "run"}
                    onLoadTimeline={onLoadTimeline}
                    onSent={onSent}
                    onControl={onControl}
                    onClearTodo={onClearTodo}
                    onCancel={onCancel}
                    detailLink={detailLink}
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
        )}
      </div>
    </Sheet>
  );
}

function QuestionTab({ run }: { run: HomeRun }) {
  const t = useTranslations("home.sheet");
  const asked = hadInput(run);
  const dot = questionTabDot(run);
  const permission = run.state === "waiting-for-input" && run.input?.kind === "permission";
  const dotLabel = dot === "answer" && permission ? "permission" : dot;
  return (
    <Tab
      value="question"
      icon={{
        glyph: <QuestionIcon />,
        label: asked ? t("tabs.question") : t("tabs.questionNone"),
        dim: !asked,
      }}
      {...(dot === null || dotLabel === null
        ? {}
        : { dot: { state: dot, label: t(`questionDot.${dotLabel}`) } })}
    />
  );
}

function PrTab({ run, text }: { run: HomeRun; text?: string }) {
  const t = useTranslations("home.sheet");
  const pr = run.pullRequest;
  const count = (run.teamPullRequests ?? []).length;
  const shown = text === undefined ? {} : { text };
  if (pr === null && count > 0)
    return (
      <Tab
        value="pr"
        icon={{ glyph: <PullRequestIcon />, label: t("tabs.prCount", { count }), ...shown }}
      />
    );
  if (pr === null)
    return (
      <Tab
        value="pr"
        icon={{ glyph: <PullRequestIcon />, label: t("tabs.prNone"), dim: true, ...shown }}
      />
    );
  const all = (run.teamPullRequests ?? []).flatMap(({ pullRequest }) =>
    pullRequest === null ? [] : [pullRequest],
  );
  const dot = prTabDot(all.find(prHasProblem) ?? pr);
  const label = count > 1 ? t("tabs.prCount", { count }) : t("tabs.prWithId", { pr: pr.displayId });
  return (
    <Tab
      value="pr"
      icon={{ glyph: <PullRequestIcon />, label, ...shown }}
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
        return run.unreachableMs === null
          ? null
          : t("since.unreachable", { elapsed: elapsed(run.unreachableMs) });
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
  active,
  onLoadTimeline,
  onSent,
  onControl,
  onClearTodo,
  onCancel,
  detailLink,
}: {
  run: HomeRun;
  tagged: boolean;
  active: boolean;
  onLoadTimeline: PanelTimelineLoader;
  onSent: SheetSentHandler;
  onControl: SheetControl;
  onClearTodo: ClearTodoHandler;
  onCancel: CancelRunHandler;
  detailLink: DetailLink | undefined;
}) {
  return (
    <div {...stylex.props(styles.tab)}>
      <div {...stylex.props(styles.top)}>
        <RunLinks run={run} detailLink={detailLink} />
        <RunSummary run={run} />
      </div>
      <RunTimeline
        run={run}
        active={active}
        onLoad={onLoadTimeline}
        logHref={`${detailLink?.href(run) ?? runHref(run)}#${RUN_LOG_HASH}`}
      />
      <RunAction
        run={run}
        tagged={tagged}
        onControl={onControl}
        onClearTodo={onClearTodo}
        onCancel={onCancel}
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

const ONE_LINE_PULL_REQUESTS = 2;

function RunLinks({ run, detailLink }: { run: HomeRun; detailLink: DetailLink | undefined }) {
  const t = useTranslations("home.sheet");
  const link = stylex.props(...buttonStyles("secondary"), styles.link);
  const pullRequests = run.teamPullRequests ?? [];
  const oneLine = pullRequests.length > 0 && pullRequests.length <= ONE_LINE_PULL_REQUESTS;
  return (
    <div data-run-links="" {...stylex.props(styles.links, oneLine && styles.linksOneLine)}>
      <a
        href={runTicketHref(run.id)}
        target="_blank"
        rel="noreferrer"
        aria-label={`${t("openTicket", { key: run.ticketKey })} (${t("newTab")})`}
        data-variant="secondary"
        {...link}
      >
        <LinearMark />
        <span>{run.ticketKey}</span>
        {oneLine ? null : <ArrowUpRightIcon />}
      </a>
      {pullRequests.map(({ url, displayId }) =>
        isWebUrl(url) ? (
          <PrLink key={url} url={url} displayId={displayId} compact={oneLine} />
        ) : null,
      )}
      <a
        href={detailLink?.href(run) ?? runHref(run)}
        {...(detailLink === undefined
          ? {}
          : {
              onClick: (event: MouseEvent<HTMLAnchorElement>) => {
                if (!isPlainLinkClick(event)) return;
                event.preventDefault();
                detailLink.onOpen(run);
              },
            })}
        data-variant="secondary"
        {...stylex.props(...buttonStyles("secondary"), styles.link, oneLine && styles.linkAtEnd)}
      >
        <span>{t("runDetail")}</span>
        <ChevronRightIcon />
      </a>
    </div>
  );
}

function RunSummary({ run }: { run: HomeRun }) {
  const t = useTranslations("home.sheet");
  const { elapsed } = useTime();
  return (
    <FactCells>
      <FactCell label={t("runner")} empty={run.runner === null}>
        {run.runner?.name ?? t("noRunner")}
      </FactCell>
      <FactCell label={t("worked")} empty={run.executionMs === null}>
        {run.executionMs === null ? t("notStarted") : elapsed(run.executionMs)}
      </FactCell>
    </FactCells>
  );
}

function hasRunAction(run: HomeRun): boolean {
  return run.state === "ended"
    ? outcomeNeedsOperator(run.summary)
    : run.state === "running" || run.state === "paused" || run.state === "disconnected";
}

function RunAction({
  run,
  tagged,
  onControl,
  onClearTodo,
  onCancel,
  onSent,
}: {
  run: HomeRun;
  tagged: boolean;
  onControl: SheetControl;
  onClearTodo: ClearTodoHandler;
  onCancel: CancelRunHandler;
  onSent: SheetSentHandler;
}) {
  if (run.state === "running" || run.state === "paused")
    return <ControlBlock key={run.id} run={run} onControl={onControl} onCancel={onCancel} />;
  if (run.state === "disconnected")
    return <DisconnectedActions key={run.id} run={run} onCancel={onCancel} />;
  if (run.state === "ended" && outcomeNeedsOperator(run.summary))
    return (
      <FailedActions
        key={run.id}
        run={run}
        tagged={tagged}
        onClearTodo={onClearTodo}
        onSent={onSent}
      />
    );
  return null;
}

function CancelRun({
  run,
  onCancel,
  focusAfter,
  placement = "first",
}: {
  run: HomeRun;
  onCancel: CancelRunHandler;
  focusAfter: () => void;
  placement?: "first" | "last";
}) {
  const messages = stopsTeam(run.kind, run.state) ? "run.stop" : "run.cancel";
  const t = useTranslations(messages);
  return (
    <div
      data-cancel-run=""
      {...stylex.props(styles.cancel, placement === "first" && styles.cancelFirst)}
    >
      <ConfirmDanger
        messages={messages}
        {...(run.state === "disconnected" ? { body: t("bodyDisconnected") } : {})}
        pending={run.cancelling}
        onConfirm={() => onCancel(run.id)}
        focusAfter={focusAfter}
      />
    </div>
  );
}

function useCancellingText(): (run: HomeRun) => string | null {
  const t = useTranslations("home.sheet");
  return (run) => {
    if (!run.cancelling) return null;
    return t(run.state === "disconnected" ? "cancellingDisconnected" : "cancelling");
  };
}

function focusPanelTitle(inside: HTMLElement | null): void {
  inside
    ?.closest('[role="dialog"]')
    ?.querySelector<HTMLElement>("[data-sheet-title]")
    ?.focus({ focusVisible: false });
}

function TeamStop({ run, onCancel }: { run: HomeRun; onCancel: CancelRunHandler }) {
  const t = useTranslations("home.sheet");
  const cancellingText = useCancellingText();
  const statusRef = useRef<HTMLParagraphElement>(null);
  return (
    <div data-run-actions="" {...stylex.props(styles.controlGroup)}>
      <Text variant="ui" as="p" ref={statusRef} role="status" tone="muted">
        {cancellingText(run)}
      </Text>
      <Actions placement="end">
        {run.state === "disconnected" ? (
          <a
            href={href("/runners", { ws: run.workspace.id })}
            data-variant="secondary"
            {...stylex.props(...buttonStyles("secondary"), styles.link)}
          >
            {t("viewRunners")}
          </a>
        ) : null}
        <CancelRun
          run={run}
          onCancel={onCancel}
          placement="last"
          focusAfter={() => focusPanelTitle(statusRef.current)}
        />
      </Actions>
    </div>
  );
}

function DisconnectedActions({ run, onCancel }: { run: HomeRun; onCancel: CancelRunHandler }) {
  const t = useTranslations("home.sheet");
  const cancellingText = useCancellingText();
  const statusRef = useRef<HTMLParagraphElement>(null);
  return (
    <div data-run-actions="" {...stylex.props(styles.controlGroup)}>
      <Text variant="ui" as="p" ref={statusRef} role="status" tone="muted" reserveLine>
        {cancellingText(run)}
      </Text>
      <div {...stylex.props(styles.controlBelowStatus)}>
        <Actions placement="end">
          <CancelRun
            run={run}
            onCancel={onCancel}
            focusAfter={() => focusPanelTitle(statusRef.current)}
          />
          <a
            href={href("/runners", { ws: run.workspace.id })}
            data-variant="secondary"
            {...stylex.props(...buttonStyles("secondary"), styles.link)}
          >
            {t("viewRunners")}
          </a>
        </Actions>
      </div>
    </div>
  );
}

function FailedActions({
  run,
  tagged,
  onClearTodo,
  onSent,
}: {
  run: HomeRun;
  tagged: boolean;
  onClearTodo: ClearTodoHandler;
  onSent: SheetSentHandler;
}) {
  const t = useTranslations("home.sheet");
  const Retry = useContext(PanelFailedRunContext);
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
  const clearButton = (
    <Button
      variant="secondary"
      busy={{ active: sending, label: t("clearingTodo") }}
      onClick={clear}
    >
      {t("clearTodo")}
    </Button>
  );
  return (
    <div data-run-actions="" {...stylex.props(styles.controlGroup)}>
      <Text variant="ui" as="p" ref={statusRef} role="status" tabIndex={-1} tone="problem">
        {failed ? t("clearTodoFailed") : null}
      </Text>
      <div {...stylex.props(failed && styles.controlBelowStatus)}>
        {Retry === null ? (
          tagged ? (
            <Actions placement="end">{clearButton}</Actions>
          ) : null
        ) : (
          <Retry
            run={run}
            leading={tagged ? clearButton : null}
            focusFallback={() =>
              focusPanelTitle(
                statusRef.current ?? document.querySelector<HTMLElement>("[data-sheet-title]"),
              )
            }
          />
        )}
      </div>
    </div>
  );
}

export type SheetControl = (
  run: HomeRun,
  control: RunControl,
  focusAfter?: () => void,
) => Promise<boolean>;

export function useSheetControl(
  onControl: (input: ControlInput) => Promise<RunControlOutcome>,
  focusRun: (run: HomeRun) => void = () => {},
): SheetControl {
  const t = useTranslations("home");
  return (run, control, focusAfter) => {
    const key = run.ticketKey;
    return onControl({ runId: run.id, control }).then(
      (outcome) => {
        if (focusAfter === undefined) focusRun(run);
        else focusAfter();
        showToast(
          outcome === "requested"
            ? t(`control.${control}Requested`, { key })
            : t("control.stateChanged", { key }),
        );
        return true;
      },
      () => {
        showToast(t(`control.${control}Rejected`, { key }));
        return false;
      },
    );
  };
}

function ControlBlock({
  run,
  onControl,
  onCancel,
}: {
  run: HomeRun;
  onControl: SheetControl;
  onCancel: CancelRunHandler;
}) {
  const t = useTranslations("home");
  const domain = useTranslations("domain");
  const cancellingText = useCancellingText();
  const statusRef = useRef<HTMLParagraphElement>(null);
  const controlRef = useRef<HTMLButtonElement>(null);
  const [sending, setSending] = useState(false);
  const [rejected, setRejected] = useState(false);
  const [sent, setSent] = useState<RunControl | null>(null);
  const control = run.control;
  const available = availableRunControl(run.kind, run.state, run.cancelling, control);
  const requested = !run.cancelling && control?.status === "pending" ? control.control : null;
  const shown = available ?? requested;
  useEffect(() => {
    if (sent !== null && control?.status === "failed") setSent(null);
  }, [sent, control?.status]);
  useEffect(() => {
    if (sent === null || available === null || available === sent) return;
    setSent(null);
    const active = document.activeElement;
    if (active === statusRef.current || active === null || active === document.body) {
      controlRef.current?.focus({ focusVisible: false });
    }
  }, [sent, available]);
  const pending =
    cancellingText(run) ??
    (requested === null ? null : t(requested === "pause" ? "card.pausing" : "card.resuming"));
  const failure = rejected
    ? t("card.requestFailed")
    : control?.status === "failed"
      ? t(control.control === "pause" ? "card.pauseFailed" : "card.resumeFailed", {
          reason: domain(`runControlFailure.${control.reason}`),
        })
      : null;
  return (
    <div data-run-actions="" {...stylex.props(styles.controlGroup)}>
      <Text
        variant="ui"
        as="p"
        ref={statusRef}
        role="status"
        reserveLine
        {...(failure === null ? { tone: "muted" as const } : { tone: "problem" as const })}
      >
        {failure ?? pending}
      </Text>
      <div {...stylex.props(styles.controlBelowStatus)}>
        <Actions placement="end">
          <CancelRun
            run={run}
            onCancel={onCancel}
            focusAfter={() => focusPanelTitle(statusRef.current)}
          />
          {shown === null ? null : (
            <Button
              ref={controlRef}
              variant={shown === "resume" ? "primary" : "secondary"}
              busy={{
                active: sending || requested !== null,
                label: t(shown === "resume" ? "card.resuming" : "card.pausing"),
              }}
              onClick={() => {
                if (sending || available === null) return;
                setSending(true);
                setRejected(false);
                void onControl(run, available, () => keepFocusOn(controlRef.current))
                  .then((reached) => {
                    setRejected(!reached);
                    if (reached) setSent(available);
                  })
                  .finally(() => setSending(false));
              }}
            >
              {t(shown === "resume" ? "card.resume" : "card.pause")}
            </Button>
          )}
        </Actions>
      </div>
    </div>
  );
}

function keepFocusOn(button: HTMLButtonElement | null): void {
  const active = document.activeElement;
  if (active !== null && active !== document.body && active.isConnected) return;
  button?.focus({ focusVisible: false });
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
          placement="panel"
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
      <Text variant="body">
        {run.runner === null
          ? t("allowOnAnyRunner")
          : t("allowOnRunner", { runner: run.runner.name })}
      </Text>
      <Field
        label={t("reasonLabel")}
        description={t("reasonDescription")}
        error={state === "failed" ? t("failed") : undefined}
      >
        <Input name="reason" value={reason} onValueChange={setReason} autoComplete="off" />
      </Field>
      <div {...stylex.props(styles.foot)}>
        <Button variant="danger" type="submit" busy={{ active: sending, label: t("denying") }}>
          {reason.trim() === "" ? t("sendWithoutReason") : t("send")}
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
  empty: { display: "flex", flexDirection: "column", gap: space.s1 },
  block: { display: "flex", flexDirection: "column", gap: space.s3, minWidth: 0 },
  controlGroup: { display: "flex", flexDirection: "column", minWidth: 0 },
  controlBelowStatus: { paddingTop: space.s2 },
  cancel: { display: "flex", flexDirection: "column", gap: space.s1 },
  cancelFirst: { marginInlineEnd: "auto" },
  foot: { display: "flex", justifyContent: "flex-end", gap: space.s3 },
  result: { outline: "none" },
  top: { display: "flex", flexDirection: "column", gap: space.s3, minWidth: 0 },
  links: { display: "flex", flexWrap: "wrap", gap: space.s2 },
  linksOneLine: { flexWrap: "nowrap", minWidth: 0 },
  link: { flexShrink: 0, textDecoration: "none" },
  linkAtEnd: { marginInlineStart: "auto" },
});
