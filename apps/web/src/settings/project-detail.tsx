import * as stylex from "@stylexjs/stylex";
import {
  Dialog,
  DialogClose,
  Expand,
  buttonStyles,
  focusStyles,
  InfoTip,
  Select,
  SettingsGroup,
  SettingsRow,
  SettingsSection,
  Text,
  VisuallyHidden,
  linkStyles,
} from "@ganger/ui";
import { breakpoints, size } from "@ganger/ui/tokens.stylex";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useTranslations } from "use-intl";
import type { BoundProject, SettingsPage, WorkspaceSettings } from "@ganger/app/settings/model";
import type { UnsavedGuard } from "./navigation-guard";
import { RevertedMessage, useAutoSave } from "./row-state";
import { SaveStatusText } from "./save-status-text";
import { PROJECT_EDITOR_SELECTOR } from "./blocked-editor";
import { MappingEditor, ReloadFromTracker, autoAssignLabelOf } from "./mapping-editor";
import {
  forgetJustAdded,
  forgetKeptDraft,
  isJustAdded,
  missingOf,
  type MappingProgress,
} from "./mapping-draft-store";
import { SettingsFrame, withSettingsEditors } from "./settings-frame";
import {
  SubmitError,
  useReason,
  useSubmit,
  withCurrent,
  type ProjectDetailActions,
  type SettingsActions,
} from "./settings-screen";
import {
  actionLinkProps,
  projectRowId,
  type RenderSettingsLink,
  type SettingsLinkProps,
} from "./settings-page";

export interface ProjectDetailScreenProps {
  page: SettingsPage;
  connectionId: string;
  projectId: string;
  actions: ProjectDetailActions;
  onRemoved: () => void;
  renderLink: RenderSettingsLink;
  renderRunnersLink: (props: SettingsLinkProps) => ReactNode;
  nav: ReactNode;
  renderGuard?: (guard: UnsavedGuard) => ReactNode;
}

export function findBoundProject<B extends Pick<BoundProject, "connection" | "project">>(
  workspace: { bound: ReadonlyArray<B> } | null,
  connectionId: string,
  projectId: string,
): B | null {
  return (
    workspace?.bound.find(
      (bound) => bound.connection.id === connectionId && bound.project.id === projectId,
    ) ?? null
  );
}

function ProjectDetailPage({
  page,
  connectionId,
  projectId,
  actions,
  onRemoved,
  renderLink,
  renderRunnersLink,
  nav,
}: ProjectDetailScreenProps) {
  const t = useTranslations("settings.project");
  const ts = useTranslations("settings");
  const tm = useTranslations("settings.mapping");
  const workspace = page.workspace;
  const bound = findBoundProject(workspace, connectionId, projectId);
  const [justAdded] = useState(() => isJustAdded(connectionId, projectId));
  useEffect(() => forgetJustAdded(connectionId, projectId), [connectionId, projectId]);
  const toProjects = renderLink(
    { kind: "page", page: "projects", rowId: projectRowId(connectionId, projectId) },
    { ...stylex.props(linkStyles("action")), children: ts("pages.projects") },
  );
  if (workspace === null || bound === null) {
    return (
      <SettingsFrame title={t("breadcrumb")} nav={nav}>
        <SettingsGroup>
          <SettingsRow
            label={t("notFound")}
            control={renderLink(
              { kind: "page", page: "projects", rowId: projectRowId(connectionId, projectId) },
              { ...actionLinkProps, children: ts("pages.projects") },
            )}
          />
        </SettingsGroup>
      </SettingsFrame>
    );
  }
  const tracker = t("trackerName", { kind: bound.trackerKind ?? "other" });
  return (
    <SettingsFrame
      title={bound.project.name}
      subtitle={
        <Text variant="meta">
          {t.rich("trail", {
            connection: bound.connection.name,
            projects: () => toProjects,
          })}
        </Text>
      }
      actions={<ReloadFromTracker onReload={actions.reloadFromTracker} />}
      nav={nav}
    >
      <MappingEditor
        ws={workspace.general.id}
        bound={bound}
        runnerProjects={page.runnerProjects}
        agents={page.agents}
        actions={actions}
        autoAssignLabelId={autoAssignLabelOf(workspace, bound.connection.id)}
        heading={<VisuallyHidden>{bound.project.name}</VisuallyHidden>}
        renderRunnersLink={(props) =>
          renderRunnersLink({ ...stylex.props(linkStyles("action")), ...props })
        }
        renderSections={({ repos, addRepo, agent, status, progress }) => (
          <>
            <ProgressLine project={bound.project.name} justAdded={justAdded} progress={progress} />
            <SettingsSection
              id="repo"
              title={tm("routesTitle")}
              info={
                <InfoTip
                  label={ts("infoLabel", { label: tm("routesTitle") })}
                  content={`${tm("routesInfo")} ${t("repoInfo")}`}
                />
              }
              status={status}
              actions={addRepo}
            >
              {page.runnerProjects.length === 0 ? (
                <SettingsGroup>
                  <SettingsRow
                    label={t("noRunnerRepos")}
                    info={
                      <InfoTip
                        label={ts("infoLabel", { label: t("noRunnerRepos") })}
                        content={t("noRunnerReposDetail")}
                      />
                    }
                    control={renderRunnersLink({
                      ...stylex.props(...buttonStyles("secondary")),
                      "data-variant": "secondary",
                      children: t("toRunners"),
                    })}
                  />
                </SettingsGroup>
              ) : null}
              <SettingsGroup padded>{repos}</SettingsGroup>
            </SettingsSection>
            <SettingsSection id="agent" title={tm("agent")}>
              {agent}
            </SettingsSection>
          </>
        )}
      />
      <SettingsSection
        id="ticket-state"
        title={t("ticketState", { tracker })}
        info={
          <InfoTip
            label={ts("infoLabel", { label: t("ticketState", { tracker }) })}
            content={t("ticketStateDetail", { tracker })}
          />
        }
      >
        <SettingsGroup>
          <StateRow ws={workspace.general.id} bound={bound} actions={actions} />
          <MergedStateRow
            ws={workspace.general.id}
            bound={bound}
            tracker={tracker}
            actions={actions}
          />
        </SettingsGroup>
      </SettingsSection>
      <SettingsGroup>
        <RemoveRow
          ws={workspace.general.id}
          bound={bound}
          workspace={workspace}
          actions={actions}
          onRemoved={onRemoved}
        />
      </SettingsGroup>
    </SettingsFrame>
  );
}

