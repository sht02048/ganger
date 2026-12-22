import * as stylex from "@stylexjs/stylex";
import {
  Actions,
  Button,
  Card,
  CheckTick,
  Checkbox,
  Checklist,
  ChecklistItem,
  Chip,
  CodeBlock,
  Disclosure,
  DoneMark,
  Field,
  InfoTip,
  Input,
  NumberedList,
  PanelBlock,
  Select,
  StepActions,
  StepNav,
  StepNavItem,
  Text,
  WindowDragFrame,
  useTitleBarHidden,
  focusStyles,
  surfaceStyles,
  textStyles,
} from "@ganger/ui";
import { breakpoints, size, space } from "@ganger/ui/tokens.stylex";
import type { ReactNode, Ref, RefObject } from "react";
import { createContext, use, useCallback, useEffect, useId, useRef, useState } from "react";
import { useTranslations } from "use-intl";
import { toTrackerConnectionId, toTrackerProjectId, toTrackerStateId } from "@ganger/core";
import type { TrackerConnectionId, TrackerProjectId, TrackerStateId } from "@ganger/core";
import type { WorkspaceId } from "@ganger/db";
import { usePrerequisiteName } from "../labels";
import { PushProblems, useCheckingText, usePushSummaryText } from "../push-check";
import { runnerWideChecks, summarizePushChecks } from "@ganger/app/prerequisites";
import type { PushSummary } from "@ganger/app/prerequisites";
import {
  RunnerCheck,
  RunnerForm,
  SubmitError,
  SuccessToastContext,
  useReason,
  useRunnerCheckPolling,
  useRunnerErrorName,
  useSubmit,
  withCurrent,
} from "../settings/settings-screen";
import type { ActionResult, SettingsActions } from "../settings/settings-screen";
import { ExternalLink, TrackerKeyForm } from "../settings/credential-forms";
import { GitHubAuthPanel } from "../settings/github-auth";
import type {
  BoundProject,
  ConnectionProjects,
  GitHubAuthView,
  PrerequisiteView,
  RunnerSettingsView,
  SettingsPage,
  TrackerConnectionView,
  WorkspaceSettings,
} from "@ganger/app/settings/model";
import {
  GITHUB_TOKEN_URL,
  LINEAR_API_KEY_URL,
  MAPPING_PARTS,
  ONBOARDING_STEPS,
  mappingRowComplete,
  missingMappingParts,
  pushNeedsWarning,
  reachableIndex,
  runnerPassed,
  runnerProblems,
  serviceInstallCommand,
  stepPassed,
} from "./model";
import type { MappingPart, OnboardingStep } from "./model";
import { AutoAssignLabelPicker } from "../settings/label-picker";
import {
  MappingEditor,
  ReloadFromTracker,
  autoAssignLabelOf,
  SaveStatusText,
} from "../settings/mapping-editor";
import { useSyncedSave } from "../settings/synced-save";
import { useTime } from "../format/time";
import { RunnerSetup } from "../runner-setup/runner-setup";
import type { DirectEntry, RunnerSetupActions } from "../runner-setup/runner-setup";

export interface WorkspaceSetupInput {
  name: string;
  projects: Array<{
    connectionId: TrackerConnectionId;
    projectId: TrackerProjectId;
    name: string;
  }>;
}

export interface OnboardingActions extends SettingsActions, RunnerSetupActions {
  setUpWorkspace: (input: WorkspaceSetupInput) => Promise<ActionResult>;
}

export interface OnboardingScreenProps {
  page: SettingsPage;
  trackerProjects: ConnectionProjects[];
  index: number;
  onStep: (index: number) => void;
  onFinish: () => void;
  actions: OnboardingActions;
  direct: DirectEntry;
  settingsBack?: ReactNode;
  github?: GitHubAuthView | null;
}

export function OnboardingScreen({
  page,
  trackerProjects,
  index,
  onStep,
  onFinish,
  actions,
  direct,
  settingsBack,
  github = null,
}: OnboardingScreenProps) {
  const t = useTranslations("onboarding");
  const step: OnboardingStep = ONBOARDING_STEPS[index] ?? "tracker";
  const passed = stepPassed(page, step);
  const last = index === ONBOARDING_STEPS.length - 1;

  const pendingKey = page.install.runners
    .flatMap((r) => (r.check?.status === "pending" ? [`${r.id}@${r.check.requestedAt}`] : []))
    .join(",");
  const workerSilent = useRunnerCheckPolling(pendingKey, actions.pollRunnerChecks);

  const titleRef = useRef<HTMLSpanElement>(null);
  const shownIndex = useRef(index);
  useEffect(() => {
    if (index === shownIndex.current) return;
    shownIndex.current = index;
    titleRef.current?.focus();
  }, [index]);
  const lockedId = useId();
  const titleBarHidden = useTitleBarHidden();
  const keyboard = useLastInputKeyboard();

  return (
    <SuccessToastContext value={stepShowsResult}>
      <KeyboardInputContext value={keyboard}>
        <WindowDragFrame>
          <div {...stylex.props(styles.page, titleBarHidden && styles.pageBelowTitleBar)}>
            <StepList page={page} index={index} onStep={onStep} />
            <main {...stylex.props(styles.column)}>
              {settingsBack === undefined ? null : <div>{settingsBack}</div>}
              <div {...stylex.props(styles.heading)}>
                <Text variant="label" numeric>
                  {t("eyebrow", {
                    step: index + 1,
                    total: ONBOARDING_STEPS.length,
                    name: t(`steps.${step}.name`),
                  })}
                </Text>
                <Text variant="page">
                  <FocusTarget ref={titleRef}>{t(`steps.${step}.title`)}</FocusTarget>
                </Text>
                <Text variant="body">{t(`steps.${step}.description`)}</Text>
              </div>
              <div key={step} {...stylex.props(styles.body)}>
                <StepBody
                  step={step}
                  page={page}
                  trackerProjects={trackerProjects}
                  actions={actions}
                  workerSilent={workerSilent}
                  direct={direct}
                  github={github}
                />
              </div>
              <StepActions
                start={
                  index > 0 ? (
                    <Button variant="secondary" onClick={() => onStep(index - 1)}>
                      {t("back")}
                    </Button>
                  ) : undefined
                }
              >
                {passed ? null : (
                  <Text variant="meta" id={lockedId}>
                    {t("nextLocked")}
                  </Text>
                )}
                <Button
                  variant={passed ? "primary" : "secondary"}
                  disabled={!passed}
                  {...(passed ? {} : { "aria-describedby": lockedId })}
                  onClick={() => (last ? onFinish() : onStep(index + 1))}
                >
                  {last ? t("finish") : t("next")}
                </Button>
              </StepActions>
            </main>
          </div>
        </WindowDragFrame>
      </KeyboardInputContext>
    </SuccessToastContext>
  );
}

