import {
  Button,
  ChoiceList,
  ChoiceRow,
  Chip,
  Dialog,
  DialogClose,
  Text,
  showToast,
} from "@ganger/ui";
import type { ButtonVariant, ChoiceOption, SelectOption } from "@ganger/ui";
import * as stylex from "@stylexjs/stylex";
import { useState } from "react";
import { useTranslations } from "use-intl";
import { providerOfAgent } from "@ganger/core";
import { useTime } from "../format/time";
import { useAgentName, useUsageNames } from "../labels";
import type { AssignInput, AssignResult } from "@ganger/app/tickets/assign";
import {
  agentsFor,
  autoRunnerPick,
  firstAssignableRepo,
  repoReach,
  runnersFor,
} from "@ganger/app/tickets/model";
import type {
  AssignDefaults,
  RunnerChoice,
  RunnerUsageLimit,
  TicketView,
} from "@ganger/app/tickets/model";

export const AUTO_RUNNER = "\u0000auto";

type Failure = Extract<AssignResult, { ok: false }>["reason"] | "failed";

export interface AssignDialogProps {
  ticket: TicketView;
  defaults: AssignDefaults;
  runners: ReadonlyArray<RunnerChoice>;
  agents: ReadonlyArray<string>;
  triggerLabel: string;
  triggerInRow?: boolean;
  triggerVariant?: ButtonVariant;
  finalFocus?: () => HTMLElement | null;
  onAssign: (input: AssignInput) => Promise<AssignResult>;
  onAssigned: () => void;
  onShowInProgress?: () => void;
}

export function AssignDialog({
  ticket,
  defaults,
  runners,
  agents,
  triggerLabel,
  triggerInRow = false,
  triggerVariant,
  finalFocus,
  onAssign,
  onAssigned,
  onShowInProgress,
}: AssignDialogProps) {
  const t = useTranslations("tickets.assign");
  const [open, setOpen] = useState(false);
  const [repo, setRepo] = useState(() => firstAssignableRepo(defaults, runners));
  const [runner, setRunner] = useState(AUTO_RUNNER);
  const [agent, setAgent] = useState(defaults.agent);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);

  const reset = () => {
    setRepo(firstAssignableRepo(defaults, runners));
    setRunner(AUTO_RUNNER);
    setAgent(defaults.agent);
    setFailure(null);
  };

  const waits = startWaits(runners, repo, runner, agent);
  const submit = () => {
    setPending(true);
    setFailure(null);
    onAssign({
      connection: ticket.connection,
      ticketKey: ticket.key,
      ticketTitle: ticket.title,
      trackerProject: ticket.trackerProject.id,
      runnerProject: repo,
      runnerId: runner === AUTO_RUNNER ? null : runner,
      agent,
    }).then(
      (result) => {
        setPending(false);
        if (result.ok) {
          setOpen(false);
          showToast(
            t("done", { key: ticket.key }),
            ...(onShowInProgress === undefined
              ? []
              : [{ action: { label: t("showInProgress"), onAction: onShowInProgress } }]),
          );
          onAssigned();
        } else {
          setFailure(result.reason);
        }
      },
      () => {
        setPending(false);
        setFailure("failed");
      },
    );
  };

  return (
    <Dialog
      trigger={triggerLabel}
      triggerVariant={triggerVariant ?? (triggerInRow ? "secondary" : "primary")}
      triggerCompact={triggerInRow}
      title={t("title", { key: ticket.key })}
      description={ticket.title}
      descriptionClamped
      open={open}
      scrollBody
      anchorTop
      steadyActions
      {...(finalFocus === undefined ? {} : { finalFocus })}
      status={
        failure === null ? (
          <div
            data-start-waits={waits ? "" : undefined}
            {...stylex.props(!waits && styles.reserved)}
          >
            <Text variant="ui" as="p" tone="muted">
              {t("startWaits")}
            </Text>
          </div>
        ) : (
          <Text variant="ui" as="p" tone="problem" role="alert">
            {t(`error.${failure}`)}
          </Text>
        )
      }
      onOpenChange={(next) => {
        if (!next && pending) return;
        if (next) reset();
        setOpen(next);
      }}
      actions={
        <>
          <DialogClose>{t("cancel")}</DialogClose>
          <Button
            variant="primary"
            busy={{ active: pending, label: t("submitting") }}
            onClick={submit}
          >
            {t("submit")}
          </Button>
        </>
      }
    >
      <AssignForm
        defaults={defaults}
        runners={runners}
        agents={agents}
        repo={repo}
        runner={runner}
        agent={agent}
        onRepoChange={(next) => {
          setRepo(next);
          const kept = runnersFor(runners, next).find((r) => r.id === runner);
          if (kept === undefined || kept.blockedProjects.includes(next)) setRunner(AUTO_RUNNER);
        }}
        onRunnerChange={setRunner}
        onAgentChange={setAgent}
      />
    </Dialog>
  );
}

