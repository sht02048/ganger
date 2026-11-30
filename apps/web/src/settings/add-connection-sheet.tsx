import * as stylex from "@stylexjs/stylex";
import {
  Button,
  InfoTip,
  Input,
  SettingsStep,
  SettingsSteps,
  Sheet,
  Text,
  showToast,
  type SettingsStepState,
} from "@ganger/ui";
import { space } from "@ganger/ui/tokens.stylex";
import { useEffect, useId, useRef, useState } from "react";
import { useTranslations } from "use-intl";
import type { TrackerKeyCheck } from "@ganger/app/settings/model";
import { LINEAR_API_KEY_URL } from "../onboarding/model";
import { ExternalLink, useCredentialReason } from "./credential-forms";
import {
  passwordManagerIgnoredSecretProps,
  useReason,
  useReportUnsaved,
  type SettingsActions,
} from "./settings-screen";

export const KEY_CHECK_DELAY_MS = 600;
const MIN_KEY_LENGTH = 8;

type KeyCheck =
  | { kind: "idle" }
  | { kind: "checking"; key: string }
  | { kind: "ok"; key: string; result: TrackerKeyCheck }
  | { kind: "failed"; key: string; reason: string };

export interface AddConnectionSheetProps {
  open: boolean;
  actions: SettingsActions;
  onClose: () => void;
  onSaved: (connectionId: string, openWebhook: boolean) => void;
  finalFocus: () => HTMLElement | null;
}

export function AddConnectionSheet({
  open,
  actions,
  onClose,
  onSaved,
  finalFocus,
}: AddConnectionSheetProps) {
  const t = useTranslations("settings.connections");
  const ts = useTranslations("settings");
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title={t("addLabel")}
      closeLabel={ts("close")}
      initialFocus='input[name="apiKey"]'
      finalFocus={finalFocus}
    >
      {open ? <AddConnectionForm actions={actions} onSaved={onSaved} /> : null}
    </Sheet>
  );
}

