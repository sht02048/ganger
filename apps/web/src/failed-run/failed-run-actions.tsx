import * as stylex from "@stylexjs/stylex";
import {
  Actions,
  Button,
  DefinitionItem,
  DefinitionList,
  Dialog,
  DialogClose,
  Field,
  Text,
  Textarea,
} from "@ganger/ui";
import type { ButtonVariant } from "@ganger/ui";
import { useEffect, useId, useRef, useState } from "react";
import type { FocusEvent, ReactNode } from "react";
import { useTranslations } from "use-intl";
import { CONTINUE_MESSAGE_MAX_LENGTH } from "@ganger/core";
import type { ContinueOffer } from "@ganger/app/run-detail/model";
import type { AssignInput, AssignResult } from "@ganger/app/tickets/assign";
import type { RetryOption } from "@ganger/app/tickets/model";
import { space } from "@ganger/ui/tokens.stylex";
import { AssignDialog } from "../tickets/assign-dialog";

export type FailedRunPrimary = "continue" | "retry" | null;

export function failedRunPrimary(
  offer: ContinueOffer | null,
  retry: RetryOption,
): FailedRunPrimary {
  if (offer?.agent === "gone") return "continue";
  if (retry.kind !== "blocked") return "retry";
  return null;
}

export interface FailedRunActionsProps {
  offer: ContinueOffer | null;
  retry: RetryOption;
  onContinue: (message: string) => Promise<void>;
  onAssign: (input: AssignInput) => Promise<AssignResult>;
  focusFallback: () => void;
  leading?: ReactNode;
  continueBlockedId?: string;
  secondaryOnly?: boolean;
}

export function FailedRunActions({
  offer,
  retry,
  onContinue,
  onAssign,
  focusFallback,
  leading,
  continueBlockedId,
  secondaryOnly = false,
}: FailedRunActionsProps) {
  const t = useTranslations("run.failedRun");
  const continueText = useTranslations("run.continue");
  const ownBlockedId = useId();
  const lastFocused = useRef<Element | null>(null);
  const fallback = useRef(focusFallback);
  fallback.current = focusFallback;
  useEffect(() => {
    if (focusWasRemoved(lastFocused.current)) {
      lastFocused.current = null;
      fallback.current();
    }
  });
  useEffect(
    () => () => {
      const focused = lastFocused.current;
      requestAnimationFrame(() => {
        if (focusWasRemoved(focused)) fallback.current();
      });
    },
    [],
  );
  const order = failedRunPrimary(offer, retry);
  const primary = secondaryOnly ? null : order;
  const blockedId = continueBlockedId ?? ownBlockedId;
  const continueNode =
    offer === null ? null : offer.agent === "gone" ? (
      <ContinueRun
        key="continue"
        offer={offer}
        triggerVariant={primary === "continue" ? "primary" : "secondary"}
        onContinue={onContinue}
      />
    ) : (
      <Button key="continue" aria-disabled aria-describedby={blockedId}>
        {continueText("trigger")}
      </Button>
    );
  const retryVariant: ButtonVariant = primary === "retry" ? "primary" : "secondary";
  const retryNode =
    retry.kind === "ready" ? (
      <AssignDialog
        key="retry"
        ticket={retry.ticket}
        defaults={retry.defaults}
        runners={retry.runners}
        agents={retry.agents}
        triggerLabel={t("retry")}
        triggerVariant={retryVariant}
        onAssign={onAssign}
        onAssigned={() => {}}
      />
    ) : retry.kind === "loading" ? (
      <Button key="retry" variant={retryVariant} busy={{ active: true, label: t("retry") }}>
        {t("retry")}
      </Button>
    ) : null;
  return (
    <div
      data-failed-run-actions=""
      onFocus={(event: FocusEvent<HTMLDivElement>) => {
        lastFocused.current = event.target;
      }}
      {...stylex.props(styles.group)}
    >
      <Actions placement="end">
        {leading}
        {order === "continue" ? retryNode : continueNode}
        {order === "continue" ? continueNode : retryNode}
      </Actions>
      {retry.kind === "blocked" ? (
        <Text variant="ui" as="p" tone="muted">
          {t(`blocked.${retry.reason}`)}
        </Text>
      ) : null}
      {offer === null || offer.agent === "gone" || continueBlockedId !== undefined ? null : (
        <Text variant="ui" as="p" tone="muted" id={ownBlockedId}>
          {continueText(`blocked.${offer.agent}`)}
        </Text>
      )}
    </div>
  );
}

