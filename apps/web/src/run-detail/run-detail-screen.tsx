import type { PrSignalsView } from "@ganger/app/pr-signals-view";
import * as stylex from "@stylexjs/stylex";
import { isMcpRejectReason, isMcpRunTool } from "@ganger/app/mcp/actions";
import {
  Actions,
  ArrowUpRightIcon,
  BackLink,
  Button,
  Card,
  ClampedText,
  CodeBlock,
  DefinitionItem,
  DefinitionList,
  Dialog,
  DialogClose,
  ExchangeLane,
  Field,
  Input,
  LaneAxisEvent,
  LaneCard,
  LaneChoices,
  LaneDivider,
  LaneGap,
  LaneQuote,
  LaneSlot,
  LinearMark,
  MotionList,
  PageHeader,
  PullRequestIcon,
  Tab,
  TabPanel,
  Tabs,
  ScreenLayout,
  Row,
  StatusPill,
  Text,
  TextLink,
  focusStyles,
  linkStyles,
  NoticeLayout,
  ProblemCallout,
  QuestionSent,
  SignalList,
  SignalRow,
  buttonStyles,
  showToast,
} from "@ganger/ui";
import type { EventTone, PillStatus, SignalTone } from "@ganger/ui";
import { breakpoints, size, space } from "@ganger/ui/tokens.stylex";
import { useEffect, useRef, useState } from "react";
import type { MouseEvent, ReactNode, RefObject } from "react";
import { useTranslations } from "use-intl";
import { LabeledDuration, LabeledTime } from "../format/labeled-time";
import { useTime } from "../format/time";
import { usePrReadDiagnosisText } from "../pr-read-diagnosis";
import { runTicketHref } from "../run-ticket-href";
import { RUN_ANSWER_HASH } from "../navigation/back-target";
import type { BackOrigin } from "../navigation/back-target";
import { isPlainLinkClick } from "../navigation/in-app-links";
import { answerRejection } from "../home/rejection";
import type { TeamLoaders } from "../team/queries";
import { TeamRunBody, useTeamRun } from "./team-run-detail";
import { ActionFailed, ConfirmDanger, stopsTeam } from "./confirm-danger";
import type { AnswerRejectReason } from "../home/rejection";
import { HumanCheckAnswer, HumanCheckRequest } from "../question/human-check-answer";
import { QuestionAnswer } from "../question/question-answer";
import { questionSummary, readHumanCheck, readQuestion, sentAnswerOf } from "@ganger/app/question";
import { AgentMessageForm, useDeliveryText } from "./agent-message-form";
import type { AgentMessageOutcome, AgentMessageRequest } from "./agent-message-form";
import { allBlockersOf, blockerReasonOf } from "@ganger/app/runs/model";
import type { BlockerReason } from "@ganger/app/runs/model";
import { BlockerRows } from "../blockers";
import { useAgentName, useQueuedReasonText } from "../labels";
import { runStatus, useStatusName } from "../status";
import { canCancel } from "@ganger/app/run-detail/model";
import { nextStepInputOfDetail, runNextStep } from "@ganger/app/run-next-step";
import type { RunNextStep } from "@ganger/app/run-next-step";
import { useRunNextStepText } from "../run-next-step";
import { availableRunControl } from "@ganger/app/run-control-view";
import type { RunControlOutcome, RunControlView } from "@ganger/app/run-control-view";
import { toRunId } from "@ganger/core";
import type { RunControl, RunnerId, SummaryOutcome } from "@ganger/core";
import type { HumanCheckDecision } from "@ganger/app/home/actions";
import type { AssignInput, AssignResult } from "@ganger/app/tickets/assign";
import type { RetryOption } from "@ganger/app/tickets/model";
import { ContinueRun, FailedRunActions, failedRunPrimary } from "../failed-run/failed-run-actions";
import type {
  AgentMessageDelivery,
  ChainPullRequest,
  ChainRun,
  CiView,
  LogTailView,
  PendingInput,
  RunDetail,
  RunDetailPage,
  RunDetailTeam,
  TimelineEvent,
} from "@ganger/app/run-detail/model";

export interface RunDetailActions {
  onAnswer: (questionId: string, body: string) => Promise<void>;
  onHumanCheck: (questionId: string, decision: HumanCheckDecision, note: string) => Promise<void>;
  onDeny: (promptId: string, reason: string) => Promise<void>;
  onCancel: () => Promise<void>;
  onRemoveWorktree: () => Promise<void>;
  onContinue: (message: string) => Promise<void>;
  onStopPreviousAgent: () => Promise<void>;
  onControl: (control: RunControl) => Promise<RunControlOutcome>;
  onStartWithoutWaiting: () => Promise<void>;
  onSendAgentMessage: (input: AgentMessageRequest) => Promise<AgentMessageOutcome>;
  onRefreshLog: () => Promise<void>;
}

export interface RunDetailScreenProps extends RunDetailActions {
  page: RunDetailPage;
  runsHref: string;
  runHref: (runId: string) => string;
  runnerHref: (runnerId: RunnerId) => string;
  logStalled?: boolean;
  back?: RunDetailBack;
  openAtAnswer?: boolean;
  openAtLog?: boolean;
  openAgent?: string | null;
  teamLoaders?: TeamLoaders;
  retry?: RetryOption;
  onAssign?: (input: AssignInput) => Promise<AssignResult>;
}

const RETRY_LOADING: RetryOption = { kind: "loading" };

function assignUnavailable(): Promise<AssignResult> {
  return Promise.reject(new Error("assign-unavailable"));
}

export interface RunDetailBack {
  origin: BackOrigin;
  go: () => void;
}

function goBackOnPlainClick(go: () => void) {
  return (event: MouseEvent<HTMLAnchorElement>) => {
    if (!isPlainLinkClick(event)) return;
    event.preventDefault();
    go();
  };
}

export function RunDetailScreen(props: RunDetailScreenProps) {
  const { page } = props;
  if (page.kind === "not-found") return <NotFound runsHref={props.runsHref} />;
  const { run } = page;
  const { teamLoaders } = props;
  const team = run.startedAt === null ? null : (run.team ?? null);
  if (team !== null && teamLoaders !== undefined)
    return <TeamMain {...props} run={run} team={team} teamLoaders={teamLoaders} />;
  return <Main {...props} run={run} />;
}

function NotFound({ runsHref }: { runsHref: string }) {
  const t = useTranslations("run.notFound");
  return (
    <ScreenLayout header={<PageHeader title={t("title")} />}>
      <NoticeLayout>
        <div {...stylex.props(styles.noticeBody)}>
          <Text variant="body">{t("body")}</Text>
          <a href={runsHref} {...stylex.props(linkStyles())}>
            {t("back")}
          </a>
        </div>
      </NoticeLayout>
    </ScreenLayout>
  );
}

function TeamMain(
  props: RunDetailScreenProps & { run: RunDetail; team: RunDetailTeam; teamLoaders: TeamLoaders },
) {
  const { run, team } = props;
  const t = useTranslations("run");
  const statusLine = useStatusLine();
  const statusName = useStatusName();
  const { duration } = useTime();
  const agentName = useAgentName();
  const teamRun = useTeamRun(run, props.teamLoaders);
  const { status } = statusLine(run);
  const disconnected = run.status.state === "disconnected";
  const failed = runNextStep(nextStepInputOfDetail(run)) === "failed";
  const loadedTeam = teamRun.query.team ?? null;
  const loadedBoard = teamRun.board.board ?? null;
  const summary = [
    run.runner?.name ?? t("props.noRunner"),
    agentName(run.agent),
    run.executionMs === null
      ? t("head.notStarted")
      : t("head.worked", { duration: duration(run.executionMs) }),
    ...(loadedTeam === null
      ? []
      : [t("team.agents", { running: loadedTeam.runningAgents, max: loadedTeam.maxAgents })]),
    ...(loadedBoard === null ? [] : [t("team.posts", { count: loadedBoard.posts.length })]),
  ].join(t("metaSeparator"));
  const needsReason =
    disconnected || (run.status.state === "ended" && run.status.summary !== "succeeded");
  return (
    <ScreenLayout
      header={
        <PageHeader
          singleLine
          lead={
            <span {...stylex.props(styles.lead)}>
              <BackToOrigin {...props} />
              <StatusPill status={status}>{statusName(status)}</StatusPill>
            </span>
          }
          title={run.ticketTitle ?? run.ticketKey}
          titleId={RUN_TITLE_ID}
          subtitle={summary}
          actions={<HeadLinks run={run} pullRequests={team.pullRequests} iconsWhenStacked />}
        />
      }
    >
      <TeamRunBody
        key={run.id}
        run={run}
        detail={team}
        teamRun={teamRun}
        openAgent={props.openAgent ?? null}
        state={
          <>
            <Text variant="ui" as="p" role="status" tone="muted">
              {run.cancelPending
                ? t(disconnected ? "cancelPendingDisconnected" : "stop.requested")
                : null}
            </Text>
            {needsReason && !run.cancelPending ? (
              <Text variant="ui" as="p">
                <Reason run={run} />
              </Text>
            ) : null}
            {failed ? (
              <FailedRunActions
                offer={run.continueOffer}
                retry={props.retry ?? RETRY_LOADING}
                onContinue={props.onContinue}
                onAssign={props.onAssign ?? assignUnavailable}
                focusFallback={focusRunTitle}
              />
            ) : null}
          </>
        }
        stop={
          canCancel(run)
            ? (size) => (
                <ConfirmDanger
                  messages="run.stop"
                  size={size}
                  pending={run.cancelPending}
                  {...(disconnected ? { body: t("stop.bodyDisconnected") } : {})}
                  onConfirm={props.onCancel}
                  focusAfter={focusRunTitle}
                />
              )
            : null
        }
      />
    </ScreenLayout>
  );
}

