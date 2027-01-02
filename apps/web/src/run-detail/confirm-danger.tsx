import { Dialog, DialogClose, Text } from "@ganger/ui";
import type { RunKind, RunState } from "@ganger/core";
import { useState } from "react";
import { useTranslations } from "use-intl";

export function stopsTeam(kind: RunKind | undefined, state: RunState): boolean {
  return kind === "swarm" && state !== "queued";
}

export function ConfirmDanger({
  messages,
  body,
  pending = false,
  size = "normal",
  onConfirm,
  focusAfter,
}: {
  messages: "run.cancel" | "run.stop" | "run.removeWorktree";
  body?: string;
  pending?: boolean;
  size?: "normal" | "compact" | "block";
  onConfirm: () => Promise<void>;
  focusAfter: () => void;
}) {
  const t = useTranslations(messages);
  const [failed, setFailed] = useState(false);
  const [sending, setSending] = useState(false);
  return (
    <>
      <Dialog
        trigger={t("trigger")}
        triggerVariant="danger"
        triggerCompact={size === "compact"}
        triggerBlock={size === "block"}
        triggerBusy={{ active: sending || pending, label: t("sending") }}
        title={t("title")}
        description={body ?? t("body")}
        actions={
          <>
            <DialogClose>{t("dismiss")}</DialogClose>
            <DialogClose
              variant="danger"
              onClick={() => {
                if (sending || pending) return;
                setFailed(false);
                setSending(true);
                onConfirm()
                  .then(focusAfter, () => setFailed(true))
                  .finally(() => setSending(false));
              }}
            >
              {t("confirm")}
            </DialogClose>
          </>
        }
      />
      {failed ? <ActionFailed /> : null}
    </>
  );
}

export function ActionFailed() {
  const t = useTranslations("run");
  return (
    <Text variant="ui" as="p" tone="problem" role="alert">
      {t("actionFailed")}
    </Text>
  );
}
