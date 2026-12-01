import * as stylex from "@stylexjs/stylex";
import { Button, InputHistory, Text } from "@ganger/ui";
import type { InputHistoryEntry, InputHistoryLine } from "@ganger/ui";
import { space } from "@ganger/ui/tokens.stylex";
import { useEffect, useRef, useState } from "react";
import { useTranslations } from "use-intl";
import type { InputHistoryItem } from "@ganger/app/home/input-history";
import type { HomeRun } from "@ganger/app/home/model";
import type { RunId } from "@ganger/core";
import { LabeledTime } from "../format/labeled-time";
import { useTime } from "../format/time";

export type InputHistoryLoader = (runId: RunId) => Promise<InputHistoryItem[] | null>;

type InputHistoryRead = Promise<InputHistoryItem[] | null>;

export type SharedInputHistoryLoader = (runId: RunId, key: string) => InputHistoryRead;

export function useSharedInputHistoryLoader(onLoad: InputHistoryLoader): SharedInputHistoryLoader {
  const inFlight = useRef<{ runId: RunId; key: string; read: InputHistoryRead } | null>(null);
  return (runId, key) => {
    const current = inFlight.current;
    if (current !== null && current.runId === runId && current.key === key) return current.read;
    const read = onLoad(runId);
    const entry = { runId, key, read };
    inFlight.current = entry;
    const settle = () => {
      if (inFlight.current === entry) inFlight.current = null;
    };
    read.then(settle, settle);
    return read;
  };
}

export interface LoadedInputHistory {
  items: InputHistoryItem[] | null;
  failed: boolean;
  retry: () => void;
}

export function inputHistoryKeyOf(run: HomeRun): string {
  return JSON.stringify([
    run.state,
    run.state === "waiting-for-input" ? run.input : null,
    run.lastAnswer ?? null,
  ]);
}

export function useInputHistory(
  run: HomeRun,
  wanted: boolean,
  onLoad: SharedInputHistoryLoader,
): LoadedInputHistory {
  const key = inputHistoryKeyOf(run);
  const [requestedKey, setRequestedKey] = useState<string | null>(null);
  const [items, setItems] = useState<InputHistoryItem[] | null>(null);
  const [failed, setFailed] = useState(false);
  const latestRequest = useRef(0);
  const request = (wantedKey: string) => {
    const id = latestRequest.current + 1;
    latestRequest.current = id;
    setRequestedKey(wantedKey);
    setFailed(false);
    onLoad(run.id, wantedKey).then(
      (loaded) => {
        if (latestRequest.current !== id) return;
        if (loaded === null) setFailed(true);
        else setItems(loaded);
      },
      () => {
        if (latestRequest.current === id) setFailed(true);
      },
    );
  };
  const due = wanted && requestedKey !== key;
  useEffect(() => {
    if (due) request(key);
  }, [due, key]);
  useEffect(
    () => () => {
      latestRequest.current += 1;
    },
    [],
  );
  return { items, failed: failed && items === null, retry: () => request(key) };
}

export function InputHistoryBlock({
  items,
  divided,
}: {
  items: ReadonlyArray<InputHistoryItem>;
  divided: boolean;
}) {
  const t = useTranslations("home.sheet.history");
  const entries = useHistoryEntries(items);
  return (
    <InputHistory
      entries={entries}
      divided={divided}
      labels={{
        title: t("title"),
        count: t("count", { count: items.length }),
        answer: t("answer"),
        picked: t("picked"),
        more: (hidden) => t("more", { count: hidden }),
      }}
    />
  );
}

export function InputHistoryFailed({ onRetry }: { onRetry: () => void }) {
  const t = useTranslations("home.sheet.history");
  return (
    <div {...stylex.props(styles.failed)}>
      <Text variant="ui" tone="muted" role="status">
        {t("failed")}
      </Text>
      <Button variant="ghost" compact onClick={onRetry}>
        {t("retry")}
      </Button>
    </div>
  );
}

function useHistoryEntries(items: ReadonlyArray<InputHistoryItem>): InputHistoryEntry[] {
  const t = useTranslations("home.sheet.history");
  const { ago } = useTime();
  return items.map((item): InputHistoryEntry => {
    const time = (
      <LabeledTime dateTime={item.handledAt} label={t("handledLabel")}>
        {ago(item.handledAt, item.handledAgoMs)}
      </LabeledTime>
    );
    switch (item.kind) {
      case "question": {
        const lines: InputHistoryLine[] = item.choices.map((choice) => ({
          text: choice,
          picked: choice === item.picked,
        }));
        if (item.written !== null)
          lines.push({ text: t("writtenLine", { text: item.written }), picked: true });
        if (item.note !== null) lines.push({ text: t("noteLine", { text: item.note }) });
        return {
          id: item.id,
          kind: "question",
          kindLabel: t("kind.question"),
          title: item.title,
          time,
          answer: item.picked ?? t("written"),
          lines,
        };
      }
      case "human-check":
        return {
          id: item.id,
          kind: "human-check",
          kindLabel: t("kind.humanCheck"),
          title: item.title,
          time,
          answer:
            item.decision === null
              ? item.answer
              : t(
                  item.decision === "confirmed"
                    ? "decision.confirmed"
                    : "decision.changesRequested",
                ),
          request: { text: item.body, code: false },
          lines: item.note === null ? [] : [{ text: t("noteLine", { text: item.note }) }],
        };
      case "permission":
        return {
          id: item.id,
          kind: "permission",
          kindLabel: t("kind.permission"),
          title: item.detail,
          time,
          answer: t(item.outcome === "denied" ? "permission.denied" : "permission.allowedOnRunner"),
          request: { text: item.detail, code: true },
          lines:
            item.denyReason === null
              ? []
              : [{ text: t("denyReasonLine", { text: item.denyReason }), picked: true }],
        };
    }
  });
}

const styles = stylex.create({
  failed: { display: "flex", alignItems: "center", flexWrap: "wrap", gap: space.s2 },
});