function BackToOrigin({ runsHref, back }: Pick<RunDetailScreenProps, "runsHref" | "back">) {
  const t = useTranslations("run");
  return (
    <BackLink
      label={t(`backTo.${back?.origin ?? "runs"}`)}
      render={(anchor) => (
        <a
          href={runsHref}
          {...(back === undefined ? {} : { onClick: goBackOnPlainClick(back.go) })}
          {...anchor}
        />
      )}
    />
  );
}

function Main(props: RunDetailScreenProps & { run: RunDetail }) {
  const { run } = props;
  const t = useTranslations("run");
  const statusLine = useStatusLine();
  const statusName = useStatusName();
  const { status, when } = statusLine(run);
  const nextStepInput = nextStepInputOfDetail(run);
  const nextStep = runNextStep(nextStepInput);
  const failedRun =
    nextStepInput.state === "ended" &&
    nextStepInput.summary === "failed" &&
    !nextStepInput.superseded;
  const retry = props.retry ?? RETRY_LOADING;
  const cancelable = canCancel(run) && !run.cancelPending;
  const control = availableRunControl(run.kind, run.status.state, run.cancelPending, run.control);
  const resumeInBand = nextStep === "paused" && control === "resume";
  const headControl = resumeInBand ? null : control;
  const inputRef = useRef<HTMLDivElement>(null);
  const keptWorktree = run.status.state === "ended" ? run.status.keptWorktree : null;
  const removable = keptWorktree !== null && !keptWorktree.removing;
  const headRef = useRef<HTMLDivElement>(null);
  const cancelStatusRef = useRef<HTMLSpanElement>(null);
  const continuationRef = useRef<HTMLSpanElement>(null);
  const continuedById = run.continuedBy?.id ?? null;
  const focusContinuation = useRef(false);
  const [tab, setTab] = useState<RunDetailTab>(props.openAtLog === true ? "log" : "exchange");
  useEffect(() => {
    if (props.openAtLog === true) setTab("log");
  }, [props.openAtLog]);
  useEffect(() => {
    if (continuedById === null || !focusContinuation.current) return;
    focusContinuation.current = false;
    if (tab === "exchange") focusFirst(continuationRef, headRef);
    else focusFirst(headRef);
  }, [continuedById, tab]);
  const disconnected = run.status.state === "disconnected";
  const pending = [
    run.cancelPending ? t(disconnected ? "cancelPendingDisconnected" : "cancelPending") : null,
    keptWorktree?.removing === true ? t("removeWorktree.pending") : null,
    run.continueOffer?.agentStopRequested === true ? t("continue.stopPending") : null,
    run.control?.status === "pending"
      ? t(run.control.control === "pause" ? "control.pausePending" : "control.resumePending")
      : null,
  ].filter((part) => part !== null);
  const failure = useControlFailure(run.cancelPending ? null : run.control);
  const blockerWait =
    run.status.state === "queued" ? blockerReasonOf(run.status.queuedReason) : null;
  const waitingInput =
    run.status.state === "waiting-for-input" && run.status.input.kind !== "unknown"
      ? run.status.input
      : null;
  const answerable = waitingInput !== null;
  const todoKind = waitingInput === null || inputHandled(waitingInput) ? null : waitingInput.kind;
  const openedAtAnswer = useRef(false);
  useEffect(() => {
    if (props.openAtAnswer !== true || !answerable || openedAtAnswer.current) return;
    openedAtAnswer.current = true;
    focusInputField(inputRef);
  }, [props.openAtAnswer, answerable]);

  const focusInputAfterTab = useRef(false);
  useEffect(() => {
    if (tab !== "exchange" || !focusInputAfterTab.current) return;
    focusInputAfterTab.current = false;
    focusInputField(inputRef);
  }, [tab]);
  const onContinue = async (message: string): Promise<void> => {
    focusContinuation.current = true;
    try {
      await props.onContinue(message);
    } catch (error) {
      focusContinuation.current = false;
      throw error;
    }
  };
  const failedActions = failedRun ? (
    <FailedRunActions
      secondaryOnly={nextStep !== "failed" && nextStep !== "none"}
      offer={run.continueOffer}
      retry={retry}
      onContinue={onContinue}
      onAssign={props.onAssign ?? assignUnavailable}
      focusFallback={() => headRef.current?.focus({ focusVisible: false })}
      continueBlockedId={CONTINUE_BLOCKED_ID}
    />
  ) : null;
  const headContinue = failedRun ? null : run.continueOffer;
  const goToInput = () => {
    if (tab === "exchange") {
      focusInputField(inputRef);
      return;
    }
    focusInputAfterTab.current = true;
    setTab("exchange");
  };

  return (
    <ScreenLayout
      header={
        <PageHeader
          lead={
            <span {...stylex.props(styles.lead)}>
              <BackToOrigin {...props} />
              <StatusPill status={status}>{statusName(status)}</StatusPill>
              {todoKind === null ? null : (
                <Text variant="meta">{t("head.todoKind", { kind: statusName(todoKind) })}</Text>
              )}
            </span>
          }
          title={run.ticketTitle ?? run.ticketKey}
          titleId={RUN_TITLE_ID}
          subtitle={<RunSummaryLine run={run} />}
          actions={
            <span {...stylex.props(styles.headLinks)}>
              {cancelable ? (
                <ConfirmDanger
                  messages={stopsTeam(run.kind, run.status.state) ? "run.stop" : "run.cancel"}
                  {...(disconnected
                    ? {
                        body: t(
                          run.kind === "swarm"
                            ? "stop.bodyDisconnected"
                            : "cancel.bodyDisconnected",
                        ),
                      }
                    : {})}
                  onConfirm={props.onCancel}
                  focusAfter={focusRunTitle}
                />
              ) : null}
              <HeadLinks run={run} />
            </span>
          }
        />
      }
    >
      <div {...stylex.props(styles.main)}>
        <div ref={headRef} tabIndex={-1} {...stylex.props(styles.head, focusStyles.target)}>
          <div {...stylex.props(styles.stateRow)}>
            <p {...stylex.props(styles.stateLine)}>
              <Text variant="meta">{when}</Text>
              <span {...stylex.props(failure !== null && styles.statusOwnLine)}>
                <Text
                  variant="meta"
                  ref={cancelStatusRef}
                  role="status"
                  tabIndex={-1}
                  {...(failure === null ? {} : { tone: "problem" as const })}
                >
                  {[...pending, ...(failure === null ? [] : [failure])].join(t("metaSeparator"))}
                </Text>
              </span>
            </p>
            {headControl === null && !removable && headContinue === null ? null : (
              <Actions>
                {headControl === null ? null : (
                  <ControlRun
                    key={headControl}
                    control={headControl}
                    variant="secondary"
                    onControl={props.onControl}
                    focusAfter={() => focusFirst(cancelStatusRef, headRef)}
                  />
                )}
                {headContinue === null ? null : headContinue.agent !== "gone" ? (
                  <Button aria-disabled aria-describedby={CONTINUE_BLOCKED_ID}>
                    {t("continue.trigger")}
                  </Button>
                ) : (
                  <ContinueRun
                    offer={headContinue}
                    triggerVariant="secondary"
                    onContinue={onContinue}
                  />
                )}
                {removable ? (
                  <ConfirmDanger
                    messages="run.removeWorktree"
                    onConfirm={props.onRemoveWorktree}
                    focusAfter={() => focusFirst(cancelStatusRef, headRef)}
                  />
                ) : null}
              </Actions>
            )}
          </div>
          {run.continueOffer === null || run.continueOffer.agent === "gone" ? null : (
            <ContinueBlocked
              agent={run.continueOffer.agent}
              stopping={run.continueOffer.agentStopRequested}
              onStop={props.onStopPreviousAgent}
              focusAfter={() => focusFirst(cancelStatusRef, headRef)}
            />
          )}
          <ContinuePlace run={run} />
          {nextStep === "failed" ? null : failedActions}
        </div>

        {nextStep === "none" ? (
          <div {...stylex.props(styles.bandText)}>
            <Text variant="body" as="p">
              <Reason run={run} />
            </Text>
            {keptWorktree === null || keptWorktree.removing ? null : (
              <Text variant="body" as="p">
                {t(`keptWorktree.${keptWorktree.reason}`)}{" "}
                {t(`keptWorktreeNext.${keptWorktree.reason}`)}
              </Text>
            )}
          </div>
        ) : (
          <NextStepBand
            run={run}
            step={nextStep}
            onGoToInput={goToInput}
            failedActions={failedActions}
            failedNext={failedNextKey(run, retry)}
            resume={
              resumeInBand ? (
                <ControlRun
                  key="resume"
                  control="resume"
                  variant="primary"
                  onControl={props.onControl}
                  focusAfter={() => focusFirst(cancelStatusRef, headRef)}
                />
              ) : null
            }
          />
        )}

        {blockerWait === null ? null : (
          <BlockerWaitBlock
            wait={blockerWait}
            cancelPending={run.cancelPending}
            onStart={props.onStartWithoutWaiting}
            focusAfter={() => focusFirst(cancelStatusRef, headRef)}
          />
        )}

        {run.startError === null ? null : (
          <Block title={t("startError.title")}>
            <Text variant="body">{t("startError.body")}</Text>
            <CodeBlock>{run.startError}</CodeBlock>
          </Block>
        )}

        <Tabs<RunDetailTab>
          value={tab}
          onValueChange={setTab}
          label={t("tabs.label")}
          panels={
            <>
              <TabPanel value="exchange" keepMounted>
                <Exchange
                  run={run}
                  continuationRef={continuationRef}
                  input={
                    waitingInput === null ? null : (
                      <div
                        id={RUN_ANSWER_HASH}
                        ref={inputRef}
                        tabIndex={-1}
                        {...stylex.props(focusStyles.target)}
                      >
                        <InputBlock
                          input={waitingInput}
                          lastAnswer={run.lastAnswer}
                          waitedMs={inputWaitedMs(run)}
                          runnerName={run.runner?.name ?? null}
                          onAnswer={props.onAnswer}
                          onHumanCheck={props.onHumanCheck}
                          onDeny={props.onDeny}
                          headRef={headRef}
                        />
                      </div>
                    )
                  }
                  message={
                    <AgentMessageForm
                      key={run.id}
                      view={run.agentMessage}
                      hint={agentMessageHint(run)}
                      onSend={props.onSendAgentMessage}
                    />
                  }
                />
              </TabPanel>
              <TabPanel value="brief" keepMounted>
                <SentBrief brief={run.brief} />
              </TabPanel>
              <TabPanel value="log" keepMounted>
                <div {...stylex.props(styles.column)}>
                  {run.status.state === "paused" && run.status.lastOutput !== null ? (
                    <Block title={t("lastOutput.title")}>
                      <Text variant="body">{t("lastOutput.body")}</Text>
                      {run.status.lastOutput.length === 0 ? (
                        <Text variant="meta">{t("lastOutput.none")}</Text>
                      ) : (
                        <CodeBlock scroll label={t("lastOutput.linesLabel")}>
                          {run.status.lastOutput.join("\n")}
                        </CodeBlock>
                      )}
                    </Block>
                  ) : null}
                  <LogTail
                    active={tab === "log"}
                    log={run.log}
                    now={run.now}
                    stalled={props.logStalled === true}
                    onRefresh={props.onRefreshLog}
                  />
                </div>
              </TabPanel>
              <TabPanel value="info" keepMounted>
                <div {...stylex.props(styles.column)}>
                  <PrSection run={run} />
                  <Properties run={run} runnerHref={props.runnerHref} />
                  <OtherRuns run={run} runHref={props.runHref} />
                </div>
              </TabPanel>
            </>
          }
        >
          <Tab value="exchange" count={shownExchangeCount(run)}>
            {t("tabs.exchange")}
          </Tab>
          <Tab value="brief">{t("tabs.brief")}</Tab>
          <Tab value="log">{t("tabs.log")}</Tab>
          <Tab value="info">{t("tabs.info")}</Tab>
        </Tabs>
      </div>
    </ScreenLayout>
  );
}