const stepShowsResult = () => {};

const KeyboardInputContext = createContext<RefObject<boolean>>({ current: false });

function useLastInputKeyboard(): RefObject<boolean> {
  const keyboard = useRef(false);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!event.metaKey && !event.ctrlKey && !event.altKey) keyboard.current = true;
    };
    const onPointer = () => {
      keyboard.current = false;
    };
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("pointerdown", onPointer, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      document.removeEventListener("pointerdown", onPointer, true);
    };
  }, []);
  return keyboard;
}

function StepList({
  page,
  index,
  onStep,
}: {
  page: SettingsPage;
  index: number;
  onStep: (index: number) => void;
}) {
  const t = useTranslations("onboarding");
  const reachable = reachableIndex(page);
  return (
    <StepNav label={t("stepsLabel")} title={t("heading")}>
      {ONBOARDING_STEPS.map((step, i) => {
        const current = i === index;
        const done = stepPassed(page, step);
        return (
          <StepNavItem
            key={step}
            number={i + 1}
            name={t(`steps.${step}.name`)}
            state={current ? "current" : done ? "done" : "todo"}
            doneLabel={t("stepDone")}
            {...(i <= reachable && !current ? { onSelect: () => onStep(i) } : {})}
          />
        );
      })}
    </StepNav>
  );
}

function FocusTarget({ ref, children }: { ref: Ref<HTMLSpanElement>; children: ReactNode }) {
  const keyboard = use(KeyboardInputContext);
  const [ring, setRing] = useState(false);
  return (
    <span
      ref={ref}
      tabIndex={-1}
      onFocus={() => setRing(keyboard.current)}
      onBlur={() => setRing(false)}
      {...stylex.props(ring ? focusStyles.ring : focusStyles.target)}
    >
      {children}
    </span>
  );
}

function useFocusWhenAdded(count: number): RefObject<HTMLSpanElement | null> {
  const ref = useRef<HTMLSpanElement>(null);
  const seen = useRef(count);
  useEffect(() => {
    if (count > seen.current) ref.current?.focus();
    seen.current = count;
  }, [count]);
  return ref;
}

function SummaryRow({
  title,
  meta,
  mono = false,
  children,
}: {
  title: ReactNode;
  meta: ReactNode;
  mono?: boolean;
  children?: ReactNode;
}) {
  return (
    <div {...stylex.props(styles.summary)}>
      <DoneMark />
      <span {...stylex.props(styles.summaryText)}>
        <Text variant="title">{title}</Text>
        <Text variant="meta" mono={mono} truncate>
          {meta}
        </Text>
      </span>
      {children === undefined ? null : (
        <span {...stylex.props(styles.summaryActions)}>{children}</span>
      )}
    </div>
  );
}

interface EditControl {
  open: boolean;
  onChange: (open: boolean) => void;
}

const FIRST_FIELD =
  'input:not([type="hidden"]):not([disabled]), textarea:not([disabled]), [role="combobox"]';

function useEditToggle(control?: EditControl) {
  const [own, setOwn] = useState(false);
  const editing = control?.open ?? own;
  const setEditing = control?.onChange ?? setOwn;
  const toggleRef = useRef<HTMLButtonElement>(null);
  const formRef = useRef<HTMLDivElement>(null);
  const refocus = useRef(false);
  const focusForm = useRef(false);
  const close = useCallback(() => setEditing(false), [setEditing]);
  useEffect(() => {
    if (editing) {
      if (!focusForm.current) return;
      focusForm.current = false;
      formRef.current?.querySelector<HTMLElement>(FIRST_FIELD)?.focus();
      return;
    }
    if (!refocus.current) return;
    refocus.current = false;
    toggleRef.current?.focus();
  }, [editing]);
  return {
    editing,
    toggleRef,
    formRef,
    toggle: () => {
      focusForm.current = !editing;
      setEditing(!editing);
    },
    close,
    done: () => {
      refocus.current = true;
      setEditing(false);
    },
  };
}

