import { Dialog, DialogClose, Text } from "@ganger/ui";
import { useState } from "react";
import { useTranslations } from "use-intl";

export function ConfirmDanger({
  messages,
  onConfirm,
  focusAfter,
}: {
  messages: "run.cancel" | "run.removeWorktree";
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
        triggerBusy={{ active: sending, label: t("sending") }}
        title={t("title")}
        description={t("body")}
        actions={
          <>
            <DialogClose>{t("dismiss")}</DialogClose>
            <DialogClose
              variant="danger"
              onClick={() => {
                if (sending) return;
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
