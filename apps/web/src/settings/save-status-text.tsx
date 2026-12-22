import { SaveStatus, type SaveState } from "@ganger/ui";
import { useTranslations } from "use-intl";

export function SaveStatusText({
  status,
  live = false,
  note = null,
  reserveWidth = false,
}: {
  status: SaveState;
  live?: boolean;
  note?: string | null;
  reserveWidth?: boolean;
}) {
  const t = useTranslations("settings.status");
  return (
    <SaveStatus
      state={status}
      live={live}
      note={note}
      reserveWidth={reserveWidth}
      labels={{ saving: t("saving"), saved: t("saved"), reverted: t("reverted") }}
    />
  );
}
