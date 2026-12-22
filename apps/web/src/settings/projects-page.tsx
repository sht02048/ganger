import * as stylex from "@stylexjs/stylex";
import {
  Button,
  InfoTip,
  SettingsGroup,
  SettingsLinkRow,
  SettingsRow,
  Expand,
  PlusIcon,
  SettingsEditorActions,
  SettingsSection,
} from "@ganger/ui";
import { breakpoints, size } from "@ganger/ui/tokens.stylex";
import { useEffect, useId, useState, type ReactNode } from "react";
import { useTranslations } from "use-intl";
import type {
  BoundProject,
  Choice,
  ConnectionLabel,
  SettingsPage,
  WorkspaceSettings,
} from "@ganger/app/settings/model";
import { useAgentName } from "../labels";
import { AutoAssignLabelPicker } from "./label-picker";
import { FreshProjectCandidates, type ReadProjects } from "./project-candidates";
import type { UnsavedGuard } from "./navigation-guard";
import { useInlineEdit } from "./row-state";
import { SettingsFrame, withSettingsEditors } from "./settings-frame";
import {
  FocusFirst,
  NoWorkspace,
  PROJECTS_HEADING_ID,
  actionLinkProps,
  autoLabelName,
  projectRowId,
  type RenderSettingsLink,
  type WorkspaceView,
} from "./settings-page";
import { SuccessToastContext, useSuccessToast, type SettingsActions } from "./settings-screen";

export interface ProjectsScreenProps {
  page: SettingsPage;
  workspaceView: WorkspaceView;
  actions: SettingsActions;
  onCreateWorkspace: (focusBack: HTMLElement | null) => void;
  renderLink: RenderSettingsLink;
  nav: ReactNode;
  renderGuard?: (guard: UnsavedGuard) => ReactNode;
  onAdded?: (connectionId: string, projectId: string) => void;
  readProjects?: ReadProjects;
}

export interface ConnectionProjectGroup {
  connection: Choice;
  label: ConnectionLabel | null;
  bound: ReadonlyArray<BoundProject>;
}

function skipToast(): void {}

export function projectGroups(workspace: WorkspaceSettings): ConnectionProjectGroup[] {
  const connections = new Map<string, Choice>();
  for (const bound of workspace.bound) connections.set(bound.connection.id, bound.connection);
  return [...connections.values()].map((connection) => ({
    connection,
    label: workspace.labels.find((entry) => entry.connection.id === connection.id) ?? null,
    bound: workspace.bound.filter((bound) => bound.connection.id === connection.id),
  }));
}

function ProjectsPage({
  page,
  workspaceView,
  actions,
  onCreateWorkspace,
  renderLink,
  nav,
  onAdded,
  readProjects,
}: ProjectsScreenProps) {
  const t = useTranslations("settings");
  const toast = useSuccessToast();
  const workspace = page.workspace;
  const add = useInlineEdit("projects-add");
  const [addSession, setAddSession] = useState(0);
  const openAdd = () => {
    setAddSession((session) => session + 1);
    add.show();
  };
  const [focusKey, setFocusKey] = useState<string | null>(null);
  useEffect(() => {
    if (focusKey === null) return;
    const link = document.getElementById(focusKey)?.querySelector<HTMLElement>("a");
    if (link === null || link === undefined) return;
    link.focus();
    setFocusKey(null);
  }, [focusKey, workspace]);
  const hasConnections = workspace !== null && workspace.trackerProjects.length > 0;
  return (
    <SettingsFrame title={t("pages.projects")} titleId={PROJECTS_HEADING_ID} nav={nav}>
      {workspace === null ? (
        <NoWorkspace view={workspaceView} onCreate={onCreateWorkspace} />
      ) : (
        <>
          <SettingsSection
            id="projects-add"
            title={t("projects.listTitle")}
            {...(hasConnections && !add.open
              ? {
                  actions: (
                    <Button ref={add.triggerRef} aria-expanded={false} onClick={openAdd}>
                      <PlusIcon />
                      {t("projects.open")}
                    </Button>
                  ),
                }
              : {})}
          >
            <Expand open={add.open}>
              <SettingsGroup>
                <SettingsRow
                  label={t("projects.candidates")}
                  info={
                    <InfoTip
                      label={t("infoLabel", { label: t("projects.candidates") })}
                      content={t("projects.info")}
                    />
                  }
                  expanded={
                    <FocusFirst onEscape={add.close}>
                      <SuccessToastContext value={onAdded === undefined ? toast : skipToast}>
                        <FreshProjectCandidates
                          session={addSession}
                          workspace={workspace}
                          actions={actions}
                          {...(readProjects === undefined ? {} : { readProjects })}
                          onAdded={(connectionId, projectId) => {
                            add.close();
                            if (onAdded === undefined)
                              setFocusKey(projectRowId(connectionId, projectId));
                            else onAdded(connectionId, projectId);
                          }}
                        />
                      </SuccessToastContext>
                      <SettingsEditorActions>
                        <Button onClick={add.close}>{t("close")}</Button>
                      </SettingsEditorActions>
                    </FocusFirst>
                  }
                />
              </SettingsGroup>
            </Expand>
            {workspace.bound.length === 0 && !add.open ? (
              <SettingsGroup>
                <SettingsRow
                  label={hasConnections ? t("projects.none") : t("projects.needConnection")}
                  control={
                    hasConnections
                      ? undefined
                      : renderLink(
                          { kind: "page", page: "connections" },
                          { ...actionLinkProps, children: t("projects.toConnections") },
                        )
                  }
                />
              </SettingsGroup>
            ) : null}
          </SettingsSection>
          {projectGroups(workspace).map((group) => (
            <ConnectionGroup
              key={group.connection.id}
              group={group}
              page={page}
              workspace={workspace}
              actions={actions}
              renderLink={renderLink}
            />
          ))}
        </>
      )}
    </SettingsFrame>
  );
}