export function ProgressLine({
  project,
  justAdded,
  progress,
}: {
  project: string;
  justAdded: boolean;
  progress: MappingProgress;
}) {
  const t = useTranslations("settings.project");
  const missing = missingOf(progress);
  const visible = missing !== null || justAdded;
  const bandRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (justAdded) bandRef.current?.focus({ preventScroll: true });
  }, [justAdded]);
  return (
    <div role="status" {...stylex.props(styles.progress)}>
      <Expand open={visible}>
        <div ref={bandRef} tabIndex={-1} {...stylex.props(focusStyles.target)}>
          <SettingsGroup>
            <SettingsRow
              label={
                missing === null
                  ? t("progressReady")
                  : [
                      justAdded ? t("progressAdded", { project }) : null,
                      t("progressNext", { missing }),
                    ]
                      .filter((part) => part !== null)
                      .join(" ")
              }
              detail={`${t("progressAgent", { done: String(progress.agent) })} · ${t("progressRepo", { done: String(progress.repo) })}`}
            />
          </SettingsGroup>
        </div>
      </Expand>
    </div>
  );
}

function StateRow({
  ws,
  bound,
  actions,
}: {
  ws: string;
  bound: BoundProject;
  actions: SettingsActions;
}) {
  const t = useTranslations("settings");
  const reason = useReason();
  const autoSave = useAutoSave(bound.inProgressStateId, (stateId: string | null) =>
    stateId === null
      ? Promise.resolve({ ok: true as const })
      : actions.saveInProgress({
          ws,
          connectionId: bound.connection.id,
          projectId: bound.project.id,
          stateId,
        }),
  );
  const options = withCurrent(
    bound.states.ok ? bound.states.items.map((s) => ({ value: s.id, label: s.name })) : [],
    bound.inProgressStateId,
  );
  return (
    <SettingsRow
      label={t("project.state")}
      info={
        <InfoTip
          label={t("infoLabel", { label: t("project.state") })}
          content={t("project.stateDetail")}
        />
      }
      status={<SaveStatusText status={autoSave.status} />}
      wideControl
      control={
        <span {...stylex.props(styles.select)}>
          <Select
            aria-label={t("project.state")}
            options={options}
            value={autoSave.value}
            onValueChange={autoSave.change}
            placeholder={t("project.stateChoose")}
          />
        </span>
      }
      message={
        bound.states.ok ? (
          <RevertedMessage error={autoSave.error} />
        ) : (
          <Text variant="meta" as="p" tone="problem">
            {t("project.statesFailed", { reason: reason(bound.states.error) })}
          </Text>
        )
      }
    />
  );
}