function ToggleButton({
  edit,
  label,
  keepLabel = false,
}: {
  edit: ReturnType<typeof useEditToggle>;
  label: string;
  keepLabel?: boolean;
}) {
  const t = useTranslations("onboarding");
  return (
    <Button
      ref={edit.toggleRef}
      variant="secondary"
      aria-expanded={edit.editing}
      onClick={edit.toggle}
    >
      {edit.editing && !keepLabel ? t("close") : label}
    </Button>
  );
}

function StepBody({
  step,
  page,
  trackerProjects,
  actions,
  workerSilent,
  direct,
  github,
}: {
  step: OnboardingStep;
  page: SettingsPage;
  trackerProjects: ConnectionProjects[];
  actions: OnboardingActions;
  workerSilent: boolean;
  direct: DirectEntry;
  github: GitHubAuthView | null;
}) {
  switch (step) {
    case "tracker":
      return <TrackerStep connections={page.install.connections} actions={actions} />;
    case "github":
      return (
        <GitHubStep
          connected={page.install.githubConnected}
          github={github ?? undefined}
          actions={actions}
        />
      );
    case "runner":
      return (
        <RunnerStep
          runners={page.install.runners}
          actions={actions}
          workerSilent={workerSilent}
          direct={direct}
        />
      );
    case "workspace":
      return <WorkspaceStep page={page} trackerProjects={trackerProjects} actions={actions} />;
    case "mapping":
      return page.workspace === null ? null : (
        <MappingStep workspace={page.workspace} page={page} actions={actions} />
      );
  }
}

function TrackerStep({
  connections,
  actions,
}: {
  connections: TrackerConnectionView[];
  actions: SettingsActions;
}) {
  const added = useFocusWhenAdded(connections.length);
  const newest = connections.at(-1)?.id;
  return (
    <>
      <ul {...stylex.props(styles.list)}>
        {connections.length === 0 ? (
          <li key="new">
            <Card>
              <TrackerKeyForm connection={null} actions={actions} guide={<TrackerKeyGuide />} />
            </Card>
          </li>
        ) : (
          connections.map((connection) => (
            <li key={connection.id}>
              <TrackerConnectionItem
                connection={connection}
                actions={actions}
                titleRef={connection.id === newest ? added : undefined}
              />
            </li>
          ))
        )}
      </ul>
      <WebhookExplainer />
    </>
  );
}

function TrackerConnectionItem({
  connection,
  actions,
  titleRef,
}: {
  connection: TrackerConnectionView;
  actions: SettingsActions;
  titleRef: Ref<HTMLSpanElement> | undefined;
}) {
  const t = useTranslations("onboarding");
  const edit = useEditToggle();
  return (
    <Card>
      <SummaryRow
        title={
          titleRef === undefined ? (
            connection.name
          ) : (
            <FocusTarget ref={titleRef}>{connection.name}</FocusTarget>
          )
        }
        meta={t("tracker.checked")}
      >
        <ToggleButton edit={edit} label={t("edit")} />
      </SummaryRow>
      {edit.editing ? (
        <div ref={edit.formRef}>
          <TrackerKeyForm
            connection={connection}
            actions={actions}
            onDone={edit.done}
            guide={<TrackerKeyGuide />}
          />
        </div>
      ) : null}
    </Card>
  );
}

function TrackerKeyGuide() {
  const t = useTranslations("onboarding.tracker");
  return (
    <div {...stylex.props(surfaceStyles("inset"), textStyles("ui"), styles.insetStack)}>
      <Text variant="title">{t("guideTitle")}</Text>
      <ol {...stylex.props(styles.bullets, styles.decimal)}>
        <li>{t("guideStepOpen")}</li>
        <li>{t("guideStepCreate")}</li>
        <li>{t("guideStepPaste")}</li>
      </ol>
      <span>
        <ExternalLink href={LINEAR_API_KEY_URL}>{t("guideLink")}</ExternalLink>
      </span>
    </div>
  );
}

function WebhookExplainer() {
  const t = useTranslations("onboarding.webhook");
  return (
    <Disclosure summary={t("question")}>
      <p {...stylex.props(styles.para)}>{t("answer")}</p>
      <div {...stylex.props(styles.compare)}>
        <div {...stylex.props(surfaceStyles("inset"), textStyles("ui"), styles.insetStack)}>
          <Text variant="title">{t("withoutTitle")}</Text>
          <span>{t("withoutBody")}</span>
        </div>
        <div {...stylex.props(surfaceStyles("inset"), textStyles("ui"), styles.insetStack)}>
          <Text variant="title">{t("withTitle")}</Text>
          <span>{t("withBody")}</span>
        </div>
      </div>
      <p {...stylex.props(styles.para)}>{t("retry")}</p>
      <p {...stylex.props(styles.para)}>{t("stopped")}</p>
      <p {...stylex.props(styles.para)}>{t("address")}</p>
    </Disclosure>
  );
}

function GitHubStep({
  connected,
  github,
  actions,
}: {
  connected: boolean;
  github: GitHubAuthView | undefined;
  actions: SettingsActions;
}) {
  return (
    <Card>
      <GitHubAuthPanel
        view={github}
        connected={connected}
        actions={actions}
        connectFirst
        tokenGuide={<GitHubGuide />}
      />
    </Card>
  );
}