function ConnectionGroup({
  group,
  page,
  workspace,
  actions,
  renderLink,
}: {
  group: ConnectionProjectGroup;
  page: SettingsPage;
  workspace: WorkspaceSettings;
  actions: SettingsActions;
  renderLink: RenderSettingsLink;
}) {
  const t = useTranslations("settings");
  const id = `projects-${group.connection.id}`;
  return (
    <SettingsSection
      id={id}
      title={t("projects.groupTitle", { connection: group.connection.name })}
    >
      <SettingsGroup>
        {group.label === null ? null : (
          <AutoAssignLabelRow
            ws={workspace.general.id}
            label={group.label}
            workspace={workspace}
            actions={actions}
          />
        )}
        {group.bound.map((bound) => (
          <ProjectLinkRow
            key={`${bound.connection.id}/${bound.project.id}`}
            bound={bound}
            page={page}
            renderLink={renderLink}
          />
        ))}
      </SettingsGroup>
    </SettingsSection>
  );
}

function AutoAssignLabelRow({
  ws,
  label,
  workspace,
  actions,
}: {
  ws: string;
  label: ConnectionLabel;
  workspace: WorkspaceSettings;
  actions: SettingsActions;
}) {
  const t = useTranslations("settings");
  const labelId = useId();
  const name = t("projects.autoLabel");
  return (
    <AutoAssignLabelPicker
      ws={ws}
      label={label}
      actions={actions}
      selectLabel={t("projects.autoLabelSelect", { connection: label.connection.name })}
      showReload={false}
      confirmChange
      layout={({ picker, status }) => (
        <SettingsRow
          label={name}
          labelId={labelId}
          info={
            <InfoTip
              label={t("infoLabel", { label: name })}
              content={t("projects.autoLabelInfo")}
            />
          }
          {...(autoLabelName(workspace, label.connection.id) === null
            ? { detail: t("projects.autoLabelNone") }
            : {})}
          wideControl
          status={status}
          control={<span {...stylex.props(styles.select)}>{picker}</span>}
        />
      )}
    />
  );
}

function ProjectLinkRow({
  bound,
  page,
  renderLink,
}: {
  bound: BoundProject;
  page: SettingsPage;
  renderLink: RenderSettingsLink;
}) {
  const t = useTranslations("settings.projects");
  const agentName = useAgentName();
  const mapping = bound.mapping;
  const repo = mapping === null ? null : repoSummary(mapping.repos, page, t);
  return (
    <SettingsLinkRow
      id={projectRowId(bound.connection.id, bound.project.id)}
      label={bound.project.name}
      detail={
        mapping === null || repo === null
          ? t("noRepo")
          : t("repoAgent", { repo, agent: agentName(mapping.agent) })
      }
      detailTone={mapping === null || repo === null ? "problem" : "default"}
      render={(props) =>
        renderLink(
          { kind: "project", connectionId: bound.connection.id, projectId: bound.project.id },
          props,
        )
      }
    />
  );
}

function repoSummary(
  repos: ReadonlyArray<{ id: string; isDefault: boolean }>,
  page: SettingsPage,
  t: ReturnType<typeof useTranslations<"settings.projects">>,
): string | null {
  const main = repos.find((r) => r.isDefault) ?? repos[0];
  if (main === undefined) return null;
  const name = page.runnerProjects.find((p) => p.id === main.id)?.name ?? main.id;
  return repos.length > 1 ? t("repoMore", { repo: name, count: repos.length - 1 }) : name;
}

const styles = stylex.create({
  select: {
    display: "flex",
    width: { default: size.settingsControlWidth, [breakpoints.settingsRowStacked]: "100%" },
    minWidth: 0,
  },
});

export const ProjectsScreen = withSettingsEditors(ProjectsPage);