const RUN_DETAIL_TABS = ["exchange", "brief", "log", "info"] as const;
type RunDetailTab = (typeof RUN_DETAIL_TABS)[number];

function isChained(run: RunDetail): boolean {
  return run.chain.runs.length > 1;
}

function shownExchangeCount(run: RunDetail): number {
  return isChained(run) ? run.chain.exchangeCount : run.exchangeCount;
}

function RunSummaryLine({ run }: { run: RunDetail }) {
  const t = useTranslations("run");
  const agentName = useAgentName();
  const { duration } = useTime();
  const work = isChained(run)
    ? [
        t("head.runs", { count: run.chain.runs.length }),
        t("head.workedTotal", { duration: duration(run.chain.executionMs) }),
      ]
    : [
        run.executionMs === null
          ? t("head.notStarted")
          : t("head.worked", { duration: duration(run.executionMs) }),
      ];
  return [
    run.runner?.name ?? t("props.noRunner"),
    agentName(run.agent),
    ...work,
    t("head.exchanges", { count: shownExchangeCount(run) }),
  ].join(t("metaSeparator"));
}

function laterChainPr(run: RunDetail): ChainPullRequest | null {
  const pr = run.chain.pullRequest;
  return isChained(run) && pr !== null && pr.runId !== run.id ? pr : null;
}

function HeadLinks({
  run,
  pullRequests,
  iconsWhenStacked = false,
}: {
  run: RunDetail;
  pullRequests?: ReadonlyArray<{ url: string; displayId: string }>;
  iconsWhenStacked?: boolean;
}) {
  const t = useTranslations("run");
  const link = stylex.props(...buttonStyles("secondary"), iconsWhenStacked && styles.linkStacked);
  const words = stylex.props(iconsWhenStacked && styles.stackedHidden);
  const own = laterChainPr(run) ?? run.pullRequest;
  const shown = pullRequests ?? (own === null ? [] : [own]);
  return (
    <span {...stylex.props(styles.headLinks)}>
      <a
        href={runTicketHref(toRunId(run.id))}
        target="_blank"
        rel="noreferrer"
        aria-label={`${t("head.openTicket", { key: run.ticketKey })} (${t("newTab")})`}
        data-variant="secondary"
        {...link}
      >
        <LinearMark />
        <span {...words}>{run.ticketKey}</span>
        <ArrowUpRightIcon />
      </a>
      {shown.map((pr) => (
        <a
          key={pr.url}
          href={pr.url}
          target="_blank"
          rel="noreferrer"
          aria-label={`${t("head.openPr", { pr: pr.displayId })} (${t("newTab")})`}
          data-variant="secondary"
          {...link}
        >
          <PullRequestIcon />
          <span {...words}>{t("head.pr", { pr: pr.displayId })}</span>
          <ArrowUpRightIcon />
        </a>
      ))}
    </span>
  );
}

function agentMessageHint(run: RunDetail): "paused" | "waiting" | null {
  if (run.status.state === "paused") return "paused";
  return run.status.state === "waiting-for-input" &&
    (run.status.input.kind === "question" || run.status.input.kind === "human-check")
    ? "waiting"
    : null;
}

function Block({
  title,
  aside,
  compact = false,
  children,
}: {
  title: string;
  aside?: ReactNode;
  compact?: boolean;
  children: ReactNode;
}) {
  return (
    <Card label={title} padding={compact ? "compact" : "normal"}>
      <div {...stylex.props(styles.blockHead, compact && styles.blockHeadCompact)}>
        <Text variant="subheading" as="h2">
          {title}
        </Text>
        {aside === undefined ? null : aside}
      </div>
      {children}
    </Card>
  );
}

function SentBrief({ brief }: { brief: string | null }) {
  const t = useTranslations("run.brief");
  if (brief === null) {
    return (
      <Text variant="meta" as="p">
        {t("none")}
      </Text>
    );
  }
  return (
    <div {...stylex.props(styles.stack)}>
      <Text variant="meta" as="p">
        {t("body")}
      </Text>
      <CodeBlock scroll label={t("label")}>
        {brief}
      </CodeBlock>
    </div>
  );
}

const RUN_TITLE_ID = "run-detail-title";

function focusRunTitle(): void {
  document.getElementById(RUN_TITLE_ID)?.focus({ focusVisible: false });
}

function focusFirst(...targets: ReadonlyArray<RefObject<HTMLElement | null>>): void {
  for (const target of targets) {
    const element = target.current;
    if (element !== null && element.isConnected) {
      element.focus();
      return;
    }
  }
}

function focusInputField(container: RefObject<HTMLElement | null>): void {
  const field = container.current?.querySelector<HTMLElement>(
    "textarea:not([disabled]), input:not([disabled])",
  );
  (field ?? container.current)?.focus();
}

function inputWaitedMs(run: RunDetail): number | null {
  if (run.status.state !== "waiting-for-input" || run.status.inputSince === null) return null;
  return Math.max(0, Date.parse(run.now) - Date.parse(run.status.inputSince));
}

function Reason({ run }: { run: RunDetail }) {
  const t = useTranslations("run.reason");
  const domain = useTranslations("domain");
  const queuedReasonText = useQueuedReasonText();
  const { clock } = useTime();
  const { status } = run;
  if (run.cancelPending && status.state !== "ended") return t("cancelling");
  switch (status.state) {
    case "queued":
      return queuedReasonText(status.queuedReason);
    case "running":
      return t("running");
    case "paused":
      return status.pauseSource === "operator"
        ? t("paused")
        : t("pausedBy", { source: domain(`pauseSource.${status.pauseSource}`) });
    case "waiting-for-input":
      return t(inputKey(status.input));
    case "disconnected":
      if (status.paused) {
        return status.unreachableSince === null
          ? t("disconnectedPaused")
          : t("disconnectedPausedSince", { time: clock(status.unreachableSince) });
      }
      return status.unreachableSince === null
        ? t("disconnected")
        : t("disconnectedSince", { time: clock(status.unreachableSince) });
    case "ended":
      return status.summary === "failed" ? t(`failedBy.${status.agentResult}`) : t(status.summary);
  }
}

function inputHandled(input: PendingInput): boolean {
  switch (input.kind) {
    case "question":
    case "human-check":
      return input.answered;
    case "permission":
      return input.denied;
    case "unknown":
      return false;
  }
}

function inputKey(
  input: PendingInput,
): "question" | "human-check" | "answered" | "permission" | "denied" | "waiting-unknown" {
  switch (input.kind) {
    case "question":
      return input.answered ? "answered" : "question";
    case "human-check":
      return input.answered ? "answered" : "human-check";
    case "permission":
      return input.denied ? "denied" : "permission";
    case "unknown":
      return "waiting-unknown";
  }
}

