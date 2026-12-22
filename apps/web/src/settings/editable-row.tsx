import * as stylex from "@stylexjs/stylex";
import {
  Button,
  Input,
  SettingsFieldRow,
  Text,
  VisuallyHidden,
  type SaveState,
  type SettingsDetailTone,
} from "@ganger/ui";
import { size, space } from "@ganger/ui/tokens.stylex";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useTranslations } from "use-intl";
import { useInlineEdit } from "./row-state";
import { SaveStatusText } from "./save-status-text";
import {
  passwordManagerIgnoredSecretProps,
  useReason,
  useReportUnsaved,
  type ActionResult,
} from "./settings-screen";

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
  const {
    id,
    label,
    info,
    value: shown,
    valueMono = false,
    valueTone = "default",
    action,
    input,
    initial = "",
    hint,
    pending = "saving",
    validate,
    describeError,
    save,
    onSaved,
  } = props;
  const t = useTranslations("settings");
  const reason = useReason();
  const edit = useInlineEdit(props.editId);
  const inputId = useId();
  const errorId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<SaveState>("idle");
  const sending = status === "saving";
  const attempt = useRef(0);
  useEffect(() => {
    if (!edit.open) return;
    setValue(initial);
    setError(null);
    inputRef.current?.focus();
  }, [edit.open]);
  const close = () => {
    if (sending) return;
    attempt.current += 1;
    setError(null);
    edit.close();
  };
  const run = (next: string): Promise<boolean> => {
    const problem = validate?.(next) ?? null;
    setError(problem);
    if (problem !== null) {
      inputRef.current?.focus();
      return Promise.resolve(false);
    }
    attempt.current += 1;
    const mine = attempt.current;
    setStatus("saving");
    const settle = (result: ActionResult): boolean => {
      if (attempt.current !== mine) return result.ok;
      if (result.ok) {
        setStatus("saved");
        onSaved?.();
        edit.close();
        return true;
      }
      setStatus("idle");
      setError(describeError?.(result.reason) ?? reason(result.reason));
      inputRef.current?.focus();
      return false;
    };
    return save(next).then(settle, () => settle({ ok: false, reason: "unknown" }));
  };
  useReportUnsaved(edit.open && value !== initial, () => run(value), undefined, { label });
  const submit = () => {
    if (sending) return;
    void run(value);
  };
  const pendingLabel = pending === "checking" ? t("connections.checking") : t("saving");
  const text = action ?? t("change");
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
  const hasHint = hint !== undefined && hint !== null;
  return (
    <SettingsFieldRow
      {...(id === undefined ? {} : { id })}
      label={label}
      {...(edit.open ? { labelFor: inputId } : {})}
      info={info}
      value={shown}
      valueMono={valueMono}
      valueTone={valueTone}
      field={
        !edit.open ? null : input.kind === "number" ? (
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
        !edit.open || (error === null && !hasHint) ? null : (
          <>
            {error === null ? null : (
              <Text variant="meta" as="p" tone="problem" role="alert" id={errorId}>
                {error}
              </Text>
            )}
            {hasHint ? (
              <Text variant="meta" as="p">
                {hint}
              </Text>
            ) : null}
          </>
        )
      }
      status={
        sending ? (
          <VisuallyHidden>{pendingLabel}</VisuallyHidden>
        ) : (
          <SaveStatusText status={status} />
        )
      }
      action={
        edit.open ? (
          <>
            <Button disabled={sending} onClick={close}>
              {t("close")}
            </Button>
            <Button variant="primary" type="submit" busy={{ active: sending, label: pendingLabel }}>
              {t("save")}
            </Button>
          </>
        ) : (
          <Button
            ref={edit.triggerRef}
            variant="ghost"
            aria-label={t("changeLabel", { label, action: text })}
            aria-expanded={false}
            onClick={edit.show}
          >
            {text}
          </Button>
        )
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
