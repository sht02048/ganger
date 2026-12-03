import { Menu, MenuRadio, MenuRadioOption, SegmentedTabs } from "@ganger/ui";
import type { ReactNode } from "react";
import { useTranslations } from "use-intl";
import type { WorkspaceSummary } from "@ganger/app/shell/model";

export const WORKSPACE_TABS_MAX = 4;

export interface WorkspacePick {
  workspaces: ReadonlyArray<WorkspaceSummary>;
  workspaceId: string;
  todo: Readonly<Record<string, number>>;
  onPick: (workspaceId: string) => void;
}

export function WorkspacePicker({ workspaces, workspaceId, todo, onPick }: WorkspacePick) {
  const t = useTranslations("shell.workspace");
  if (workspaces.length > WORKSPACE_TABS_MAX) {
    const name = workspaces.find((w) => w.id === workspaceId)?.name ?? "";
    return (
      <Menu label={t("pickCurrent", { name })} trigger={name}>
        <MenuRadio value={workspaceId} onValueChange={onPick}>
          {workspaces.map((w) => (
            <MenuRadioOption key={w.id} value={w.id}>
              {w.name}
            </MenuRadioOption>
          ))}
        </MenuRadio>
      </Menu>
    );
  }
  return (
    <SegmentedTabs<string>
      value={workspaceId}
      onValueChange={onPick}
      label={t("pick")}
      items={workspaces.map((w) => {
        const count = todo[w.id] ?? 0;
        return { value: w.id, label: w.name, ...(count > 0 ? { count, attention: true } : {}) };
      })}
    />
  );
}

export function workspacePickerHeader(pick: WorkspacePick | undefined): { beside?: ReactNode } {
  if (pick === undefined || pick.workspaces.length < 2) return {};
  return { beside: <WorkspacePicker {...pick} /> };
}