function isProblemStep(step: Exclude<RunNextStep, "none">): boolean {
  switch (step) {
    case "pr-ci-failed":
    case "pr-conflict":
    case "disconnected":
    case "blockers-stuck":
    case "kept-worktree":
    case "failed":
      return true;
    case "question":
    case "permission":
    case "human-check":
    case "waiting-input":
    case "paused":
    case "needs-check":
      return false;
  }
}

type FailedNextKey = "continue" | "continueOnly" | "retry" | "none";

function failedNextKey(run: RunDetail, retry: RetryOption): FailedNextKey {
  const canContinue = run.continueOffer?.agent === "gone";
  const canRetry = retry.kind !== "blocked";
  if (canContinue) return canRetry ? "continue" : "continueOnly";
  return failedRunPrimary(run.continueOffer, retry) === "retry" ? "retry" : "none";
}

function NextStepBand({
  run,
  step,
  onGoToInput,
  resume,
  failedActions,
  failedNext,
}: {
  run: RunDetail;
  step: Exclude<RunNextStep, "none">;
  onGoToInput: () => void;
  resume: ReactNode;
  failedActions: ReactNode;
  failedNext: FailedNextKey;
}) {
  const t = useTranslations("run");
  const domain = useTranslations("domain");
  const prText = useTranslations("run.pr");
  const nextStepText = useRunNextStepText()(step);
  if (nextStepText === null) return null;
  const pr = run.pullRequest;
  const signals = pr?.signals ?? null;
  const kept =
    run.status.state === "ended" && run.status.keptWorktree?.removing === false
      ? run.status.keptWorktree
      : null;
  const title =
    step === "kept-worktree" && kept !== null
      ? t(`keptWorktree.${kept.reason}`)
      : step === "failed" && run.status.state === "ended"
        ? t("failedBand.title", { cause: domain(`agentResult.${run.status.agentResult}`) })
        : nextStepText.body;
  const stepDetail: ReactNode =
    step === "pr-ci-failed" ? (
      signals === null || signals.checkTotal === null ? null : (
        <Text variant="body" as="p">
          {checksText(signals, signals.checkTotal, prText)}
        </Text>
      )
    ) : step === "pr-conflict" ? null : step === "kept-worktree" && kept !== null ? (
      <Text variant="body" as="p">
        {t(`keptWorktreeNext.${kept.reason}`)}
      </Text>
    ) : step === "failed" ? (
      <Text variant="body" as="p">
        {t(`failedBand.next.${failedNext}`)}
      </Text>
    ) : (
      <Text variant="body" as="p">
        <Reason run={run} />
      </Text>
    );
  const details = (
    <>
      {stepDetail}
      {kept === null || step === "kept-worktree" ? null : (
        <Text variant="body" as="p">
          {t(`keptWorktree.${kept.reason}`)} {t(`keptWorktreeNext.${kept.reason}`)}
        </Text>
      )}
    </>
  );
  const action =
    step === "failed"
      ? failedActions
      : bandAction(step, nextStepText.action, pr?.url ?? null, onGoToInput, resume);
  if (isProblemStep(step)) {
    return (
      <ProblemCallout
        title={title}
        {...(action === null ? {} : { actions: action, actionsPlacement: "end" as const })}
      >
        {stepDetail === null && (kept === null || step === "kept-worktree") ? undefined : details}
      </ProblemCallout>
    );
  }
  return (
    <Card label={title}>
      <div {...stylex.props(styles.band)}>
        <div {...stylex.props(styles.bandText)}>
          <Text variant="title" as="p">
            {title}
          </Text>
          {details}
        </div>
        {action}
      </div>
    </Card>
  );
}

function bandAction(
  step: Exclude<RunNextStep, "none">,
  label: string | null,
  prUrl: string | null,
  onGoToInput: () => void,
  resume: ReactNode,
): ReactNode {
  if (step === "paused") return resume;
  if (label === null) return null;
  if (step === "question" || step === "human-check") {
    return <Button onClick={onGoToInput}>{label}</Button>;
  }
  if (prUrl === null) return null;
  return (
    <a
      href={step === "pr-ci-failed" ? prChecksUrl(prUrl) : prUrl}
      target="_blank"
      rel="noreferrer"
      data-variant="primary"
      {...stylex.props(...buttonStyles("primary"))}
    >
      {label}
    </a>
  );
}

function prChecksUrl(url: string): string {
  return `${url.replace(/\/+$/, "")}/checks`;
}

function ciTone(ci: CiView, ciFailed: boolean): SignalTone {
  if (ciFailed) return "problem";
  return ci === "success" ? "pass" : "neutral";
}

function ChainPrSection({ pr, now }: { pr: ChainPullRequest; now: string }) {
  const t = useTranslations("run.pr");
  const domain = useTranslations("domain");
  const { stamp } = useTime();
  const signals = pr.signals;
  const ciFailed = signals === null ? pr.ci === "failure" : signals.ciFailed;
  const title = t("titleWithId", { pr: pr.displayId });
  const state = pr.state ?? (signals === null ? null : "open");
  return (
    <Card label={title}>
      <div {...stylex.props(styles.prHead)}>
        <Text variant="subheading" as="h2">
          {title}
        </Text>
        {state === null ? null : <Text variant="ui">{domain(`prState.${state}`)}</Text>}
        <span {...stylex.props(styles.prHeadEnd)}>
          {signals === null ? null : (
            <Text variant="meta">
              <LabeledTime dateTime={signals.checkedAt} label={t("readLabel")}>
                {stamp(signals.checkedAt, now)}
              </LabeledTime>
            </Text>
          )}
          <TextLink href={pr.url} external>
            {t("open")}
          </TextLink>
        </span>
      </div>
      <PrSignalRows pr={pr} ciFailed={ciFailed} />
    </Card>
  );
}

function PrSignalRows({
  pr,
  ciFailed,
}: {
  pr: { url: string; ci: CiView; signals: PrSignalsView | null };
  ciFailed: boolean;
}) {
  const t = useTranslations("run.pr");
  const root = useTranslations("run");
  const ci = useTranslations("run.ci");
  const signals = pr.signals;
  return (
    <SignalList>
      <SignalRow
        label={t("ci")}
        tone={ciTone(pr.ci, ciFailed)}
        {...(ciFailed
          ? {
              action: (
                <TextLink href={prChecksUrl(pr.url)} external>
                  {t("checksLink")}
                </TextLink>
              ),
            }
          : {})}
      >
        {signals === null || signals.checkTotal === null
          ? ci(ciFailed ? "failure" : pr.ci)
          : ciFailed
            ? checksText(signals, signals.checkTotal, t)
            : [ci(pr.ci), checksText(signals, signals.checkTotal, t)].join(root("metaSeparator"))}
      </SignalRow>
      {signals === null || signals.conflict === null ? null : (
        <SignalRow label={t("conflict")} tone={signals.conflict ? "problem" : "pass"}>
          {signals.conflict ? t("hasConflict") : t("noConflict")}
        </SignalRow>
      )}
      {signals === null || signals.behindBy === null ? null : (
        <SignalRow label={t("base")} tone={signals.behindBy > 0 ? "warning" : "pass"}>
          {signals.behindBy > 0 ? t("behindBy", { count: signals.behindBy }) : t("upToDate")}
        </SignalRow>
      )}
    </SignalList>
  );
}

function PrSection({ run }: { run: RunDetail }) {
  const laterPrOfChain = laterChainPr(run);
  if (laterPrOfChain !== null) return <ChainPrSection pr={laterPrOfChain} now={run.now} />;
  return <OwnPrSection run={run} />;
}

function OwnPrSection({ run }: { run: RunDetail }) {
  const t = useTranslations("run.pr");
  const root = useTranslations("run");
  const domain = useTranslations("domain");
  const laterPr = useTranslations("run.laterPr");
  const { ago, stamp } = useTime();
  const diagnosisText = usePrReadDiagnosisText();
  const pr = run.pullRequest;
  const ended = run.status.state === "ended" ? run.status : null;
  const state = ended === null ? null : (ended.laterPrState?.state ?? ended.prState);
  if (pr === null && (state === null || state === "none")) return null;
  const signals = pr?.signals ?? null;
  const ciFailed =
    pr !== null && !run.prHandedOver && (signals === null ? pr.ci === "failure" : signals.ciFailed);
  const title = pr === null ? t("title") : t("titleWithId", { pr: pr.displayId });
  const stateText =
    run.prHandedOver && pr !== null
      ? root("prHandedOver", { pr: pr.displayId })
      : state !== null && state !== "none"
        ? domain(`prState.${state}`)
        : signals !== null
          ? domain("prState.open")
          : null;
  const later = ended?.laterPrState ?? null;
  return (
    <Card label={title}>
      <div {...stylex.props(styles.prHead)}>
        <Text variant="subheading" as="h2">
          {title}
        </Text>
        {stateText === null ? null : <Text variant="ui">{stateText}</Text>}
        <span {...stylex.props(styles.prHeadEnd)}>
          {signals === null ? null : (
            <Text variant="meta">
              <LabeledTime dateTime={signals.checkedAt} label={t("readLabel")}>
                {stamp(signals.checkedAt, run.now)}
              </LabeledTime>
            </Text>
          )}
          {pr === null ? null : (
            <TextLink href={pr.url} external>
              {t("open")}
            </TextLink>
          )}
        </span>
      </div>
      {later === null ? null : (
        <Text variant="meta" as="p">
          {t("later", {
            state: laterPr(later.state),
            time: ago(later.at, Date.parse(run.now) - Date.parse(later.at)),
          })}
        </Text>
      )}
      {ended?.prReadError == null ? null : (
        <p {...stylex.props(styles.flat)}>
          <Text variant="title" tone="problem">
            {root("prUnread.title")}
          </Text>{" "}
          <Text variant="body" as="span">
            {root(`prUnread.${ended.prReadError}`)}
          </Text>
        </p>
      )}
      {ended?.prReadDiagnosis == null ? null : (
        <Text variant="ui" tone="muted" as="p">
          {diagnosisText(ended.prReadDiagnosis, "run")}
        </Text>
      )}
      {pr === null ? null : <PrSignalRows pr={pr} ciFailed={ciFailed} />}
    </Card>
  );
}

