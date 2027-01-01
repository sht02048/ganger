import { InfoTip, SettingsGroup } from "@ganger/ui";
import type { ReactNode } from "react";
import { useTranslations } from "use-intl";
import { MAX_RUN_MINUTES } from "@ganger/app/settings/model";
import type { SettingsPage, WorkspaceSettings } from "@ganger/app/settings/model";
import type { UnsavedGuard } from "./navigation-guard";
import { EditableRow } from "./editable-row";
import { SettingsFrame, withSettingsEditors } from "./settings-frame";
import { ChangeButton, NoWorkspace, type WorkspaceView } from "./settings-page";
import type { SettingsActions } from "./settings-screen";
import { WorkspaceBriefRow } from "./workspace-brief";
import { WorkspaceSwarmSection } from "./workspace-swarm";

export interface WorkspacePageProps {
  page: SettingsPage;
  workspaceView: WorkspaceView;
  actions: SettingsActions;
  onCreateWorkspace: (focusBack: HTMLElement | null) => void;
  nav: ReactNode;
  renderGuard?: (guard: UnsavedGuard) => ReactNode;
}

function GeneralPage({ page, workspaceView, actions, onCreateWorkspace, nav }: WorkspacePageProps) {
  const t = useTranslations("settings");
  const workspace = page.workspace;
  return (
    <SettingsFrame title={t("pages.general")} nav={nav}>
      {workspace === null ? (
        <NoWorkspace view={workspaceView} onCreate={onCreateWorkspace} />
      ) : (
        <>
          <SettingsGroup>
            <WorkspaceNameRow workspace={workspace} actions={actions} />
            <MaxRunRow workspace={workspace} actions={actions} />
            <WorkspaceBriefRow
              workspace={workspace}
              actions={actions}
              changeButton={(edit, label) => <ChangeButton edit={edit} label={label} />}
            />
          </SettingsGroup>
          <WorkspaceSwarmSection
            ws={workspace.general.id}
            limits={workspace.general.swarmLimits}
            labels={workspace.labels}
            actions={actions}
          />
        </>
      )}
    </SettingsFrame>
  );
}

function WorkspaceNameRow({
  workspace,
  actions,
}: {
  workspace: WorkspaceSettings;
  actions: SettingsActions;
}) {
  const t = useTranslations("settings");
  const { general } = workspace;
  return (
    <EditableRow
      editId="workspace-name"
      label={t("workspace.name")}
      value={general.name}
      input={{ kind: "text" }}
      initial={general.name}
      validate={(value) => (value.trim() === "" ? t("workspace.nameInvalid") : null)}
      save={(value) =>
        actions.saveGeneral({
          ws: general.id,
          name: value.trim(),
          maxRunMinutes: general.maxRunMinutes,
        })
      }
    />
  );
}

export function parseMinutes(text: string): number | null {
  const trimmed = text.trim();
  if (!/^\d+$/u.test(trimmed)) return null;
  const minutes = Number(trimmed);
  return minutes >= 1 && minutes <= MAX_RUN_MINUTES ? minutes : null;
}

function MaxRunRow({
  workspace,
  actions,
}: {
  workspace: WorkspaceSettings;
  actions: SettingsActions;
}) {
  const t = useTranslations("settings");
  const { general } = workspace;
  const label = t("workspace.maxRun");
  return (
    <EditableRow
      editId="workspace-max-run"
      label={label}
      info={<InfoTip label={t("infoLabel", { label })} content={t("workspace.maxRunInfo")} />}
      value={t("workspace.maxRunValue", { minutes: general.maxRunMinutes })}
      input={{ kind: "number", unit: t("workspace.maxRunUnit") }}
      initial={String(general.maxRunMinutes)}
      validate={(value) => (parseMinutes(value) === null ? t("workspace.maxRunInvalid") : null)}
      save={(value) =>
        actions.saveGeneral({
          ws: general.id,
          name: general.name,
          maxRunMinutes: parseMinutes(value) ?? general.maxRunMinutes,
        })
      }
    />
  );
}

export const GeneralScreen = withSettingsEditors(GeneralPage);
