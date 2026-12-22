import { Button, Dialog, Text, type SaveState } from "@ganger/ui";
import {
  createContext,
  use,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useTranslations } from "use-intl";
import {
  ROW_EDITOR_SELECTOR,
  blockedEditorField,
  registerUnsavedEditsHolder,
} from "./blocked-editor";
import type { UnsavedGuard } from "./navigation-guard";
import { endsWithFinalConsonant } from "../home/particle";
import {
  ReportUnsavedContext,
  useReason,
  useSuccessToast,
  type ActionResult,
  type UnsavedBlock,
  type UnsavedHandlers,
} from "./settings-screen";

export interface AutoSave<T> {
  value: T;
  status: SaveState;
  error: string | null;
  change: (value: T) => void;
}

export function useAutoSave<T>(saved: T, save: (value: T) => Promise<ActionResult>): AutoSave<T> {
  const [pending, setPending] = useState<{ value: T } | null>(null);
  const [status, setStatus] = useState<SaveState>("idle");
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(0);
  const change = useCallback(
    (value: T) => {
      const attempt = latest.current + 1;
      latest.current = attempt;
      setPending({ value });
      setStatus("saving");
      setError(null);
      const settle = (result: ActionResult) => {
        if (latest.current !== attempt) return;
        setPending(null);
        if (result.ok) {
          setStatus("saved");
        } else {
          setStatus("reverted");
          setError(result.reason);
        }
      };
      save(value).then(settle, () => settle({ ok: false, reason: "unknown" }));
    },
    [save],
  );
  return { value: pending === null ? saved : pending.value, status, error, change };
}

export function useRevertedText(): (error: string) => string {
  const t = useTranslations("settings");
  const reason = useReason();
  return (error) => {
    const known = reason(error);
    return known === t("failed") ? t("revertedRetry") : t("revertedReason", { reason: known });
  };
}

export function RevertedMessage({ error }: { error: string | null }) {
  const reverted = useRevertedText();
  if (error === null) return null;
  return (
    <Text variant="meta" as="p" tone="problem" role="alert">
      {reverted(error)}
    </Text>
  );
}

export function useRowSaved(): { status: SaveState; show: () => void } {
  const [count, setCount] = useState(0);
  const [status, setStatus] = useState<SaveState>("idle");
  useEffect(() => {
    if (count > 0) setStatus("saved");
  }, [count]);
  return {
    status,
    show: () => {
      setStatus("idle");
      setCount((n) => n + 1);
    },
  };
}

interface EditorSlot {
  openId: string | null;
  open: (id: string) => void;
  closeAll: () => void;
}

const EditorContext = createContext<EditorSlot>({
  openId: null,
  open: () => {},
  closeAll: () => {},
});

export function showBlockedEditor(selector: string): void {
  document.querySelector(selector)?.scrollIntoView({ block: "nearest" });
  blockedEditorField(selector)?.focus({ preventScroll: true });
}

export function useUnsavedHold(blockedSelector: string) {
  const dirty = useRef(new Set<string>());
  const warned = useRef(false);
  const [blocked, setBlocked] = useState(false);
  const report = useCallback((formId: string, unsaved: boolean) => {
    if (unsaved) dirty.current.add(formId);
    else dirty.current.delete(formId);
    if (dirty.current.size === 0) {
      warned.current = false;
      setBlocked(false);
    }
  }, []);
  const warn = useCallback(() => {
    warned.current = true;
    setBlocked(true);
    showBlockedEditor(blockedSelector);
  }, [blockedSelector]);
  const guard = useMemo(
    (): UnsavedGuard => ({
      hold: () => {
        if (dirty.current.size === 0) return false;
        if (warned.current) return false;
        warn();
        return true;
      },
    }),
    [warn],
  );
  useEffect(
    () =>
      registerUnsavedEditsHolder({
        warnIfUnsaved: () => {
          if (dirty.current.size === 0) return false;
          warn();
          return true;
        },
      }),
    [warn],
  );
  return { blocked, report, guard };
}

export type LeaveChoice = "save" | "discard" | "keep";

interface LeaveQuestion {
  answer: (choice: LeaveChoice) => void;
  blocked: UnsavedBlock | null;
  subject: LeaveSubject;
}

export type LeaveSubject = { kind: "one"; label: string | null } | { kind: "many"; count: number };

function subjectOf(handlers: ReadonlyArray<UnsavedHandlers>): LeaveSubject {
  return handlers.length > 1
    ? { kind: "many", count: handlers.length }
    : { kind: "one", label: savedLabelOf(handlers) };
}