function GitHubGuide() {
  const t = useTranslations("onboarding.github");
  const titleId = useId();
  const steps: ReactNode[] = [
    t("guideStepToken"),
    t("guideStepOwner"),
    t("guideStepRepos"),
    <div key="permissions" {...stylex.props(styles.stackTight)}>
      <span>{t("guideStepPermissions")}</span>
      <span {...stylex.props(styles.permission)}>
        <Chip strong>{t("required")}</Chip>
        <Text variant="ui" tone="strong">
          {t("permissionPullRequests")}
        </Text>
        <Text variant="meta">{t("permissionPullRequestsNote")}</Text>
      </span>
      <span {...stylex.props(styles.permission)}>
        <Chip>{t("optional")}</Chip>
        <Text variant="ui" tone="strong">
          {t("permissionActions")}
        </Text>
        <Text variant="meta">{t("permissionActionsNote")}</Text>
      </span>
      <span {...stylex.props(styles.permission)}>
        <Chip>{t("optional")}</Chip>
        <Text variant="ui" tone="strong">
          {t("permissionContents")}
        </Text>
        <Text variant="meta">{t("permissionMergeNote")}</Text>
      </span>
    </div>,
    t("guideStepPaste"),
  ];
  return (
    <section
      aria-labelledby={titleId}
      {...stylex.props(surfaceStyles("inset"), textStyles("ui"), styles.insetStack)}
    >
      <div {...stylex.props(styles.cardHeader)}>
        <Text variant="title" as="h2" id={titleId}>
          {t("guideTitle")}
        </Text>
        <ExternalLink href={GITHUB_TOKEN_URL}>{t("guideLink")}</ExternalLink>
      </div>
      <NumberedList items={steps} />
    </section>
  );
}

export type OpenRunnerForm = { kind: "add" } | { kind: "edit"; id: string } | null;

export function runnerEditChanged(
  current: OpenRunnerForm,
  runnerId: string,
  open: boolean,
): OpenRunnerForm {
  if (open) return { kind: "edit", id: runnerId };
  return current?.kind === "edit" && current.id === runnerId ? null : current;
}

function RunnerStep({
  runners,
  actions,
  workerSilent,
  direct,
}: {
  runners: RunnerSettingsView[];
  actions: OnboardingActions;
  workerSilent: boolean;
  direct: DirectEntry;
}) {
  const t = useTranslations("onboarding");
  const added = useFocusWhenAdded(runners.length);
  const [registeredId, setRegisteredId] = useState<string | null>(null);
  const focusId = registeredId ?? runners.at(-1)?.id;
  const newest = runners.at(-1)?.id;
  const focusedFor = useRef<string | null>(null);
  const registeredShown = registeredId !== null && runners.some((r) => r.id === registeredId);
  useEffect(() => {
    if (!registeredShown || focusedFor.current === registeredId) return;
    focusedFor.current = registeredId;
    added.current?.focus();
  }, [registeredShown, registeredId, added]);
  const stepPassedHere = runners.some(runnerPassed);
  const [open, setOpen] = useState<OpenRunnerForm>(() =>
    runners.length === 0 || direct.open ? { kind: "add" } : null,
  );
  const shownCount = useRef(runners.length);
  const closeDirect = direct.open ? direct.onChange : null;
  useEffect(() => {
    const grew = runners.length > shownCount.current;
    shownCount.current = runners.length;
    if (!grew) return;
    setOpen(null);
    closeDirect?.(false);
  }, [runners.length, closeDirect]);
  const adding = open?.kind === "add";
  return (
    <div {...stylex.props(styles.stack)}>
      {runners.length === 0 ? null : (
        <ul {...stylex.props(styles.list)}>
          {runners.map((runner) => (
            <li key={runner.id} {...stylex.props(styles.item)}>
              <RunnerItem
                runner={runner}
                actions={actions}
                workerSilent={workerSilent}
                focusRef={runner.id === focusId ? added : undefined}
                primary={!stepPassedHere && runner.id === newest}
                edit={{
                  open: open?.kind === "edit" && open.id === runner.id,
                  onChange: (next) =>
                    setOpen((current) => runnerEditChanged(current, runner.id, next)),
                }}
              />
            </li>
          ))}
        </ul>
      )}
      {runners.length === 0 ? null : (
        <span>
          <Button
            variant="ghost"
            aria-expanded={adding}
            onClick={() => {
              setOpen(adding ? null : { kind: "add" });
              if (adding) closeDirect?.(false);
            }}
          >
            {adding ? t("close") : t("addRunner")}
          </Button>
        </span>
      )}
      {adding ? (
        <RunnerSetup
          actions={actions}
          manualForm={
            <RunnerForm
              runner={null}
              actions={actions}
              primary={runners.length === 0}
              direct
              fill
            />
          }
          direct={direct}
          primary={runners.length === 0}
          onRegistered={setRegisteredId}
          chooserInCard
        />
      ) : null}
    </div>
  );
}