function InputBlock({
  input,
  lastAnswer,
  waitedMs,
  runnerName,
  onAnswer,
  onHumanCheck,
  onDeny,
  headRef,
}: {
  input: PendingInput;
  lastAnswer: RunDetail["lastAnswer"];
  waitedMs: number | null;
  runnerName: string | null;
  onAnswer: RunDetailActions["onAnswer"];
  onHumanCheck: RunDetailActions["onHumanCheck"];
  onDeny: RunDetailActions["onDeny"];
  headRef: RefObject<HTMLElement | null>;
}) {
  switch (input.kind) {
    case "human-check":
      return (
        <HumanCheckForm
          key={input.questionId}
          check={input}
          waitedMs={waitedMs}
          onHumanCheck={onHumanCheck}
          headRef={headRef}
        />
      );
    case "question":
      return (
        <QuestionForm
          key={input.questionId}
          question={input}
          lastAnswer={lastAnswer}
          waitedMs={waitedMs}
          onAnswer={onAnswer}
          headRef={headRef}
        />
      );
    case "permission":
      return (
        <PermissionWait
          key={input.promptId}
          wait={input}
          waitedMs={waitedMs}
          runnerName={runnerName}
          onDeny={onDeny}
          headRef={headRef}
        />
      );
    case "unknown":
      return null;
  }
}

function useSubmit(headRef: RefObject<HTMLElement | null>) {
  const [submit, setSubmit] = useState<Submit>({ kind: "idle" });
  const resultRef = useRef<HTMLParagraphElement>(null);
  const run = (send: () => Promise<void>): Promise<void> => {
    setSubmit({ kind: "sending" });
    const sent = send();
    sent.then(
      () => {
        setSubmit({ kind: "sent" });
        if (resultRef.current === null || !resultRef.current.isConnected) focusFirst(headRef);
      },
      () => setSubmit({ kind: "failed" }),
    );
    return sent;
  };
  useEffect(() => {
    if (submit.kind === "sent") resultRef.current?.focus();
  }, [submit.kind]);
  return { submit, run, resultRef };
}

type Submit = { kind: "idle" } | { kind: "sending" } | { kind: "sent" } | { kind: "failed" };

function InputHead({
  kind,
  waitedMs,
}: {
  kind: "question" | "permission" | "human-check";
  waitedMs: number | null;
}) {
  const t = useTranslations("run.input");
  const statusName = useStatusName();
  const { elapsed } = useTime();
  return (
    <p {...stylex.props(styles.stateLine)}>
      <StatusPill status={kind}>{statusName(kind)}</StatusPill>
      {waitedMs === null ? null : (
        <Text variant="meta">{t(kind, { elapsed: elapsed(waitedMs) })}</Text>
      )}
    </p>
  );
}

function QuestionForm({
  question,
  lastAnswer,
  waitedMs,
  onAnswer,
  headRef,
}: {
  question: Extract<PendingInput, { kind: "question" }>;
  lastAnswer: RunDetail["lastAnswer"];
  waitedMs: number | null;
  onAnswer: RunDetailActions["onAnswer"];
  headRef: RefObject<HTMLElement | null>;
}) {
  const t = useTranslations("run");
  const [sent, setSent] = useState<string | null>(null);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const shown = lastAnswer?.questionId === question.questionId ? lastAnswer : null;
  const answer = sent ?? shown?.text ?? null;
  return (
    <Card label={t("question.title")}>
      <InputHead kind="question" waitedMs={waitedMs} />
      {sent !== null || question.answered ? (
        <>
          <Text variant="body" as="p" wrap="pre">
            {answeredQuestionText(question)}
          </Text>
          {answer === null ? (
            <Text variant="body" as="p" role="status" tabIndex={-1}>
              {t("question.sent")}
            </Text>
          ) : (
            <SentAnswer
              key={sent === null ? "shown" : "sent"}
              question={question}
              answer={answer}
              delivered={shown !== null && shown.sentAt !== null}
              focusOnMount={sent !== null}
            />
          )}
        </>
      ) : (
        <QuestionAnswer
          key={question.questionId}
          body={question.body}
          options={question.choices}
          onSend={async (sending) => {
            await onAnswer(question.questionId, sending);
            if (mounted.current) setSent(sending);
            else focusFirst(headRef);
          }}
        />
      )}
    </Card>
  );
}

function answeredQuestionText(question: Extract<PendingInput, { kind: "question" }>): string {
  const headline = readQuestion(question.body, question.choices).structure?.headline ?? "";
  return headline === "" ? question.body : headline;
}

function SentAnswer({
  question,
  answer,
  delivered,
  focusOnMount,
}: {
  question: Extract<PendingInput, { kind: "question" }>;
  answer: string;
  delivered: boolean;
  focusOnMount: boolean;
}) {
  const q = useTranslations("question");
  const { choices } = readQuestion(question.body, question.choices);
  const sent = sentAnswerOf(answer, choices);
  const detail =
    sent.note === null
      ? q("sent.detail", { answer: sent.answer })
      : q("sent.detailWithNote", { answer: sent.answer, note: sent.note });
  return (
    <QuestionSent
      delivered={delivered}
      detail={detail}
      focusOnMount={focusOnMount}
      labels={{ sending: q("sent.sending"), delivered: q("sent.delivered") }}
    />
  );
}

function HumanCheckForm({
  check,
  waitedMs,
  onHumanCheck,
  headRef,
}: {
  check: Extract<PendingInput, { kind: "human-check" }>;
  waitedMs: number | null;
  onHumanCheck: RunDetailActions["onHumanCheck"];
  headRef: RefObject<HTMLElement | null>;
}) {
  const t = useTranslations("run");
  const { submit, run, resultRef } = useSubmit(headRef);
  const [rejected, setRejected] = useState<AnswerRejectReason | null>(null);
  const sendAnswer = async (decision: HumanCheckDecision, note: string) => {
    try {
      await onHumanCheck(check.questionId, decision, note);
    } catch (error) {
      const reason = answerRejection(error);
      if (reason === null) throw error;
      setRejected(reason);
    }
  };
  return (
    <Card label={t("humanCheck.title")}>
      <InputHead kind="human-check" waitedMs={waitedMs} />
      {submit.kind === "sent" || check.answered ? (
        <>
          <HumanCheckRequest body={check.body} />
          <Text variant="body" as="p" ref={resultRef} role="status" tabIndex={-1}>
            {rejected === null ? t("humanCheck.sent") : t(`humanCheck.rejected.${rejected}`)}
          </Text>
        </>
      ) : (
        <HumanCheckAnswer
          body={check.body}
          onSend={(decision, note) => run(() => sendAnswer(decision, note))}
        />
      )}
    </Card>
  );
}

function PermissionWait({
  wait,
  waitedMs,
  runnerName,
  onDeny,
  headRef,
}: {
  wait: Extract<PendingInput, { kind: "permission" }>;
  waitedMs: number | null;
  runnerName: string | null;
  onDeny: RunDetailActions["onDeny"];
  headRef: RefObject<HTMLElement | null>;
}) {
  const t = useTranslations("run");
  const [reason, setReason] = useState("");
  const { submit, run, resultRef } = useSubmit(headRef);
  return (
    <Card label={t("permission.title")}>
      <InputHead kind="permission" waitedMs={waitedMs} />
      <div {...stylex.props(styles.stack)}>
        <Text variant="panel" as="p" wrap="pre">
          {wait.detail}
        </Text>
        {submit.kind === "sent" || wait.denied ? (
          <Text variant="body" as="p" ref={resultRef} role="status" tabIndex={-1}>
            {t("permission.denied")}
          </Text>
        ) : (
          <form
            {...stylex.props(styles.stack)}
            onSubmit={(event) => {
              event.preventDefault();
              if (submit.kind === "sending") return;
              void run(() => onDeny(wait.promptId, reason));
            }}
          >
            <Text variant="body">
              {runnerName === null
                ? t("permission.bodyNoRunner")
                : t("permission.body", { runner: runnerName })}
            </Text>
            <Field label={t("permission.reasonLabel")} description={t("permission.reasonHelp")}>
              <Input name="reason" value={reason} onValueChange={setReason} autoComplete="off" />
            </Field>
            <Actions placement="end">
              <Button
                type="submit"
                variant="danger"
                busy={{ active: submit.kind === "sending", label: t("permission.denying") }}
              >
                {reason.trim() === "" ? t("permission.denyWithoutReason") : t("permission.deny")}
              </Button>
            </Actions>
          </form>
        )}
        {submit.kind === "failed" ? <ActionFailed /> : null}
      </div>
    </Card>
  );
}

