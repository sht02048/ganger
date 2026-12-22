import { SaveStatus, type SaveState } from "@ganger/ui";
import { useTranslations } from "use-intl";

export function SaveStatusText({ status, live = false }: { status: SaveState; live?: boolean }) {
  const t = useTranslations("settings.status");
  return (
    <SaveStatus
      state={status}
      live={live}
      labels={{ saving: t("saving"), saved: t("saved"), reverted: t("reverted") }}
    />
  );
}