function RunnerItem({
  runner,
  actions,
  workerSilent,
  focusRef,
  primary,
  edit: editControl,
}: {
  runner: RunnerSettingsView;
  actions: SettingsActions;
  workerSilent: boolean;
  focusRef: RefObject<HTMLSpanElement | null> | undefined;
  primary: boolean;
  edit: EditControl;
}) {
  const t = useTranslations("onboarding");
  const ts = useTranslations("settings.runners");
  const own = useRef<HTMLSpanElement>(null);
  const titleRef = focusRef ?? own;
  const edit = useEditToggle(editControl);
  const recheck = useSubmit();
  const focusAfterRecheck = useRef(false);
  const passed = runnerPassed(runner);
  const shownPassed = useRef(passed);
  const closeEdit = edit.close;
  useEffect(() => {
    if (shownPassed.current === passed) return;
    shownPassed.current = passed;
    if (!passed) closeEdit();
    const active = document.activeElement;
    const lost = focusAfterRecheck.current || active === null || active === document.body;
    focusAfterRecheck.current = false;
    if (lost) titleRef.current?.focus();
  }, [passed, titleRef, closeEdit]);
  const editForm = edit.editing ? (
    <div ref={edit.formRef}>
      <RunnerForm runner={runner} actions={actions} direct fill onClose={edit.done} />
    </div>
  ) : null;

  if (passed && runner.check?.status === "done") {
    return (
      <Card label={t("runner.checkTitle", { name: runner.name })}>
        <SummaryRow
          title={
            <FocusTarget ref={titleRef}>{t("runner.ready", { name: runner.name })}</FocusTarget>
          }
          meta={t("runner.target", { sshTarget: runner.sshTarget, capacity: runner.capacity })}
          mono
        >
          <Button
            variant="secondary"
            busy={{ active: recheck.sending, label: ts("checking") }}
            onClick={() => {
              focusAfterRecheck.current = true;
              recheck.run(() => actions.recheckRunner({ id: runner.id }), ts("checkRequested"));
            }}
          >
            {ts("recheck")}
          </Button>
          <ToggleButton edit={edit} label={t("edit")} keepLabel />
        </SummaryRow>
        <SubmitError state={recheck.state} />
        {runner.access === "ganger" ? <Text variant="meta">{t("runner.managed")}</Text> : null}
        <RunnerChecklist
          version={runner.check.version}
          prerequisites={runner.check.prerequisites}
          completedAt={runner.check.completedAt}
          completedAgoMs={runner.check.completedAgoMs}
        />
        {editForm}
      </Card>
    );
  }

  return (
    <Card label={t("runner.checkTitle", { name: runner.name })}>
      <PanelBlock
        title={
          <FocusTarget ref={titleRef}>{t("runner.checkTitle", { name: runner.name })}</FocusTarget>
        }
      >
        <div {...stylex.props(styles.stack)}>
          <RunnerCheck
            runner={runner}
            actions={actions}
            workerSilent={workerSilent}
            primary={primary}
          />
          {runner.check?.status === "pending" && !workerSilent ? <PendingChecklist /> : null}
          <RunnerGuide runner={runner} />
          <span {...stylex.props(styles.inlineEnd)}>
            <ToggleButton edit={edit} label={t("edit")} keepLabel />
          </span>
          {editForm}
        </div>
      </PanelBlock>
    </Card>
  );
}

const PENDING_CHECKS = ["ssh", "service", "push"] as const;

function PendingChecklist() {
  const t = useTranslations("onboarding.runner");
  return (
    <Checklist label={t("checking")}>
      {PENDING_CHECKS.map((item) => (
        <ChecklistItem key={item} done={false} running label={t("running")}>
          {t(`checkingItems.${item}`)}
          <Text variant="meta">{t("running")}</Text>
        </ChecklistItem>
      ))}
    </Checklist>
  );
}

function RunnerChecklist({
  version,
  prerequisites,
  completedAt,
  completedAgoMs,
}: {
  version: string | null;
  prerequisites: PrerequisiteView[];
  completedAt: string;
  completedAgoMs: number;
}) {
  const t = useTranslations("onboarding.runner");
  const tc = useTranslations("settings.runners.check");
  const { ago } = useTime();
  const tPush = useTranslations("domain.pushCheck");
  const prerequisiteName = usePrerequisiteName();
  const pushText = usePushSummaryText();
  const push = summarizePushChecks(prerequisites);
  const pushPassed = push.total > 0 && push.passed === push.total;
  const pushStateLabel = (summary: PushSummary): string => {
    if (summary.total > 0 && summary.passed === summary.total) return tc("satisfied");
    if (summary.failed.length === 0) return tc("unknown");
    return summary.passed === 0 ? tc("unsatisfied") : t("pushWarning");
  };
  return (
    <div {...stylex.props(styles.stack)}>
      <Checklist label={t("checklist")}>
        <ChecklistItem done label={tc("satisfied")}>
          {version === null ? tc("online") : tc("onlineVersion", { version })}
        </ChecklistItem>
        {runnerWideChecks(prerequisites).map((prerequisite) => (
          <ChecklistItem
            key={prerequisite.id}
            done={prerequisite.satisfied === true}
            label={prerequisite.satisfied === true ? tc("satisfied") : tc("unknown")}
          >
            {prerequisiteName(prerequisite)}
            {prerequisite.satisfied === true ? null : <Text variant="meta">{tc("unknown")}</Text>}
          </ChecklistItem>
        ))}
        <ChecklistItem done={pushPassed} label={pushStateLabel(push)}>
          {tPush("name")} · {pushText(push)}
        </ChecklistItem>
      </Checklist>
      <Text variant="meta">
        <time dateTime={completedAt}>
          {tc("lastChecked", { time: ago(completedAt, completedAgoMs) })}
        </time>
      </Text>
      <RunnerPushWarning push={push} repos />
    </div>
  );
}

function RunnerPushWarning({ push, repos }: { push: PushSummary | null; repos: boolean }) {
  const t = useTranslations("onboarding.runner");
  if (push === null || !pushNeedsWarning(push)) return null;
  const kind =
    push.total === 0 ? "pushNone" : push.failed.length > 0 ? "pushWarning" : "pushUnknown";
  return (
    <div {...stylex.props(styles.stack)}>
      <Text variant="ui" as="p" tone="strong">
        {t(`${kind}Title`)}
      </Text>
      <Text variant="body">{t(`${kind}Body`)}</Text>
      {repos ? <PushProblems summary={push} inline /> : null}
    </div>
  );
}