function BlockerWaitBlock({
  wait,
  cancelPending,
  onStart,
  focusAfter,
}: {
  wait: BlockerReason;
  cancelPending: boolean;
  onStart: () => Promise<void>;
  focusAfter: () => void;
}) {
  const t = useTranslations("run.blockerWait");
  const [failed, setFailed] = useState(false);
  const [sending, setSending] = useState(false);
  const stuck = wait.kind === "blockers-stuck";
  const blockers = allBlockersOf(wait);
  return (
    <Card label={t("title")}>
      <div {...stylex.props(styles.blockerWait)}>
        <Text variant="subheading" as="h2">
          {t("title")}
        </Text>
        <Text variant="body" as="p" {...(stuck ? { tone: "problem" as const } : {})}>
          {stuck ? t(`stuck.${wait.cause}`) : t("waiting")}
        </Text>
        {blockers.length === 0 ? null : <BlockerRows blockers={blockers} />}
        {cancelPending ? null : (
          <Actions>
            <Dialog
              trigger={t("trigger")}
              triggerVariant={stuck ? "primary" : "secondary"}
              triggerBusy={{ active: sending, label: t("sending") }}
              title={t("confirmTitle")}
              description={t("confirmBody")}
              actions={
                <>
                  <DialogClose>{t("dismiss")}</DialogClose>
                  <DialogClose
                    variant="primary"
                    onClick={() => {
                      if (sending) return;
                      setFailed(false);
                      setSending(true);
                      onStart()
                        .then(focusAfter, () => setFailed(true))
                        .finally(() => setSending(false));
                    }}
                  >
                    {t("confirm")}
                  </DialogClose>
                </>
              }
            />
          </Actions>
        )}
        {failed ? <ActionFailed /> : null}
      </div>
    </Card>
  );
}

function ContinuePlace({ run }: { run: RunDetail }) {
  const t = useTranslations("run.continuation");
  if (run.continuedFrom === null) return null;
  const endedBeforeStart = run.status.state === "ended" && run.startedAt === null;
  const placeKey = endedBeforeStart
    ? "notStarted"
    : run.status.state === "queued"
      ? "pending"
      : (run.continuePlace ?? "pending");
  return (
    <Text variant="body" as="p">
      {t(`place.${placeKey}`)}
    </Text>
  );
}

const CONTINUE_BLOCKED_ID = "continue-blocked-reason";

function ContinueBlocked({
  agent,
  stopping,
  onStop,
  focusAfter,
}: {
  agent: "alive" | "unknown" | "checking";
  stopping: boolean;
  onStop: () => Promise<void>;
  focusAfter: () => void;
}) {
  const t = useTranslations("run.continue");
  const [state, setState] = useState<"idle" | "sending" | "failed">("idle");
  return (
    <>
      <Text variant="body" as="p" id={CONTINUE_BLOCKED_ID}>
        {t(`blocked.${agent}`)}
      </Text>
      {agent === "alive" && !stopping ? (
        <Actions>
          <Button
            busy={{ active: state === "sending", label: t("stopPending") }}
            onClick={() => {
              setState("sending");
              onStop().then(
                () => {
                  setState("idle");
                  focusAfter();
                },
                () => setState("failed"),
              );
            }}
          >
            {t("stop")}
          </Button>
        </Actions>
      ) : null}
      {state === "failed" ? <ActionFailedText text={t("stopFailed")} /> : null}
    </>
  );
}

function ActionFailedText({ text }: { text: string }) {
  return (
    <Text variant="ui" as="p" tone="problem" role="alert">
      {text}
    </Text>
  );
}

function ControlRun({
  control,
  variant,
  onControl,
  focusAfter,
}: {
  control: RunControl;
  variant: "primary" | "secondary";
  onControl: RunDetailActions["onControl"];
  focusAfter: () => void;
}) {
  const t = useTranslations("run.control");
  const domain = useTranslations("domain");
  const [state, setState] = useState<"idle" | "sending" | "failed">("idle");
  return (
    <>
      <Button
        variant={variant}
        busy={{
          active: state === "sending",
          label: t(control === "pause" ? "pausePending" : "resumePending"),
        }}
        onClick={() => {
          setState("sending");
          onControl(control).then(
            (outcome) => {
              setState("idle");
              if (outcome === "state-changed") {
                showToast(domain("runControlFailure.state-changed"));
              }
              focusAfter();
            },
            () => setState("failed"),
          );
        }}
      >
        {t(control)}
      </Button>
      {state === "failed" ? <ActionFailed /> : null}
    </>
  );
}

function useControlFailure(control: RunControlView | null): string | null {
  const t = useTranslations("run.control");
  const domain = useTranslations("domain");
  if (control?.status !== "failed") return null;
  return t(control.control === "pause" ? "pauseFailed" : "resumeFailed", {
    reason: domain(`runControlFailure.${control.reason}`),
  });
}

export function timelineRows(
  events: ReadonlyArray<TimelineEvent>,
): ReadonlyArray<{ key: string; event: TimelineEvent }> {
  const seen = new Map<string, number>();
  return events.map((event) => {
    const identity = `${event.kind}:${event.at}`;
    const occurrence = seen.get(identity) ?? 0;
    seen.set(identity, occurrence + 1);
    return { key: `${identity}:${occurrence}`, event };
  });
}

function lastDigit(displayId: string): number {
  const digit = Number.parseInt(displayId.slice(-1), 10);
  return Number.isNaN(digit) ? -1 : digit;
}

export const LANE_GAP_MS = 30 * 60 * 1000;

export function laneGapBefore(previous: TimelineEvent | null, event: TimelineEvent): number | null {
  if (previous === null) return null;
  const gap = Date.parse(event.at) - Date.parse(previous.at);
  return gap > LANE_GAP_MS ? gap : null;
}

const LANE_CLAMP_LINES = 3;

function isLong(text: string): boolean {
  return text.trimEnd().split("\n").length > LANE_CLAMP_LINES;
}

function axisTone(event: TimelineEvent, summary: SummaryOutcome | null): EventTone {
  if (event.kind === "ended") return summary === "failed" ? "problem" : "neutral";
  if (event.kind === "merged") return "merged";
  if (event.kind === "disconnected" || event.kind === "unreachable") return "problem";
  return "neutral";
}

type ExchangeRow =
  | { key: string; kind: "divider"; segment: ChainRun }
  | {
      key: string;
      kind: "event";
      event: TimelineEvent;
      gapMs: number | null;
      summary: SummaryOutcome | null;
      reportFailed: boolean;
    };

function exchangeRowsOf(run: RunDetail): ExchangeRow[] {
  const segments = isChained(run)
    ? run.chain.runs.map((segment) => ({
        segment,
        timeline: segment.timeline,
        summary: segment.summary,
      }))
    : [
        {
          segment: null,
          timeline: run.timeline,
          summary: run.status.state === "ended" ? run.status.summary : null,
        },
      ];
  const rows: ExchangeRow[] = [];
  let previous: TimelineEvent | null = null;
  for (const { segment, timeline, summary } of segments) {
    if (segment !== null) rows.push({ key: `run:${segment.id}`, kind: "divider", segment });
    const reportFailed = timeline.some(
      (event) => event.kind === "ended" && event.agentResult === "reported-failure",
    );
    for (const { key, event } of timelineRows(timeline)) {
      rows.push({
        key: segment === null ? key : `${segment.id}:${key}`,
        kind: "event",
        event,
        gapMs: laneGapBefore(previous, event),
        summary,
        reportFailed,
      });
      previous = event;
    }
  }
  return rows;
}

function Exchange({
  run,
  input,
  message,
  continuationRef,
}: {
  run: RunDetail;
  input: ReactNode;
  message: ReactNode;
  continuationRef: RefObject<HTMLSpanElement | null>;
}) {
  const t = useTranslations("run.lane");
  const agentName = useAgentName();
  const { duration } = useTime();
  const rows = exchangeRowsOf(run);
  const openedRef = useRef<HTMLSpanElement>(null);
  const openedInMiddle = isChained(run) && run.chain.runs.at(-1)?.id !== run.id;
  useEffect(() => {
    if (!openedInMiddle) return;
    openedRef.current?.scrollIntoView({ block: "start" });
  }, [run.id, openedInMiddle]);
  const dividerRef = (segment: ChainRun) =>
    segment.id === run.continuedBy?.id
      ? continuationRef
      : segment.id === run.id && openedInMiddle
        ? openedRef
        : undefined;
  return (
    <ExchangeLane
      label={t("label")}
      agentLabel={agentName(run.agent)}
      operatorLabel={t("operator")}
      footer={message}
    >
      <MotionList as="li" enter="rise" items={rows} getKey={(row) => row.key} resetKey={run.id}>
        {(row) => {
          if (row.kind === "divider") {
            const labelRef = dividerRef(row.segment);
            return (
              <LaneDivider as="div" {...(labelRef === undefined ? {} : { labelRef })}>
                {t(row.segment.continued ? "continuedRun" : "run", {
                  number: row.segment.number,
                })}
              </LaneDivider>
            );
          }
          return (
            <>
              {row.gapMs === null ? null : <LaneGap as="div">{duration(row.gapMs)}</LaneGap>}
              <LaneEvent
                event={row.event}
                now={run.now}
                reportFailed={row.reportFailed}
                summary={row.summary}
              />
            </>
          );
        }}
      </MotionList>
      {input === null ? null : <LaneSlot side="operator">{input}</LaneSlot>}
    </ExchangeLane>
  );
}