export interface AssignFormProps {
  defaults: AssignDefaults;
  runners: ReadonlyArray<RunnerChoice>;
  agents: ReadonlyArray<string>;
  repo: string;
  runner: string;
  agent: string;
  onRepoChange: (repo: string) => void;
  onRunnerChange: (runner: string) => void;
  onAgentChange: (agent: string) => void;
}

export type RunnerNote =
  | { kind: "blocked" }
  | { kind: "repo-blocked" }
  | { kind: "offline" }
  | { kind: "limited"; limit: RunnerUsageLimit };

export interface RunnerRow {
  id: string;
  name: string;
  note: RunnerNote | null;
  disabled: boolean;
}

export function runnerRowsFor(
  runners: ReadonlyArray<RunnerChoice>,
  runnerProject: string,
  agent: string,
): RunnerRow[] {
  const provider = providerOfAgent(agent);
  return runnersFor(runners, runnerProject).map((r): RunnerRow => {
    const row = { id: r.id, name: r.name };
    if (r.assignmentBlocked) return { ...row, note: { kind: "blocked" }, disabled: true };
    if (r.blockedProjects.includes(runnerProject)) {
      return { ...row, note: { kind: "repo-blocked" }, disabled: true };
    }
    if (!r.online) return { ...row, note: { kind: "offline" }, disabled: true };
    const limit = r.usageLimits.find((l) => l.provider === provider);
    return {
      ...row,
      note: limit === undefined ? null : { kind: "limited", limit },
      disabled: false,
    };
  });
}

export interface RunnerOptionLabels {
  auto: string;
  offline: (name: string) => string;
  blocked: (name: string) => string;
  repoBlocked: (name: string) => string;
  limited: (name: string, limit: RunnerUsageLimit) => string;
}

export function runnerOptionsFor(
  runners: ReadonlyArray<RunnerChoice>,
  runnerProject: string,
  agent: string,
  label: RunnerOptionLabels,
): SelectOption[] {
  return [
    { value: AUTO_RUNNER, label: label.auto },
    ...runnerRowsFor(runners, runnerProject, agent).map((row): SelectOption => {
      switch (row.note?.kind) {
        case "blocked":
          return { value: row.id, label: label.blocked(row.name), disabled: true };
        case "repo-blocked":
          return { value: row.id, label: label.repoBlocked(row.name), disabled: true };
        case "offline":
          return { value: row.id, label: label.offline(row.name), disabled: true };
        case "limited":
          return { value: row.id, label: label.limited(row.name, row.note.limit) };
        case undefined:
          return { value: row.id, label: row.name };
      }
    }),
  ];
}

export type RunnerWarning = { kind: "limited"; limit: RunnerUsageLimit } | { kind: "offline" };

export function runnerWarningFor(
  runners: ReadonlyArray<RunnerChoice>,
  runnerProject: string,
  runner: string,
  agent: string,
): RunnerWarning | null {
  const rows = runnerRowsFor(runners, runnerProject, agent);
  if (runner !== AUTO_RUNNER) {
    const note = rows.find((row) => row.id === runner)?.note;
    if (note?.kind === "offline") return { kind: "offline" };
    if (note?.kind === "limited") return { kind: "limited", limit: note.limit };
    return null;
  }
  return null;
}

export function startWaits(
  runners: ReadonlyArray<RunnerChoice>,
  runnerProject: string,
  runner: string,
  agent: string,
): boolean {
  if (repoReach(runners, runnerProject).pushBlockedEverywhere) return false;
  if (runner === AUTO_RUNNER) return autoRunnerPick(runners, runnerProject, agent).kind === "wait";
  const row = runnerRowsFor(runners, runnerProject, agent).find((one) => one.id === runner);
  if (row === undefined || row.note !== null) return false;
  return (runners.find((one) => one.id === runner)?.free ?? 0) === 0;
}