function useKeyCheck(apiKey: string, actions: SettingsActions): KeyCheck {
  const [check, setCheck] = useState<KeyCheck>({ kind: "idle" });
  const key = apiKey.trim();
  useEffect(() => {
    if (key.length < MIN_KEY_LENGTH) {
      setCheck({ kind: "idle" });
      return undefined;
    }
    let current = true;
    const timer = setTimeout(() => {
      setCheck({ kind: "checking", key });
      actions.checkTrackerKey({ apiKey: key }).then(
        (result) => {
          if (!current) return;
          setCheck(
            result.ok
              ? { kind: "ok", key, result: result.check }
              : { kind: "failed", key, reason: result.reason },
          );
        },
        () => {
          if (current) setCheck({ kind: "failed", key, reason: "unknown" });
        },
      );
    }, KEY_CHECK_DELAY_MS);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [key, actions]);
  return check;
}

function AddConnectionForm({
  actions,
  onSaved,
}: Pick<AddConnectionSheetProps, "actions" | "onSaved">) {
  const t = useTranslations("settings.connections");
  const ts = useTranslations("settings");
  const describe = useCredentialReason("tracker");
  const reason = useReason();
  const keyId = useId();
  const keyMessageId = useId();
  const nameId = useId();
  const nameMessageId = useId();
  const keyRef = useRef<HTMLInputElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const [apiKey, setApiKey] = useState("");
  const [name, setName] = useState("");
  const [nameFilled, setNameFilled] = useState(false);
  const [nameTouched, setNameTouched] = useState(false);
  const [keyError, setKeyError] = useState<string | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);
  const [saving, setSaving] = useState<"save" | "webhook" | null>(null);
  useReportUnsaved(apiKey !== "" || name !== "");
  const check = useKeyCheck(apiKey, actions);
  const checked = check.kind === "ok" && check.key === apiKey.trim() ? check : null;
  const workspaceName = checked?.result.organizationName ?? null;

  useEffect(() => {
    if (workspaceName === null || nameTouched) return;
    setName(workspaceName);
    setNameFilled(true);
  }, [workspaceName, nameTouched]);

  const save = (openWebhook: boolean) => {
    if (saving !== null) return;
    const key = apiKey.trim();
    const trimmedName = name.trim();
    const missingKey = key === "" ? ts("credentials.keyRequired") : null;
    const missingName = trimmedName === "" ? t("nameRequired") : null;
    setKeyError(missingKey);
    setNameError(missingName);
    if (missingKey !== null) {
      keyRef.current?.focus();
      return;
    }
    if (missingName !== null) {
      nameRef.current?.focus();
      return;
    }
    setSaving(openWebhook ? "webhook" : "save");
    const settle = (result: { ok: true; id?: string } | { ok: false; reason: string }) => {
      setSaving(null);
      if (result.ok) {
        showToast(t("added"));
        if (result.id !== undefined) onSaved(result.id, openWebhook);
        return;
      }
      setKeyError(describe(result.reason) ?? reason(result.reason));
      keyRef.current?.focus();
    };
    actions
      .saveConnection({ name: trimmedName, apiKey: key, webhookSecret: "" })
      .then(settle, () => settle({ ok: false, reason: "unknown" }));
  };

  const keyState: SettingsStepState = checked === null ? "current" : "done";
  const laterState: SettingsStepState = checked === null ? "open" : "current";
  const stateLabel = (state: SettingsStepState) => ts(`webhook.stepState.${state}`);
  const keyStatus =
    keyError ??
    (check.kind === "failed" && check.key === apiKey.trim()
      ? (describe(check.reason) ?? reason(check.reason))
      : null);
  return (
    <form
      noValidate
      {...stylex.props(styles.form)}
      onSubmit={(event) => {
        event.preventDefault();
        save(false);
      }}
    >
      <SettingsSteps label={t("addSteps")}>
        <SettingsStep
          number={1}
          state={keyState}
          stateLabel={stateLabel(keyState)}
          label={
            <label htmlFor={keyId} {...stylex.props(styles.label)}>
              {t("stepKey")}
            </label>
          }
          info={
            <InfoTip label={ts("infoLabel", { label: t("keyInfoLabel") })} content={t("keyInfo")} />
          }
          {...(checked === null
            ? {}
            : { detail: t("keyValueNoDate", { last4: checked.key.slice(-4) }), detailMono: true })}
          control={
            <ExternalLink href={LINEAR_API_KEY_URL}>{ts("credentials.keyGuideLink")}</ExternalLink>
          }
        >
          <Input
            ref={keyRef}
            id={keyId}
            name="apiKey"
            value={apiKey}
            onValueChange={(value) => {
              setApiKey(value);
              setKeyError(null);
            }}
            invalid={keyStatus !== null}
            aria-describedby={keyMessageId}
            placeholder={ts("credentials.keyPlaceholder")}
            mono
            {...passwordManagerIgnoredSecretProps}
          />
          <span id={keyMessageId} {...stylex.props(styles.message)}>
            {keyStatus !== null ? (
              <Text variant="meta" as="p" tone="problem" role="alert">
                {keyStatus}
              </Text>
            ) : (
              <Text variant="meta" as="p" role="status">
                {check.kind === "checking" && check.key === apiKey.trim()
                  ? t("keyChecking")
                  : checked === null
                    ? null
                    : checkedSentence(t, checked.result)}
              </Text>
            )}
          </span>
        </SettingsStep>
        <SettingsStep
          number={2}
          state={laterState}
          stateLabel={stateLabel(laterState)}
          label={
            <label htmlFor={nameId} {...stylex.props(styles.label)}>
              {t("stepName")}
            </label>
          }
        >
          <Input
            ref={nameRef}
            id={nameId}
            name="name"
            value={name}
            onValueChange={(value) => {
              setName(value);
              setNameTouched(true);
              setNameFilled(false);
              setNameError(null);
            }}
            invalid={nameError !== null}
            aria-describedby={nameMessageId}
            placeholder={t("namePlaceholder")}
            autoComplete="off"
          />
          <span id={nameMessageId}>
            {nameError !== null ? (
              <Text variant="meta" as="p" tone="problem" role="alert">
                {nameError}
              </Text>
            ) : (
              <Text variant="meta" as="p">
                {nameFilled ? t("nameFilled") : t("nameDescription")}
              </Text>
            )}
          </span>
        </SettingsStep>
        <SettingsStep
          number={3}
          state="open"
          stateLabel={stateLabel("open")}
          label={t("stepWebhook")}
          detail={t("stepWebhookLater")}
        >
          <Text variant="meta" as="p">
            {t("stepWebhookDetail")}
          </Text>
        </SettingsStep>
      </SettingsSteps>
      <div {...stylex.props(styles.actions)}>
        <Button type="submit" busy={{ active: saving === "save", label: t("checking") }}>
          {ts("save")}
        </Button>
        <Button
          variant="primary"
          busy={{ active: saving === "webhook", label: t("checking") }}
          onClick={() => save(true)}
        >
          {t("saveAndWebhook")}
        </Button>
      </div>
    </form>
  );
}

function checkedSentence(
  t: ReturnType<typeof useTranslations<"settings.connections">>,
  result: TrackerKeyCheck,
): string {
  if (result.organizationName === null) return t("keyCheckedNoName");
  if (result.userName === null) {
    return t("keyCheckedNoUser", { workspace: result.organizationName });
  }
  return t("keyChecked", { workspace: result.organizationName, user: result.userName });
}

const styles = stylex.create({
  form: { display: "flex", flexDirection: "column", gap: space.s5 },
  label: { cursor: "pointer" },
  message: { display: "flex", flexDirection: "column", gap: space.s1 },
  actions: { display: "flex", flexWrap: "wrap", justifyContent: "flex-end", gap: space.s2 },
});