function RunnerGuide({ runner }: { runner: RunnerSettingsView }) {
  const t = useTranslations("onboarding.runner");
  const runnerError = useRunnerErrorName();
  const check = runner.check;
  const checkingText = useCheckingText(
    check?.status === "pending" ? (check.requestedAgoMs ?? 0) : null,
  );
  if (check === null || check.status === "pending") {
    return check === null ? null : (
      <Text variant="meta" numeric>
        {checkingText ?? t("waiting")}
      </Text>
    );
  }
  if (check.status !== "done") return null;
  const problems = runnerProblems(runner);
  const known = problems.service || problems.error !== null;
  if (!known && !check.online) {
    return (
      <Text variant="ui" as="p" tone="problem" role="alert">
        {t("offline")}
      </Text>
    );
  }
  return (
    <div role="alert" {...stylex.props(styles.stack)}>
      {problems.service ? (
        <div {...stylex.props(styles.stack)}>
          <Text variant="ui" as="p" tone="problem">
            {t("serviceTitle")}
          </Text>
          <Text variant="body">{t("serviceBody")}</Text>
          <Command value={serviceInstallCommand(runner.orcaPath)} />
          <Text variant="meta">{t("serviceLinux")}</Text>
        </div>
      ) : null}
      {problems.error === null ? null : (
        <div {...stylex.props(styles.stack)}>
          <Text variant="ui" as="p" tone="problem">
            {t("errorTitle")}
          </Text>
          <Text variant="body">{t("errorBody", { reason: runnerError(problems.error) })}</Text>
        </div>
      )}
      {problems.error === null ? <RunnerPushWarning push={problems.push} repos={false} /> : null}
      {known ? null : (
        <div {...stylex.props(styles.stack)}>
          <Text variant="ui" as="p" tone="problem">
            {t("otherTitle")}
          </Text>
          <Text variant="body">{t("otherBody")}</Text>
        </div>
      )}
    </div>
  );
}

function Command({ value }: { value: string }) {
  const words = value.split(" ");
  return (
    <CodeBlock tone="command">
      {words.map((word, i) => (
        <span key={i} {...stylex.props(styles.word)}>
          {i === 0 ? word : ` ${word}`}
        </span>
      ))}
    </CodeBlock>
  );
}

function WorkspaceStep({
  page,
  trackerProjects,
  actions,
}: {
  page: SettingsPage;
  trackerProjects: ConnectionProjects[];
  actions: OnboardingActions;
}) {
  const t = useTranslations("onboarding");
  const workspace = page.workspace;
  const passed = stepPassed(page, "workspace");
  const added = useFocusWhenAdded(passed ? 1 : 0);
  const edit = useEditToggle();
  if (workspace === null || !passed) {
    return (
      <Card>
        <WorkspaceForm workspace={workspace} groups={trackerProjects} actions={actions} primary />
      </Card>
    );
  }
  return (
    <Card>
      <SummaryRow
        title={
          <FocusTarget ref={added}>
            {t("workspace.current", { name: workspace.general.name })}
          </FocusTarget>
        }
        meta={t("workspace.summary", {
          count: workspace.bound.length,
          names: workspace.bound.map((b) => b.project.name).join(", "),
        })}
      >
        <ToggleButton edit={edit} label={t("edit")} />
      </SummaryRow>
      {edit.editing ? (
        <div ref={edit.formRef}>
          <WorkspaceForm
            workspace={workspace}
            groups={trackerProjects}
            actions={actions}
            primary={false}
            onDone={edit.done}
          />
        </div>
      ) : null}
    </Card>
  );
}

const projectKey = (connectionId: TrackerConnectionId, projectId: TrackerProjectId) =>
  `${connectionId}\n${projectId}`;