function savedLabelOf(handlers: ReadonlyArray<UnsavedHandlers>): string | null {
  const [only] = handlers;
  return handlers.length === 1 ? (only?.label?.() ?? null) : null;
}

function blockOf(handlers: Iterable<UnsavedHandlers>): UnsavedBlock | null {
  for (const each of handlers) {
    const blocked = each.blocked?.() ?? null;
    if (blocked !== null) return blocked;
  }
  return null;
}

function showBlockedField(blocked: UnsavedBlock): void {
  const field = blocked.field();
  field?.scrollIntoView({ block: "nearest" });
  field?.focus({ preventScroll: true });
}

function useLeaveConfirm(blockedSelector: string) {
  const t = useTranslations("settings");
  const toast = useSuccessToast();
  const dirty = useRef(new Map<string, UnsavedHandlers>());
  const [asking, setAsking] = useState<LeaveQuestion | null>(null);
  const [saving, setSaving] = useState(false);
  const lastChoice = useRef<LeaveChoice | null>(null);
  const lastBlocked = useRef<UnsavedBlock | null>(null);
  const report = useCallback((formId: string, unsaved: boolean, handlers?: UnsavedHandlers) => {
    if (unsaved) dirty.current.set(formId, handlers ?? {});
    else dirty.current.delete(formId);
  }, []);
  const saveAll = useCallback(async (): Promise<boolean> => {
    const saves = [...dirty.current.values()].map((handlers) => handlers.save ?? null);
    if (saves.some((save) => save === null)) {
      document.querySelector(blockedSelector)?.querySelector("form")?.requestSubmit();
      return false;
    }
    setSaving(true);
    try {
      const results = await Promise.all(
        saves.map((save) => (save === null ? Promise.resolve(false) : save())),
      );
      return results.every(Boolean);
    } catch {
      return false;
    } finally {
      setSaving(false);
    }
  }, [blockedSelector]);
  const decide = useCallback(async (): Promise<boolean> => {
    if (dirty.current.size === 0) return true;
    const blocked = blockOf(dirty.current.values());
    lastBlocked.current = blocked;
    const subject = subjectOf([...dirty.current.values()]);
    const choice = await new Promise<LeaveChoice>((resolve) =>
      setAsking({ answer: resolve, blocked, subject }),
    );
    switch (choice) {
      case "discard":
        setAsking(null);
        for (const handlers of dirty.current.values()) handlers.discard?.();
        dirty.current.clear();
        return true;
      case "keep":
        setAsking(null);
        if (blocked === null) showBlockedEditor(blockedSelector);
        else showBlockedField(blocked);
        return false;
      case "save": {
        if (blocked !== null) {
          setAsking(null);
          showBlockedField(blocked);
          return false;
        }
        const label = savedLabelOf([...dirty.current.values()]);
        const saved = await saveAll();
        setAsking(null);
        if (saved) {
          dirty.current.clear();
          toast(
            label === null
              ? t("saved")
              : t("leave.saved", {
                  label,
                  final: endsWithFinalConsonant(label) ? "yes" : "no",
                }),
          );
        } else showBlockedEditor(blockedSelector);
        return saved;
      }
    }
  }, [blockedSelector, saveAll, t, toast]);
  const choose = useCallback(
    (choice: LeaveChoice) => {
      lastChoice.current = choice;
      asking?.answer(choice);
    },
    [asking],
  );
  const hasUnsaved = useCallback(() => dirty.current.size > 0, []);
  const finalFocus = useCallback(() => {
    if (lastChoice.current === "discard") return null;
    const blocked = lastBlocked.current;
    return blocked === null ? blockedEditorField(blockedSelector) : blocked.field();
  }, [blockedSelector]);
  return {
    report,
    decide,
    choose,
    asking: asking !== null,
    blockedReason: asking?.blocked?.reason ?? null,
    subject: asking?.subject ?? null,
    saving,
    hasUnsaved,
    finalFocus,
  };
}

function useLeaveBody(): (blockedReason: string | null, subject: LeaveSubject | null) => string {
  const t = useTranslations("settings.leave");
  return (blockedReason, subject) => {
    if (blockedReason !== null) return t("blockedBody", { reason: blockedReason });
    if (subject?.kind === "many") return t("bodyMany", { count: String(subject.count) });
    const label = subject?.label ?? null;
    return label === null
      ? t("body")
      : t("bodyNamed", { label, final: endsWithFinalConsonant(label) ? "yes" : "no" });
  };
}

