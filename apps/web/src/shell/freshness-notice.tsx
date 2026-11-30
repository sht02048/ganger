import { Button, FrameNotice, Tooltip, VisuallyHidden } from "@ganger/ui";
import { useEffect, useState } from "react";
import { useTranslations } from "use-intl";
import { useFreshness } from "../change-events/subscription";
import { useTime } from "../format/time";

export const LAST_READ_TICK_MS = 15_000;

function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), LAST_READ_TICK_MS);
    return () => clearInterval(timer);
  }, [active]);
  return now;
}

export interface FramePending {
  active: boolean;
  label: "navigationPending" | "freshness.refreshing";
}

export function framePending(navigationPending: boolean, refreshing: boolean): FramePending {
  if (navigationPending) return { active: true, label: "navigationPending" };
  return refreshing
    ? { active: true, label: "freshness.refreshing" }
    : { active: false, label: "navigationPending" };
}

export function FreshnessNotice() {
  const { status, wake } = useFreshness();
  const t = useTranslations("shell.freshness");
  const { ago } = useTime();
  const down = status.connection === "down";
  const now = useNow(down);
  if (!down) return null;
  const agoMs = Math.max(0, now - status.lastReadAt);
  return (
    <FrameNotice
      message={status.reason === "server-error" ? t("serverError") : t("unreachable")}
      aside={
        <Tooltip content={t("lastRead")}>
          <span data-last-read>
            <VisuallyHidden>{`${t("lastRead")} `}</VisuallyHidden>
            {ago(new Date(status.lastReadAt), agoMs)}
          </span>
        </Tooltip>
      }
      action={
        <Button compact onClick={wake}>
          {t("readAgain")}
        </Button>
      }
    />
  );
}