function LaneText({ text, full = null }: { text: string; full?: string | null }) {
  const t = useTranslations("run.lane");
  const more =
    full === null || full === "" || full === text ? null : (
      <Text variant="body" as="p" wrap="pre">
        {full}
      </Text>
    );
  return (
    <ClampedText
      lines={LANE_CLAMP_LINES}
      long={isLong(text)}
      labels={{ expand: t("expand"), collapse: t("collapse") }}
      {...(more === null ? {} : { more })}
    >
      {text}
    </ClampedText>
  );
}

function afterHeadline(body: string, headline: string): string {
  const trimmed = body.trimStart();
  return (trimmed.startsWith(headline) ? trimmed.slice(headline.length) : trimmed).trim();
}

function structuredQuestionText(body: string): { text: string; full: string | null } {
  const read = readQuestion(body, []);
  const headline = read.structure?.headline ?? "";
  if (headline !== "") return { text: headline, full: afterHeadline(body, headline) };
  return {
    text: questionSummary(body, []),
    full: read.choices.length === 0 || read.after.length === 0 ? null : read.after.join("\n\n"),
  };
}

function humanCheckText(body: string): { text: string; full: string | null } {
  const headline = readHumanCheck(body)?.headline ?? "";
  return headline === ""
    ? { text: body, full: null }
    : { text: headline, full: afterHeadline(body, headline) };
}

function LaneEvent({
  event,
  now,
  reportFailed,
  summary,
}: {
  event: TimelineEvent;
  now: string;
  reportFailed: boolean;
  summary: SummaryOutcome | null;
}) {
  const t = useTranslations("run.lane");
  const timeline = useTranslations("run.timeline");
  const domain = useTranslations("domain");
  const laterPr = useTranslations("run.laterPr");
  const { stamp, duration } = useTime();
  const deliveryText = useDeliveryText();
  const toolName = (tool: string): string =>
    isMcpRunTool(tool) ? timeline(`mcpTool.${tool}`) : tool;
  const time = <time dateTime={event.at}>{stamp(event.at, now)}</time>;
  switch (event.kind) {
    case "question":
      return (
        <LaneCard as="div" side="agent" title={t("question")} time={time}>
          <LaneText {...structuredQuestionText(event.fullBody)} />
          {event.choices.length === 0 ? null : (
            <LaneChoices
              label={t("choices")}
              choices={event.choices}
              chosen={event.chosen}
              chosenLabel={t("chosen")}
            />
          )}
        </LaneCard>
      );
    case "human-check":
      return (
        <LaneCard as="div" side="agent" title={t("human-check")} time={time}>
          <LaneText {...humanCheckText(event.body)} />
        </LaneCard>
      );
    case "permission":
      return (
        <LaneCard as="div" side="agent" title={t("permission")} time={time}>
          <LaneText text={event.body} />
        </LaneCard>
      );
    case "report":
      return (
        <LaneCard
          as="div"
          side="agent"
          title={t(reportFailed ? "reportFailure" : "report")}
          time={time}
        >
          <LaneText text={event.body} />
        </LaneCard>
      );
    case "answer":
      return (
        <LaneCard
          as="div"
          side="operator"
          title={t("answer")}
          time={time}
          meta={t("after", {
            duration: duration(Math.max(0, Date.parse(event.at) - Date.parse(event.askedAt))),
          })}
        >
          <LaneText text={event.body} />
        </LaneCard>
      );
    case "denied":
      return (
        <LaneCard as="div" side="operator" title={t("denied")} time={time}>
          {event.body === "" ? null : <LaneText text={event.body} />}
        </LaneCard>
      );
    case "operator-message":
      return (
        <LaneCard
          as="div"
          side="operator"
          title={t("message")}
          time={time}
          meta={t(`delivery.${deliveryKind(event.delivery)}`)}
        >
          <LaneText text={event.body} />
          {event.delivery.status === "failed" ? (
            <Text variant="meta" as="p" tone="problem">
              {deliveryText(event.delivery)}
            </Text>
          ) : event.delivery.status === "sent" || event.delivery.status === "sending" ? null : (
            <Text variant="meta" as="p">
              {deliveryText(event.delivery)}
            </Text>
          )}
        </LaneCard>
      );
    case "mcp":
      return (
        <LaneCard
          as="div"
          side="operator"
          title={timeline("mcp", { client: event.client })}
          time={time}
        >
          {event.outcome === "done"
            ? toolName(event.tool)
            : isMcpRejectReason(event.reason)
              ? timeline("mcpRejected", {
                  tool: toolName(event.tool),
                  reason: timeline(`mcpReason.${event.reason}`),
                })
              : timeline("mcpRejectedUnknown", { tool: toolName(event.tool) })}
        </LaneCard>
      );
    case "ended":
      return (
        <LaneAxisEvent
          as="div"
          title={timeline("ended")}
          detail={domain(`agentResult.${event.agentResult}`)}
          time={time}
          tone={axisTone(event, summary)}
        >
          {event.lastLine === undefined ? null : (
            <LaneQuote label={t("lastOutput")}>{event.lastLine}</LaneQuote>
          )}
        </LaneAxisEvent>
      );
    case "closed":
      return (
        <LaneAxisEvent
          as="div"
          title={timeline("closed")}
          detail={domain(`agentResult.${event.agentResult}`)}
          time={time}
          tone="problem"
        />
      );
    case "revived":
      return (
        <LaneAxisEvent
          as="div"
          title={timeline("revived")}
          detail={timeline(`revivedBy.${event.signal}`)}
          time={time}
          tone="neutral"
        />
      );
    case "late-signal":
      return (
        <LaneAxisEvent
          as="div"
          title={timeline("late-signal", { number: event.fromNumber })}
          detail={timeline(`revivedBy.${event.signal}`)}
          time={time}
          tone="problem"
        />
      );
    case "paused":
      return (
        <LaneAxisEvent
          as="div"
          title={timeline("paused")}
          time={time}
          tone={axisTone(event, summary)}
        >
          {event.lastLine === undefined ? null : (
            <LaneQuote label={t("lastOutput")}>{event.lastLine}</LaneQuote>
          )}
        </LaneAxisEvent>
      );
    case "later-pr":
      return (
        <LaneAxisEvent
          as="div"
          title={timeline("later-pr")}
          detail={laterPr(event.state)}
          time={time}
          tone={event.state === "merged" ? "merged" : "neutral"}
        />
      );
    case "continued":
      return (
        <LaneCard
          as="div"
          side="operator"
          title={t(
            event.answers === null
              ? "continued"
              : event.answers.kind === "human-check"
                ? "continuedHumanCheck"
                : "continuedAnswer",
          )}
          time={time}
          {...(event.answers === null
            ? {}
            : {
                meta: t("after", {
                  duration: duration(
                    Math.max(0, Date.parse(event.at) - Date.parse(event.answers.askedAt)),
                  ),
                }),
              })}
        >
          <LaneText text={event.body} />
        </LaneCard>
      );
    case "pr-opened":
    case "merged":
      return (
        <LaneAxisEvent
          as="div"
          title={timeline(event.kind, { pr: event.displayId, digit: lastDigit(event.displayId) })}
          time={time}
          tone={axisTone(event, summary)}
        />
      );
    case "assigned":
    case "started":
    case "waiting-for-input":
    case "resumed":
    case "unpaused":
    case "unreachable":
    case "disconnected":
    case "reconnected":
    case "checking-agent":
    case "cancel-requested":
      return (
        <LaneAxisEvent
          as="div"
          title={timeline(event.kind)}
          time={time}
          tone={axisTone(event, summary)}
        />
      );
  }
}

function deliveryKind(delivery: AgentMessageDelivery): "sending" | "sent" | "failed" {
  switch (delivery.status) {
    case "sent":
      return "sent";
    case "failed":
      return "failed";
    case "sending":
    case "after-resume":
    case "after-reconnect":
    case "stopping-follow-up":
      return "sending";
  }
}

function LogTail({
  active,
  log,
  now,
  stalled,
  onRefresh,
}: {
  active: boolean;
  log: LogTailView;
  now: string;
  stalled: boolean;
  onRefresh: RunDetailActions["onRefreshLog"];
}) {
  const t = useTranslations("run.log");
  const [refresh, setRefresh] = useState<"idle" | "refreshing" | "failed">("idle");
  const refreshing = refresh === "refreshing";
  const { ago } = useTime();
  const time = (at: string, label: string): ReactNode => (
    <LabeledTime dateTime={at} label={label}>
      {ago(at, Date.parse(now) - Date.parse(at))}
    </LabeledTime>
  );
  let note: ReactNode;
  let body: ReactNode;
  switch (log.kind) {
    case "none":
      body = <Text variant="meta">{t("none")}</Text>;
      break;
    case "pending":
      body = (
        <Text variant="meta" role="status">
          {t(stalled ? "stalled" : "pending")}
        </Text>
      );
      break;
    case "failed":
      note = time(log.at, t("failedAtLabel"));
      body = <Text variant="body">{t("failed", { error: log.error })}</Text>;
      break;
    case "stored":
      note = t("stored", { count: log.lines.length });
      body = <LogLines lines={log.lines} active={active} />;
      break;
    case "done":
      note = t.rich("fetched", {
        count: log.lines.length,
        time: () => time(log.at, t("fetchedLabel")),
      });
      body = <LogLines lines={log.lines} active={active} />;
      break;
  }
  const live = log.kind !== "none" && log.kind !== "stored";
  return (
    <Block
      title={t("title")}
      aside={
        live ? (
          <Button
            variant="ghost"
            busy={{ active: refreshing, label: t("refreshing") }}
            onClick={() => {
              setRefresh("refreshing");
              onRefresh().then(
                () => setRefresh("idle"),
                () => setRefresh("failed"),
              );
            }}
          >
            {t("refresh")}
          </Button>
        ) : undefined
      }
    >
      {note === undefined ? null : <Text variant="meta">{note}</Text>}
      {body}
      {refresh === "failed" ? (
        <Text variant="ui" as="p" tone="problem" role="alert">
          {t("refreshFailed")}
        </Text>
      ) : null}
    </Block>
  );
}

