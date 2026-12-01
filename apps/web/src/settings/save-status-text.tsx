import { Text } from "@ganger/ui";
import { useTranslations } from "use-intl";
import type { SaveStatus } from "./synced-save";

export function SaveStatusText({ status }: { status: SaveStatus }) {
  const t = useTranslations("settings.mapping.status");
  return (
    <Text variant="meta" role="status" {...(status === "reverted" ? { tone: "problem" } : {})}>
      {status === "idle" ? null : t(status)}
    </Text>
  );
}