const KEEP_TICKET_STATE = "";

function MergedStateRow({
  ws,
  bound,
  tracker,
  actions,
}: {
  ws: string;
  bound: BoundProject;
  tracker: string;
  actions: ProjectDetailActions;
}) {
  const t = useTranslations("settings");
  const reason = useReason();
  const autoSave = useAutoSave(bound.mergedStateId, (stateId: string | null) =>
    actions.saveMergedState({
      ws,
      connectionId: bound.connection.id,
      projectId: bound.project.id,
      stateId,
    }),
  );
  const options = [
    { value: KEEP_TICKET_STATE, label: t("project.mergedStateKeep") },
    ...withCurrent(
      bound.states.ok ? bound.states.items.map((s) => ({ value: s.id, label: s.name })) : [],
      bound.mergedStateId,
    ),
  ];
  return (
    <SettingsRow
      label={t("project.mergedState")}
      info={
        <InfoTip
          label={t("infoLabel", { label: t("project.mergedState") })}
          content={`${t("project.mergedStateDetail", { tracker })} ${t("project.mergedStateInfo")}`}
        />
      }
      status={<SaveStatusText status={autoSave.status} />}
      wideControl
      control={
        <span {...stylex.props(styles.select)}>
          <Select
            aria-label={t("project.mergedState")}
            options={options}
            value={autoSave.value ?? KEEP_TICKET_STATE}
            onValueChange={(value) => autoSave.change(value === KEEP_TICKET_STATE ? null : value)}
          />
        </span>
      }
      message={
        bound.states.ok ? (
          <RevertedMessage error={autoSave.error} />
        ) : (
          <Text variant="meta" as="p" tone="problem">
            {t("project.statesFailed", { reason: reason(bound.states.error) })}
          </Text>
        )
      }
    />
  );
}

function RemoveRow({
  ws,
  bound,
  workspace,
  actions,
  onRemoved,
}: {
  ws: string;
  bound: BoundProject;
  workspace: WorkspaceSettings;
  actions: SettingsActions;
  onRemoved: () => void;
}) {
  const t = useTranslations("settings");
  const submit = useSubmit();
  const labelId = useId();
  const choice = workspace.trackerProjects
    .find((group) => group.connection.id === bound.connection.id)
    ?.projects.find((project) => project.id === bound.project.id);
  const mappings = choice?.mappings ?? (bound.mapping === null ? 0 : 1);
  const queued = choice?.queuedRuns ?? 0;
  return (
    <SettingsRow
      label={t("project.remove")}
      labelId={labelId}
      info={
        <InfoTip
          label={t("infoLabel", { label: t("project.remove") })}
          content={t("project.removeDetail")}
        />
      }
      message={<SubmitError state={submit.state} />}
      control={
        <Dialog
          trigger={
            <>
              <VisuallyHidden>
                {t("project.removeTrigger", { project: bound.project.name })}
              </VisuallyHidden>
              <span aria-hidden="true">{t("projects.remove")}</span>
            </>
          }
          triggerVariant="danger"
          title={t("projects.removeTitle", { project: bound.project.name })}
          description={
            <>
              {t("projects.removeBody", { mappings })}
              {queued === 0 ? null : <> {t("projects.removeQueued", { count: queued })}</>}
            </>
          }
          actions={
            <>
              <DialogClose>{t("projects.cancel")}</DialogClose>
              <DialogClose
                variant="danger"
                onClick={() =>
                  submit.run(
                    () =>
                      actions.removeProject({
                        ws,
                        connectionId: bound.connection.id,
                        projectId: bound.project.id,
                      }),
                    t("projects.removed", { project: bound.project.name }),
                    () => {
                      forgetKeptDraft(bound.connection.id, bound.project.id);
                      onRemoved();
                    },
                  )
                }
              >
                {t("projects.removeConfirm")}
              </DialogClose>
            </>
          }
        />
      }
    />
  );
}

const styles = stylex.create({
  progress: { display: "contents" },
  select: {
    display: "flex",
    width: { default: size.settingsControlWidth, [breakpoints.settingsRowStacked]: "100%" },
    minWidth: 0,
  },
});

export const ProjectDetailScreen = withSettingsEditors(ProjectDetailPage, PROJECT_EDITOR_SELECTOR);