export function AssignForm({
  defaults,
  runners,
  agents,
  repo,
  runner,
  agent,
  onRepoChange,
  onRunnerChange,
  onAgentChange,
}: AssignFormProps) {
  const t = useTranslations("tickets.assign");
  const usageNames = useUsageNames();
  const { duration } = useTime();
  const agentName = useAgentName();

  const repoMarks = (choice: AssignDefaults["repos"][number]) => (
    <>
      {choice.isDefault ? <Chip strong>{t("repoDefault")}</Chip> : null}
      {choice.label === null ? null : (
        <Text variant="meta">{t("repoLabel", { label: choice.label })}</Text>
      )}
    </>
  );
  const chosenRepo = defaults.repos.find((choice) => choice.id === repo);
  const repoOptions = defaults.repos.map((choice): ChoiceOption => {
    const reach = repoReach(runners, choice.id);
    let reason: string | null = null;
    if (reach.pushBlockedEverywhere) reason = t("repoBlocked");
    else if (reach.runners === 0) reason = t("repoNoRunners");
    return {
      value: choice.id,
      label: choice.name,
      aside: (
        <>
          {repoMarks(choice)}
          {reason === null ? null : <Text variant="meta">{reason}</Text>}
        </>
      ),
      disabled: reach.pushBlockedEverywhere,
    };
  });

  const noteText = (note: RunnerNote | null): string | null => {
    switch (note?.kind) {
      case "blocked":
        return t("runnerBlocked");
      case "repo-blocked":
        return t("runnerRepoBlocked");
      case "offline":
        return t("runnerOffline");
      case "limited":
        return t("runnerLimited", {
          provider: usageNames.provider(note.limit.provider),
          duration: duration(note.limit.resetsInMs),
        });
      case undefined:
        return null;
    }
  };
  const rows = runnerRowsFor(runners, repo, agent);
  const autoPick = autoRunnerPick(runners, repo, agent).runner;
  const autoNote = (
    <Text variant="meta">
      {autoPick === null ? t("runnerAutoNote") : t("runnerAutoPick", { runner: autoPick.name })}
    </Text>
  );
  const runnerOptions: ChoiceOption[] = [
    {
      value: AUTO_RUNNER,
      label: t("runnerAuto"),
      aside: autoNote,
    },
    ...rows.map((row): ChoiceOption => {
      const note = noteText(row.note);
      return {
        value: row.id,
        label: row.name,
        ...(note === null ? {} : { aside: <Text variant="meta">{note}</Text> }),
        disabled: row.disabled,
      };
    }),
  ];
  const chosenRunner = rows.find((row) => row.id === runner);
  const warningText = (warning: RunnerWarning | null): string | null => {
    switch (warning?.kind) {
      case "limited":
        return t("runnerWarning.limited", {
          provider: usageNames.provider(warning.limit.provider),
          duration: duration(warning.limit.resetsInMs),
        });
      case "offline":
        return t("runnerWarning.offline");
      case undefined:
        return null;
    }
  };

  const agentOptions = agentsFor(agents, defaults.agent).map((a): ChoiceOption => ({
    value: a,
    label: agentName(a),
  }));

  return (
    <ChoiceList>
      <ChoiceRow
        label={t("project")}
        value={chosenRepo?.name ?? repo}
        {...(chosenRepo === undefined ? {} : { aside: repoMarks(chosenRepo) })}
        {...(repoReach(runners, repo).pushBlockedEverywhere
          ? { warning: t("repoBlockedChosen"), warningTone: "problem" as const }
          : {})}
        options={repoOptions}
        selected={repo}
        onSelect={onRepoChange}
      />
      <ChoiceRow
        label={t("runner")}
        value={chosenRunner?.name ?? t("runnerAuto")}
        {...(chosenRunner === undefined ? { aside: autoNote } : {})}
        warning={warningText(runnerWarningFor(runners, repo, runner, agent))}
        options={runnerOptions}
        selected={chosenRunner === undefined ? AUTO_RUNNER : runner}
        onSelect={onRunnerChange}
      />
      <ChoiceRow
        label={t("agent")}
        value={agentName(agent)}
        options={agentOptions}
        selected={agent}
        onSelect={onAgentChange}
      />
    </ChoiceList>
  );
}

const styles = stylex.create({
  reserved: { visibility: "hidden" },
});