function WorkspaceForm({
  workspace,
  groups,
  actions,
  primary,
  onDone,
}: {
  workspace: WorkspaceSettings | null;
  groups: ConnectionProjects[];
  actions: OnboardingActions;
  primary: boolean;
  onDone?: () => void;
}) {
  const t = useTranslations("onboarding.workspace");
  const ts = useTranslations("settings");
  const reason = useReason();
  const [name, setName] = useState(workspace?.general.name ?? "");
  const [picked, setPicked] = useState<ReadonlySet<string>>(() => new Set());
  const submit = useSubmit();
  const hasProjects = picked.size > 0 || (workspace?.bound.length ?? 0) > 0;
  const ready = name.trim() !== "" && hasProjects;
  const legendId = useId();
  const toggle = (key: string, on: boolean) => {
    setPicked((prev) => {
      const next = new Set(prev);
      if (on) next.add(key);
      else next.delete(key);
      return next;
    });
  };
  return (
    <form
      {...stylex.props(styles.form)}
      onSubmit={(event) => {
        event.preventDefault();
        if (!ready) return;
        const projects = groups.flatMap((group) => {
          const connectionId = toTrackerConnectionId(group.connection.id);
          return group.projects.flatMap((project) => {
            const projectId = toTrackerProjectId(project.id);
            return picked.has(projectKey(connectionId, projectId))
              ? [{ connectionId, projectId, name: project.name }]
              : [];
          });
        });
        submit.run(
          () => actions.setUpWorkspace({ name: name.trim(), projects }),
          workspace === null ? t("created") : ts("saved"),
          () => {
            setPicked(new Set());
            onDone?.();
          },
        );
      }}
    >
      <Field label={t("name")}>
        <Input
          name="name"
          value={name}
          onValueChange={setName}
          placeholder={t("namePlaceholder")}
          autoComplete="off"
        />
      </Field>
      <fieldset aria-labelledby={legendId} {...stylex.props(styles.fieldset)}>
        <Text variant="ui" id={legendId}>
          {t("projects")}
        </Text>
        <Text variant="meta">{t("projectsHint")}</Text>
        {groups.length === 0 ? (
          <Text variant="meta">{ts("projects.noConnections")}</Text>
        ) : (
          groups.map((group) => (
            <div key={group.connection.id} {...stylex.props(surfaceStyles("inset"), styles.group)}>
              <span {...stylex.props(textStyles("label"), styles.groupTitle)}>
                {group.connection.name}
              </span>
              {group.error === null ? null : (
                <Text variant="ui" as="p" tone="problem">
                  {ts("projects.listFailed", { reason: reason(group.error) })}
                </Text>
              )}
              {group.projects.length === 0 && group.error === null ? (
                <Text variant="meta">{ts("projects.empty")}</Text>
              ) : null}
              {group.projects.map((project) => {
                const key = projectKey(
                  toTrackerConnectionId(group.connection.id),
                  toTrackerProjectId(project.id),
                );
                const owner = project.owner;
                switch (owner.kind) {
                  case "this":
                    return (
                      <Checkbox
                        key={key}
                        label={project.name}
                        description={t("inThis")}
                        checked
                        disabled
                        onCheckedChange={() => {}}
                      />
                    );
                  case "other":
                    return (
                      <Checkbox
                        key={key}
                        label={project.name}
                        description={ts("projects.inOther", { workspace: owner.workspace.name })}
                        checked={false}
                        disabled
                        onCheckedChange={() => {}}
                      />
                    );
                  case "free":
                    return (
                      <Checkbox
                        key={key}
                        label={project.name}
                        checked={picked.has(key)}
                        onCheckedChange={(on) => toggle(key, on)}
                      />
                    );
                }
              })}
            </div>
          ))
        )}
      </fieldset>
      <SubmitError state={submit.state} />
      <Actions placement="end">
        <Button
          variant={primary ? "primary" : "secondary"}
          type="submit"
          disabled={!ready}
          busy={{
            active: submit.sending,
            label: workspace === null ? t("creating") : ts("saving"),
          }}
        >
          {workspace === null ? t("create") : ts("save")}
        </Button>
      </Actions>
    </form>
  );
}

function MappingStep({
  workspace,
  page,
  actions,
}: {
  workspace: WorkspaceSettings;
  page: SettingsPage;
  actions: SettingsActions;
}) {
  const t = useTranslations("onboarding.mapping");
  const ts = useTranslations("settings");
  const missing = missingMappingParts(workspace);
  const partName = (part: MappingPart) =>
    part === "mapping"
      ? t("parts.mapping")
      : part === "progress"
        ? ts("project.state")
        : ts("projects.autoLabel");
  return (
    <>
      <span>
        <ReloadFromTracker onReload={actions.reloadFromTracker} />
      </span>
      {page.runnerProjects.length === 0 ? (
        <Text variant="meta">{ts("mapping.noRunnerProjects")}</Text>
      ) : null}
      {workspace.bound.map((bound) => (
        <Card
          key={`${bound.connection.id}/${bound.project.id}`}
          label={t("cardLabel", { project: bound.project.name })}
        >
          <MappingEditor
            ws={workspace.general.id}
            bound={bound}
            runnerProjects={page.runnerProjects}
            agents={page.agents}
            actions={actions}
            showModel={false}
            autoAssignLabelId={autoAssignLabelOf(workspace, bound.connection.id)}
            heading={<MappingHeading bound={bound} />}
          >
            <ProgressChoice ws={workspace.general.id} bound={bound} actions={actions} />
          </MappingEditor>
        </Card>
      ))}
      {workspace.labels.map((label) => (
        <Card key={label.connection.id}>
          <div {...stylex.props(styles.stackTight)}>
            <span {...stylex.props(styles.mappingHeading)}>
              <span {...stylex.props(styles.tickBox)}>
                <CheckTick
                  done={label.labelId !== null}
                  label={label.labelId !== null ? t("rowDone") : t("rowEmpty")}
                />
              </span>
              <span {...stylex.props(styles.labelLine)}>
                <Text variant="ui" tone="strong">
                  {ts("projects.autoLabel")} <Text variant="meta">· {label.connection.name}</Text>
                </Text>
                <InfoTip
                  label={ts("infoLabel", { label: ts("projects.autoLabel") })}
                  content={ts("label.hint")}
                />
              </span>
            </span>
            <AutoAssignLabelPicker
              ws={workspace.general.id}
              label={label}
              actions={actions}
              selectLabel={ts("label.selectFor", { connection: label.connection.name })}
              showReload={false}
              fill
            />
          </div>
        </Card>
      ))}
      <Checklist label={t("checklist")}>
        {MAPPING_PARTS.map((part) => {
          const done = !missing.includes(part);
          return (
            <ChecklistItem key={part} done={done} label={done ? t("rowDone") : t("rowEmpty")}>
              {partName(part)}
            </ChecklistItem>
          );
        })}
      </Checklist>
    </>
  );
}