function focusWasRemoved(focused: Element | null): boolean {
  if (focused === null || focused.isConnected) return false;
  const active = document.activeElement;
  return active === null || active === document.body;
}

export function ContinueRun({
  offer,
  triggerVariant,
  onContinue,
}: {
  offer: ContinueOffer;
  triggerVariant: ButtonVariant;
  onContinue: (message: string) => Promise<void>;
}) {
  const t = useTranslations("run.continue");
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "failed">("idle");
  const [invalid, setInvalid] = useState<string | null>(null);
  const sending = state === "sending";
  const submit = (): void => {
    if (sending) return;
    const text = message.trim();
    const length = Array.from(text).length;
    if (length === 0) {
      setInvalid(t("messageRequired"));
      return;
    }
    if (length > CONTINUE_MESSAGE_MAX_LENGTH) {
      setInvalid(t("messageTooLong", { max: CONTINUE_MESSAGE_MAX_LENGTH, count: length }));
      return;
    }
    setInvalid(null);
    setState("sending");
    onContinue(text).then(
      () => {
        setState("idle");
        setMessage("");
        setOpen(false);
      },
      () => setState("failed"),
    );
  };
  const sends = [
    ...(offer.hasReport ? [t("sendsReport", { source: offer.sourceNumber })] : []),
    ...(offer.hasWorkspaceBrief ? [t("sendsBrief")] : []),
    t("sendsProtocol"),
  ];
  return (
    <Dialog
      trigger={t("trigger")}
      triggerVariant={triggerVariant}
      title={t("title")}
      open={open}
      onOpenChange={(next) => {
        if (sending) return;
        setOpen(next);
        if (!next) {
          setInvalid(null);
          setState("idle");
        }
      }}
      scrollBody
      status={
        state === "failed" ? (
          <Text variant="ui" as="p" tone="problem" role="alert">
            {t("failed")}
          </Text>
        ) : undefined
      }
      actions={
        <>
          <DialogClose>{t("dismiss")}</DialogClose>
          <Button
            variant="primary"
            busy={{ active: sending, label: t("sending") }}
            onClick={submit}
          >
            {t("confirm")}
          </Button>
        </>
      }
    >
      <DefinitionList>
        <DefinitionItem label={t("where")}>
          {t(`place.${offer.place}`, { runner: offer.runnerName ?? t("noRunner") })}
        </DefinitionItem>
        <DefinitionItem label={t("newRun")}>
          {t("newRunValue", {
            next: offer.nextNumber,
            source: offer.sourceNumber,
            digit: offer.sourceNumber % 10,
          })}
        </DefinitionItem>
        <DefinitionItem label={t("sendsLabel")}>{sends.join(" · ")}</DefinitionItem>
      </DefinitionList>
      {offer.place === "recreated" ? (
        <Text variant="meta" as="p">
          {t("branchGoneNote")}
        </Text>
      ) : null}
      <Field label={t("messageLabel")} {...(invalid === null ? {} : { error: invalid })}>
        <Textarea name="continue-message" rows={4} value={message} onValueChange={setMessage} />
      </Field>
    </Dialog>
  );
}

const styles = stylex.create({
  group: { display: "flex", flexDirection: "column", alignItems: "stretch", gap: space.s2 },
});