export function LeaveConfirmDialog({
  open,
  saving,
  blockedReason = null,
  subject = null,
  onChoose,
  finalFocus,
}: {
  open: boolean;
  saving: boolean;
  blockedReason?: string | null;
  subject?: LeaveSubject | null;
  onChoose: (choice: LeaveChoice) => void;
  finalFocus?: () => HTMLElement | null;
}) {
  const t = useTranslations("settings.leave");
  const body = useLeaveBody();
  return (
    <Dialog
      open={open}
      {...(finalFocus === undefined ? {} : { finalFocus })}
      onOpenChange={(next) => {
        if (!next) onChoose("keep");
      }}
      title={t("title")}
      description={body(blockedReason, subject)}
      actions={
        <>
          <Button onClick={() => onChoose("keep")}>{t("keep")}</Button>
          <Button variant="danger" onClick={() => onChoose("discard")}>
            {t("discard")}
          </Button>
          {blockedReason === null ? (
            <Button
              variant="primary"
              busy={{ active: saving, label: t("saving") }}
              onClick={() => onChoose("save")}
            >
              {t("save")}
            </Button>
          ) : null}
        </>
      }
    />
  );
}

export function EditorProvider({
  children,
  renderGuard,
  blockedSelector = ROW_EDITOR_SELECTOR,
}: {
  children: ReactNode;
  renderGuard?: (guard: UnsavedGuard) => ReactNode;
  blockedSelector?: string;
}) {
  const [openId, setOpenId] = useState<string | null>(null);
  const leave = useLeaveConfirm(blockedSelector);
  const { decide, hasUnsaved } = leave;
  const open = useCallback(
    (id: string) => {
      if (openId === null || openId === id || !hasUnsaved()) {
        setOpenId(id);
        return;
      }
      void decide().then((proceed) => {
        if (proceed) setOpenId(id);
      });
    },
    [openId, decide, hasUnsaved],
  );
  const closeAll = useCallback(() => {
    setOpenId(null);
  }, []);
  const guard = useMemo(
    (): UnsavedGuard => ({
      hold: () => (hasUnsaved() ? decide().then((proceed) => !proceed) : false),
    }),
    [decide, hasUnsaved],
  );
  useEffect(
    () =>
      registerUnsavedEditsHolder({
        warnIfUnsaved: (proceed) => {
          if (!hasUnsaved()) return false;
          void decide().then((go) => {
            if (go) proceed();
          });
          return true;
        },
      }),
    [decide, hasUnsaved],
  );
  const value = useMemo(() => ({ openId, open, closeAll }), [openId, open, closeAll]);
  return (
    <ReportUnsavedContext value={leave.report}>
      <EditorContext value={value}>
        {renderGuard?.(guard)}
        {children}
        <LeaveConfirmDialog
          open={leave.asking}
          saving={leave.saving}
          blockedReason={leave.blockedReason}
          subject={leave.subject}
          onChoose={leave.choose}
          finalFocus={leave.finalFocus}
        />
      </EditorContext>
    </ReportUnsavedContext>
  );
}

export interface InlineEdit {
  open: boolean;
  triggerRef: React.RefObject<HTMLButtonElement | null>;
  show: () => void;
  close: () => void;
}

export function useInlineEdit(id: string): InlineEdit {
  const { openId, open: openEditor, closeAll } = use(EditorContext);
  const open = openId === id;
  const triggerRef = useRef<HTMLButtonElement>(null);
  const refocus = useRef(false);
  useEffect(() => {
    if (open || !refocus.current) return;
    refocus.current = false;
    triggerRef.current?.focus();
  }, [open]);
  const show = useCallback(() => openEditor(id), [id, openEditor]);
  const close = useCallback(() => {
    refocus.current = true;
    closeAll();
  }, [closeAll]);
  return { open, triggerRef, show, close };
}

export function focusEditor(container: HTMLElement | null): void {
  if (container === null) return;
  const typing = window.matchMedia("(pointer: fine)").matches;
  const field =
    (typing
      ? container.querySelector<HTMLElement>(
          "input:not([readonly]):not([disabled]), textarea:not([readonly]):not([disabled])",
        )
      : null) ?? container.querySelector<HTMLElement>("button:not([disabled])");
  (field ?? container).focus({ preventScroll: field === null });
}

export function useFocusFirstField(): React.RefObject<HTMLDivElement | null> {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    focusEditor(ref.current);
  }, []);
  return ref;
}
