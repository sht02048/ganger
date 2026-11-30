import * as stylex from "@stylexjs/stylex";
import {
  Button,
  Input,
  SettingsFieldRow,
  Text,
  VisuallyHidden,
  type SettingsDetailTone,
} from "@ganger/ui";
import { size, space } from "@ganger/ui/tokens.stylex";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useTranslations } from "use-intl";
import { EditorBlockedNotice, useEditorBlocked, useInlineEdit, type InlineEdit } from "./row-state";
import {
  passwordManagerIgnoredSecretProps,
  useReason,
  useReportUnsaved,
  type ActionResult,
} from "./settings-screen";

export const SAVED_STATUS_MS = 2000;

export type EditableInput =
  | { kind: "text"; mono?: boolean; placeholder?: string; type?: "text" | "url" }
  | { kind: "number"; unit: string }
  | { kind: "secret"; placeholder?: string };

export interface EditableRowProps {
  editId: string;
  id?: string;
  label: string;
  info?: ReactNode;
  value: ReactNode;
  valueMono?: boolean;
  valueTone?: SettingsDetailTone;
  action?: string;
  input: EditableInput;
  initial?: string;
  hint?: ReactNode;
  pending?: "checking" | "saving";
  validate?: (value: string) => string | null;
  describeError?: (reason: string) => string | null;
  save: (value: string) => Promise<ActionResult>;
  onSaved?: () => void;
}

export function EditableRow(props: EditableRowProps) {
  const edit = useInlineEdit(props.editId);
  const saved = useSavedStatus();
  return edit.open ? (
    <EditingRow
      {...props}
      edit={edit}
      onDone={() => {
        saved.show();
        props.onSaved?.();
      }}
    />
  ) : (
    <ClosedRow {...props} edit={edit} savedVisible={saved.visible} />
  );
}

export function useSavedStatus(): { visible: boolean; show: () => void } {
  const [shownAt, setShownAt] = useState<number | null>(null);
  useEffect(() => {
    if (shownAt === null) return undefined;
    const timer = setTimeout(() => setShownAt(null), SAVED_STATUS_MS);
    return () => clearTimeout(timer);
  }, [shownAt]);
  return { visible: shownAt !== null, show: () => setShownAt(Date.now()) };
}

function ClosedRow({
  id,
  label,
  info,
  value,
  valueMono = false,
  valueTone = "default",
  action,
  edit,
  savedVisible,
}: EditableRowProps & { edit: InlineEdit; savedVisible: boolean }) {
  const t = useTranslations("settings");
  const text = action ?? t("change");
  return (
    <SettingsFieldRow
      {...(id === undefined ? {} : { id })}
      label={label}
      info={info}
      value={value}
      valueMono={valueMono}
      valueTone={valueTone}
      status={savedVisible ? t("saved") : null}
      action={
        <Button
          ref={edit.triggerRef}
          variant="ghost"
          aria-label={t("changeLabel", { label, action: text })}
          aria-expanded={false}
          onClick={edit.show}
        >
          {text}
        </Button>
      }
    />
  );
}

function EditingRow({
  id,
  label,
  info,
  input,
  initial = "",
  hint,
  pending = "saving",
  validate,
  describeError,
  save,
  edit,
  onDone,
}: EditableRowProps & { edit: InlineEdit; onDone: () => void }) {
  const t = useTranslations("settings");
  const reason = useReason();
  const inputId = useId();
  const errorId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const blocked = useEditorBlocked();
  const stillOpen = useRef(true);
  useEffect(() => {
    stillOpen.current = true;
    return () => {
      stillOpen.current = false;
    };
  }, []);
  const close = () => {
    if (!sending) edit.close();
  };
  useReportUnsaved(value !== initial);
  useEffect(() => {
    inputRef.current?.focus();
  }, []);
  const pendingLabel = pending === "checking" ? t("connections.checking") : t("saving");
  const submit = () => {
    if (sending) return;
    const problem = validate?.(value) ?? null;
    setError(problem);
    if (problem !== null) {
      inputRef.current?.focus();
      return;
    }
    setSending(true);
    const settle = (result: ActionResult) => {
      if (!stillOpen.current) return;
      setSending(false);
      if (result.ok) {
        onDone();
        edit.close();
        return;
      }
      setError(describeError?.(result.reason) ?? reason(result.reason));
      inputRef.current?.focus();
    };
    save(value).then(settle, () => settle({ ok: false, reason: "unknown" }));
  };
  const field = (
    <Input
      ref={inputRef}
      id={inputId}
      name="value"
      value={value}
      onValueChange={(next) => {
        setValue(next);
        if (error !== null && validate !== undefined) setError(validate(next));
      }}
      invalid={error !== null}
      {...(error === null ? {} : { "aria-describedby": errorId })}
      {...inputProps(input)}
    />
  );
  return (
    <SettingsFieldRow
      {...(id === undefined ? {} : { id })}
      label={label}
      labelFor={inputId}
      info={info}
      field={
        input.kind === "number" ? (
          <span {...stylex.props(styles.number)}>
            <span {...stylex.props(styles.numberInput)}>{field}</span>
            <Text variant="ui" tone="strong">
              {input.unit}
            </Text>
          </span>
        ) : (
          field
        )
      }
      below={
        error === null && (hint === undefined || hint === null) && !blocked ? null : (
          <>
            {error === null ? null : (
              <Text variant="meta" as="p" tone="problem" role="alert" id={errorId}>
                {error}
              </Text>
            )}
            {hint === undefined || hint === null ? null : (
              <Text variant="meta" as="p">
                {hint}
              </Text>
            )}
            {blocked ? <EditorBlockedNotice /> : null}
          </>
        )
      }
      status={sending ? <VisuallyHidden>{pendingLabel}</VisuallyHidden> : null}
      action={
        <>
          <Button variant="ghost" disabled={sending} onClick={close}>
            {t("close")}
          </Button>
          <Button variant="primary" type="submit" busy={{ active: sending, label: pendingLabel }}>
            {t("save")}
          </Button>
        </>
      }
      onSubmit={submit}
      onEscape={close}
    />
  );
}

function inputProps(input: EditableInput) {
  switch (input.kind) {
    case "text":
      return {
        type: input.type ?? "text",
        autoComplete: "off",
        mono: input.mono ?? false,
        ...(input.placeholder === undefined ? {} : { placeholder: input.placeholder }),
      };
    case "number":
      return { inputMode: "numeric" as const, autoComplete: "off", mono: true };
    case "secret":
      return {
        ...passwordManagerIgnoredSecretProps,
        mono: true,
        ...(input.placeholder === undefined ? {} : { placeholder: input.placeholder }),
      };
  }
}

const styles = stylex.create({
  number: { display: "flex", alignItems: "center", gap: space.s2 },
  numberInput: { display: "flex", width: size.settingsNumberWidth },
});
