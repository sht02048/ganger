import * as stylex from "@stylexjs/stylex";
import { Button, Card, NumberedList, Text, TextLink, focusStyles } from "@ganger/ui";
import { space } from "@ganger/ui/tokens.stylex";
import { useEffect, useId, useRef, useState } from "react";
import { useTranslations } from "use-intl";
import { z } from "zod";
import type { WorkspaceSettings } from "@ganger/app/settings/model";

export const READY_NOTICE_KEY = "ganger.readyNotice";
export const READY_LABELS_KEY = "ganger.readyNotice.labels";

type FlagStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const savedLabels = z.array(z.string().min(1));

export function autoAssignLabelNames(
  workspace: Pick<WorkspaceSettings, "labels"> | null,
): string[] {
  if (workspace === null) return [];
  return workspace.labels.flatMap((connection) => {
    if (connection.labelId === null || !connection.labels.ok) return [];
    const name = connection.labels.items.find((label) => label.id === connection.labelId)?.name;
    return name === undefined || name === "" ? [] : [name];
  });
}

export function markSetupFinished(storage: FlagStorage, labels: ReadonlyArray<string> = []): void {
  storage.setItem(READY_NOTICE_KEY, "1");
  if (labels.length === 0) storage.removeItem(READY_LABELS_KEY);
  else storage.setItem(READY_LABELS_KEY, JSON.stringify(labels));
}

export function readyNoticeShown(storage: FlagStorage, hasRuns: boolean): boolean {
  if (storage.getItem(READY_NOTICE_KEY) !== "1") return false;
  if (!hasRuns) return true;
  dismissReadyNotice(storage);
  return false;
}

export function readyNoticeLabels(storage: FlagStorage): string[] {
  const saved = storage.getItem(READY_LABELS_KEY);
  if (saved === null) return [];
  try {
    const parsed = savedLabels.safeParse(JSON.parse(saved));
    return parsed.success ? parsed.data : [];
  } catch {
    return [];
  }
}

export function dismissReadyNotice(storage: FlagStorage): void {
  storage.removeItem(READY_NOTICE_KEY);
  storage.removeItem(READY_LABELS_KEY);
}

function savedFlags(): FlagStorage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

let focusWhenShown = false;

export function rememberSetupFinished(labels: ReadonlyArray<string>): void {
  const storage = savedFlags();
  if (storage !== null) markSetupFinished(storage, labels);
  focusWhenShown = true;
}

type NoticeState = { shown: false } | { shown: true; labels: string[] };

export function ReadyNotice({ ticketsHref, hasRuns }: { ticketsHref: string; hasRuns: boolean }) {
  const t = useTranslations("home.ready");
  const titleId = useId();
  const titleRef = useRef<HTMLSpanElement>(null);
  const [state, setState] = useState<NoticeState>({ shown: false });
  useEffect(() => {
    const storage = savedFlags();
    const shown = storage !== null && readyNoticeShown(storage, hasRuns);
    if (!shown) focusWhenShown = false;
    setState(shown ? { shown: true, labels: readyNoticeLabels(storage) } : { shown: false });
  }, [hasRuns]);
  useEffect(() => {
    if (!state.shown || !focusWhenShown) return;
    focusWhenShown = false;
    titleRef.current?.focus();
  }, [state.shown]);
  const close = () => {
    const storage = savedFlags();
    if (storage !== null) dismissReadyNotice(storage);
    setState({ shown: false });
  };
  if (!state.shown) return null;
  const [first] = state.labels;
  return (
    <div {...stylex.props(styles.frame)}>
      <Card>
        <section aria-labelledby={titleId} {...stylex.props(styles.stack)}>
          <div {...stylex.props(styles.header)}>
            <Text variant="title" as="h2" id={titleId}>
              <span ref={titleRef} tabIndex={-1} {...stylex.props(focusStyles.target)}>
                {t("title")}
              </span>
            </Text>
            <Button variant="ghost" onClick={close}>
              {t("close")}
            </Button>
          </div>
          <NumberedList
            items={[
              first === undefined
                ? t("label")
                : t("labelNamed", { label: first, more: state.labels.length - 1 }),
              <span key="tickets" {...stylex.props(styles.line)}>
                {t("tickets")}
                <TextLink href={ticketsHref} tone="action">
                  {t("ticketsLink")}
                  <span aria-hidden>→</span>
                </TextLink>
              </span>,
            ]}
          />
        </section>
      </Card>
    </div>
  );
}

const styles = stylex.create({
  frame: { paddingBottom: space.s6 },
  stack: { display: "flex", flexDirection: "column", gap: space.s3 },
  header: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: space.s3,
  },
  line: { display: "inline-flex", flexWrap: "wrap", alignItems: "center", columnGap: space.s2 },
});