function LogLines({ lines, active }: { lines: ReadonlyArray<string>; active: boolean }) {
  const t = useTranslations("run.log");
  const ref = useRef<HTMLPreElement>(null);
  const text = lines.join("\n");
  useEffect(() => {
    const element = ref.current;
    if (element !== null && active) element.scrollTop = element.scrollHeight;
  }, [text, active]);
  if (lines.length === 0) return <Text variant="meta">{t("empty")}</Text>;
  return (
    <CodeBlock ref={ref} scroll label={t("linesLabel")}>
      {text}
    </CodeBlock>
  );
}

function checksText(
  signals: PrSignalsView,
  total: number,
  t: ReturnType<typeof useTranslations<"run.pr">>,
): string {
  const names = signals.failedChecks.join(", ");
  if (signals.failedCount > 0) {
    return t(signals.checksTruncated ? "failedChecksPartial" : "failedChecks", {
      total,
      failed: signals.failedCount,
      names,
    });
  }
  return signals.ciFailed ? t("someChecksFailed", { total }) : t("checks", { total });
}

function Properties({
  run,
  runnerHref,
}: {
  run: RunDetail;
  runnerHref: (runnerId: RunnerId) => string;
}) {
  const agentName = useAgentName();
  const t = useTranslations("run.props");
  const root = useTranslations("run");
  const domain = useTranslations("domain");
  const { duration } = useTime();
  const separator = root("metaSeparator");

  return (
    <Card label={t("label")}>
      <DefinitionList>
        <DefinitionItem label={t("runner")} empty={run.runner === null}>
          {run.runner === null ? (
            t("noRunner")
          ) : (
            <span {...stylex.props(styles.inline)}>
              <TextLink href={runnerHref(run.runner.id)}>{run.runner.name}</TextLink>
              {run.runner.online ? null : <Text variant="meta">{t("runnerOffline")}</Text>}
            </span>
          )}
        </DefinitionItem>
        <DefinitionItem label={t("agentModel")}>
          {[agentName(run.agent), run.model ?? t("defaultModel")].join(separator)}
        </DefinitionItem>
        {run.branch === null ? null : (
          <DefinitionItem label={t("branch")}>
            <Text variant="ui" tone="strong" mono>
              {run.branch}
            </Text>
          </DefinitionItem>
        )}
        {run.worktree === null ? null : (
          <DefinitionItem label={t("worktree")}>
            <Text variant="ui" tone="strong" mono>
              {run.worktree}
            </Text>
          </DefinitionItem>
        )}
        {isChained(run) ? (
          run.chain.runs.map((segment) => (
            <DefinitionItem key={segment.id} label={t("chainRun", { number: segment.number })}>
              {[
                t("chainWaited", { duration: duration(segment.waitMs) }),
                segment.executionMs === null
                  ? t("notStarted")
                  : t("chainWorked", { duration: duration(segment.executionMs) }),
                ...(segment.agentResult === null
                  ? []
                  : [domain(`agentResult.${segment.agentResult}`)]),
              ].join(separator)}
            </DefinitionItem>
          ))
        ) : (
          <>
            <DefinitionItem label={t("waitedExecuted")}>
              {[
                duration(run.waitMs),
                run.executionMs === null ? t("notStarted") : duration(run.executionMs),
              ].join(separator)}
            </DefinitionItem>
            {run.status.state === "ended" ? (
              <DefinitionItem label={t("result")}>
                {domain(`agentResult.${run.status.agentResult}`)}
              </DefinitionItem>
            ) : null}
          </>
        )}
      </DefinitionList>
    </Card>
  );
}

function OtherRuns({ run, runHref }: { run: RunDetail; runHref: (runId: string) => string }) {
  const t = useTranslations("run.otherRuns");
  const { ago } = useTime();
  const statusName = useStatusName();
  const chainIds = new Set<string>(run.chain.runs.map((segment) => segment.id));
  const others = run.otherRuns.filter((other) => !chainIds.has(other.id));
  if (others.length === 0) return null;
  return (
    <Block title={t("title")} compact>
      <ol {...stylex.props(styles.timeline)}>
        {others.map((o) => {
          const status = runStatus(o);
          return (
            <li key={o.id}>
              <Row trailing={<StatusPill status={status}>{statusName(status)}</StatusPill>}>
                <a href={runHref(o.id)} {...stylex.props(linkStyles())}>
                  {ago(o.assignedAt, Date.parse(run.now) - Date.parse(o.assignedAt))}
                </a>
              </Row>
            </li>
          );
        })}
      </ol>
    </Block>
  );
}

function useStatusLine(): (run: RunDetail) => { status: PillStatus; when: ReactNode } {
  const t = useTranslations("run.when");
  const root = useTranslations("run");
  const domain = useTranslations("domain");
  const { ago, duration, elapsed } = useTime();
  return (run) => {
    const { status } = run;
    switch (status.state) {
      case "ended": {
        const endedAt = run.endedAt ?? run.now;
        const separator = root("metaSeparator");
        const result =
          status.summary === "failed" ? [] : [domain(`agentResult.${status.agentResult}`)];
        return {
          status: runStatus(status),
          when:
            run.startedAt === null ? (
              [t("endedBeforeStart", { duration: duration(run.waitMs) }), ...result].join(separator)
            ) : (
              <>
                <LabeledTime dateTime={endedAt} label={t("endedLabel")}>
                  {ago(endedAt, Date.parse(run.now) - Date.parse(endedAt))}
                </LabeledTime>
                {separator}
                {[t("took", { duration: duration(run.executionMs ?? 0) }), ...result].join(
                  separator,
                )}
              </>
            ),
        };
      }
      case "queued":
        return {
          status: runStatus(status),
          when: t("waitingFor", { duration: duration(run.waitMs) }),
        };
      case "running":
      case "waiting-for-input":
      case "disconnected":
        return {
          status: runStatus(status),
          when:
            !isChained(run) && run.executionMs !== null ? (
              ""
            ) : (
              <LabeledDuration label={t("workedLabel")}>
                {elapsed(run.executionMs ?? 0)}
              </LabeledDuration>
            ),
        };
      case "paused":
        return {
          status: runStatus(status),
          when:
            status.pausedSince === null
              ? ""
              : t("pausedFor", {
                  duration: duration(
                    Math.max(0, Date.parse(run.now) - Date.parse(status.pausedSince)),
                  ),
                }),
        };
    }
  };
}

const styles = stylex.create({
  stackedHidden: { display: { default: null, [breakpoints.teamStacked]: "none" } },
  linkStacked: {
    minWidth: { default: null, [breakpoints.teamStacked]: size.touchRow },
    height: { default: size.control, [breakpoints.teamStacked]: size.touchRow },
    paddingInline: { default: space.s3, [breakpoints.teamStacked]: space.s2 },
  },
  blockerWait: { display: "flex", flexDirection: "column", gap: space.s3 },
  noticeBody: { display: "flex", flexDirection: "column", gap: space.s4 },
  main: {
    display: "flex",
    flexDirection: "column",
    gap: space.s6,
    paddingTop: space.s6,
    paddingInline: { default: space.s8, [breakpoints.narrowScreen]: space.s4 },
    paddingBottom: space.s10,
  },
  head: { display: "flex", flexDirection: "column", gap: space.s2 },
  stateRow: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: space.s3,
  },
  stateLine: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    columnGap: space.s3,
    rowGap: space.s1,
    margin: 0,
  },
  statusOwnLine: { flexBasis: "100%" },
  band: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: space.s4,
  },
  bandText: { display: "flex", flexDirection: "column", gap: space.s1, minWidth: 0, flexShrink: 1 },
  prHead: { display: "flex", flexWrap: "wrap", alignItems: "baseline", gap: space.s3 },
  prHeadEnd: {
    display: "inline-flex",
    flexWrap: "wrap",
    alignItems: "baseline",
    gap: space.s3,
    marginInlineStart: "auto",
  },

  column: { display: "flex", flexDirection: "column", gap: space.s6, minWidth: 0 },
  blockHead: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: space.s3,
  },
  blockHeadCompact: { paddingTop: space.s2, paddingInline: space.s3, paddingBottom: space.s1 },
  stack: { display: "flex", flexDirection: "column", gap: space.s3 },
  flat: { margin: 0 },
  inline: { display: "inline-flex", alignItems: "baseline", gap: space.s2 },
  answerRow: { display: "flex", alignItems: "center", gap: space.s2 },
  grow: { flexGrow: 1, minWidth: 0 },
  timeline: {
    display: "flex",
    flexDirection: "column",
    gap: space.px2,
    margin: 0,
    padding: 0,
    listStyle: "none",
  },
  lead: { display: "inline-flex", alignItems: "center", gap: space.s2 },
  headLinks: { display: "flex", flexWrap: "wrap", gap: space.s2 },
});