function MappingHeading({ bound }: { bound: BoundProject }) {
  const t = useTranslations("onboarding.mapping");
  const ts = useTranslations("settings");
  const done = mappingRowComplete(bound);
  return (
    <span {...stylex.props(styles.mappingHeading)}>
      <span {...stylex.props(styles.tickBox)}>
        <CheckTick done={done} label={done ? t("rowDone") : t("rowEmpty")} />
      </span>
      <span {...stylex.props(styles.labelLine)}>
        <Text variant="ui" tone="strong">
          {bound.project.name}
        </Text>
        <InfoTip
          label={ts("infoLabel", { label: bound.project.name })}
          content={`${ts("mapping.hint")} ${ts("mapping.permissionHint")}`}
        />
      </span>
      <span {...stylex.props(styles.headingMeta)}>
        <Text variant="meta">{bound.connection.name}</Text>
      </span>
    </span>
  );
}

function ProgressChoice({
  ws,
  bound,
  actions,
}: {
  ws: WorkspaceId;
  bound: BoundProject;
  actions: SettingsActions;
}) {
  const ts = useTranslations("settings");
  const reason = useReason();
  const target = { ws, connectionId: bound.connection.id, projectId: bound.project.id };
  const savedState =
    bound.inProgressStateId === null ? null : toTrackerStateId(bound.inProgressStateId);
  const progress = useSyncedSave<TrackerStateId | null>({
    saved: savedState,
    savedKey: bound.inProgressStateId ?? "",
    send: (stateId) =>
      stateId === null
        ? Promise.resolve<ActionResult>({ ok: true })
        : actions.saveInProgress({ ...target, stateId }),
    onSaved: () => {},
  });
  return (
    <div {...stylex.props(styles.stackTight)}>
      <Field label={ts("project.state")}>
        <Select
          options={withCurrent(
            bound.states.ok ? bound.states.items.map((s) => ({ value: s.id, label: s.name })) : [],
            bound.inProgressStateId,
          )}
          value={progress.draft}
          onValueChange={(value) => progress.choose(toTrackerStateId(value))}
          placeholder={ts("mapping.choose")}
        />
      </Field>
      <SaveStatusText status={progress.status} />
      <SubmitError state={progress.state} />
      {bound.states.ok ? null : (
        <Text variant="ui" as="p" tone="problem">
          {ts("progress.listFailed", { reason: reason(bound.states.error) })}
        </Text>
      )}
    </div>
  );
}

const styles = stylex.create({
  page: {
    display: "grid",
    gridTemplateColumns: {
      default: `${size.stepNavWidth} minmax(0, ${size.stepContentWidth})`,
      [breakpoints.stepsStacked]: "minmax(0, 1fr)",
    },
    justifyContent: "center",
    alignContent: "start",
    columnGap: space.s10,
    rowGap: space.s6,
    minHeight: "100dvh",
    paddingTop: space.s10,
    paddingInline: space.s6,
    paddingBottom: 0,
    boxSizing: "border-box",
  },
  pageBelowTitleBar: { minHeight: `calc(100dvh - ${size.titleBar})`, paddingTop: space.s4 },
  column: {
    display: "flex",
    flexDirection: "column",
    gap: space.s6,
    minWidth: 0,
  },
  heading: { display: "flex", flexDirection: "column", gap: space.s2 },
  body: { display: "flex", flexDirection: "column", gap: space.s4 },
  form: { display: "flex", flexDirection: "column", gap: space.s4 },
  stack: { display: "flex", flexDirection: "column", gap: space.s3, margin: 0 },
  stackTight: { display: "flex", flexDirection: "column", gap: space.s2 },
  list: {
    margin: 0,
    padding: 0,
    listStyle: "none",
    display: "flex",
    flexDirection: "column",
    gap: space.s4,
  },
  item: { display: "flex", flexDirection: "column", gap: space.s4 },
  inlineEnd: { display: "flex", justifyContent: "flex-end" },
  bullets: {
    margin: 0,
    paddingInlineStart: space.s5,
    display: "flex",
    flexDirection: "column",
    gap: space.s1,
  },
  decimal: { listStyleType: "decimal" },
  summary: { display: "flex", alignItems: "center", gap: space.s3, minWidth: 0 },
  summaryText: {
    display: "flex",
    flexDirection: "column",
    gap: space.px2,
    flexGrow: 1,
    minWidth: 0,
  },
  summaryActions: { display: "flex", flexWrap: "wrap", gap: space.s2, flexShrink: 0 },
  insetStack: { display: "flex", flexDirection: "column", gap: space.s2 },
  compare: {
    display: "grid",
    gridTemplateColumns: `repeat(auto-fit, minmax(${size.compareMinWidth}, 1fr))`,
    gap: space.s2,
  },
  para: { margin: 0 },
  cardHeader: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: space.s3,
  },
  permission: { display: "flex", flexWrap: "wrap", alignItems: "baseline", gap: space.s2 },
  fieldset: {
    display: "flex",
    flexDirection: "column",
    gap: space.s2,
    margin: 0,
    padding: 0,
    borderWidth: 0,
    minWidth: 0,
  },
  group: {
    display: "flex",
    flexDirection: "column",
    paddingBlock: space.s2,
    paddingInline: space.s1,
  },
  groupTitle: { paddingTop: space.s1, paddingInline: space.s3 },
  mappingHeading: {
    display: "inline-grid",
    gridTemplateColumns: `${size.tick} auto`,
    alignItems: "center",
    columnGap: space.s2,
    rowGap: space.px2,
  },
  tickBox: {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    width: size.tick,
    height: size.tick,
  },
  headingMeta: { gridColumn: 2 },
  labelLine: { display: "inline-flex", alignItems: "center", gap: space.s1 },
  word: { whiteSpace: "pre" },
});
