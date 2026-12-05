import type { AppInputHistoryItem } from "@ganger/api";
import { useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";

import type { DashboardRun } from "../dashboard/model";
import { HistoryEntry, HistoryRow, TextButton } from "../design/components";
import type { AnswerTone } from "../design/components";
import type { InputKindIconName } from "../design/icons";
import { Text } from "../design/text";
import { space } from "../design/tokens";
import { formatAgo } from "../format";
import { t } from "../i18n";
import type { InputHistoryRead, RunPort } from "./run-port";

type KnownHistoryItem = Extract<
  AppInputHistoryItem,
  { kind: "question" | "human-check" | "permission" }
>;

export type HistoryView =
  | { kind: "idle" }
  | { kind: "hidden" }
  | { kind: "failed" }
  | { kind: "ok"; items: KnownHistoryItem[] };

function isKnown(item: AppInputHistoryItem): item is KnownHistoryItem {
  return item.kind === "question" || item.kind === "human-check" || item.kind === "permission";
}

function viewOf(read: InputHistoryRead, current: HistoryView): HistoryView {
  switch (read.kind) {
    case "ok": {
      const items = read.value.filter(isKnown);
      return items.length === 0 ? { kind: "hidden" } : { kind: "ok", items };
    }
    case "unsupported":
    case "demo":
      return { kind: "hidden" };
    case "not-found":
    case "unavailable":
      return current.kind === "ok" ? current : { kind: "failed" };
  }
}

export interface InputHistory {
  view: HistoryView;
  expanded: boolean;
  showAll: boolean;
  toggle: () => void;
  expandAll: () => void;
  retry: () => void;
}

export function useInputHistory(
  port: RunPort,
  run: DashboardRun,
  key: string | null,
  wanted: boolean,
  waiting: boolean,
): InputHistory {
  const [view, setView] = useState<HistoryView>({ kind: "idle" });
  const [requestedKey, setRequestedKey] = useState<string | null>(null);
  const [toggled, setToggled] = useState<boolean | null>(null);
  const [showAll, setShowAll] = useState(false);
  const latest = useRef(0);
  const request = (wantedKey: string) => {
    const id = latest.current + 1;
    latest.current = id;
    setRequestedKey(wantedKey);
    void port.inputHistory(run).then(
      (read) => {
        if (latest.current === id) setView((current) => viewOf(read, current));
      },
      () => {
        if (latest.current === id) {
          setView((current) => viewOf({ kind: "unavailable" }, current));
        }
      },
    );
  };
  const due = wanted && key !== null && requestedKey !== key;
  useEffect(() => {
    if (due && key !== null) request(key);
  }, [due, key]);
  useEffect(
    () => () => {
      latest.current += 1;
    },
    [],
  );
  const expanded = toggled ?? !waiting;
  return {
    view,
    expanded,
    showAll,
    toggle: () => setToggled(!expanded),
    expandAll: () => setShowAll(true),
    retry: () => {
      if (key !== null) request(key);
    },
  };
}

interface HistoryLine {
  id: string;
  kind: InputKindIconName;
  title: string;
  code: boolean;
  answer: string;
  tone: AnswerTone;
  meta: string;
}

function withNote(answer: string, note: string | null): string {
  return note === null || note === "" ? answer : t("sheet.history.withNote", { answer, note });
}

function kindLabelOf(kind: InputKindIconName): string {
  switch (kind) {
    case "question":
      return t("sheet.history.kind.question");
    case "human-check":
      return t("sheet.history.kind.humanCheck");
    case "permission":
      return t("sheet.history.kind.permission");
  }
}

function humanCheckAnswerOf(item: Extract<KnownHistoryItem, { kind: "human-check" }>): {
  answer: string;
  tone: AnswerTone;
} {
  switch (item.decision) {
    case "confirmed":
      return { answer: withNote(t("sheet.history.decision.confirmed"), item.note), tone: "check" };
    case "changes-requested":
      return {
        answer: withNote(t("sheet.history.decision.changesRequested"), item.note),
        tone: "problem",
      };
    case "unknown":
    case null:
      return { answer: withNote(item.answer, item.note), tone: "neutral" };
  }
}

function answerOf(item: KnownHistoryItem): { answer: string; tone: AnswerTone } {
  switch (item.kind) {
    case "question": {
      if (item.picked !== null)
        return { answer: withNote(item.picked, item.note), tone: "neutral" };
      const written = t("sheet.history.writtenAnswer", { answer: item.written ?? "" });
      return { answer: withNote(written, item.note), tone: "neutral" };
    }
    case "human-check":
      return humanCheckAnswerOf(item);
    case "permission":
      return item.outcome === "denied"
        ? {
            answer: withNote(t("sheet.history.permission.denied"), item.denyReason),
            tone: "problem",
          }
        : {
            answer: t(
              item.outcome === "allowed-on-runner"
                ? "sheet.history.permission.allowedOnRunner"
                : "sheet.history.permission.handled",
            ),
            tone: "neutral",
          };
  }
}

function lineOf(item: KnownHistoryItem): HistoryLine {
  const { answer, tone } = answerOf(item);
  return {
    id: `${item.kind}:${item.id}`,
    kind: item.kind,
    title: item.kind === "permission" ? item.detail : item.title,
    code: item.kind === "permission",
    answer,
    tone,
    meta: t("sheet.history.meta", {
      kind: kindLabelOf(item.kind),
      time: formatAgo(item.handledAt, item.handledAgoMs),
    }),
  };
}

const SHOWN_WHILE_WAITING = 3;
const SHOWN_WITHOUT_WAITING = 4;

export function InputHistorySection({
  history,
  waiting,
  currentId,
}: {
  history: InputHistory;
  waiting: boolean;
  currentId: string | null;
}) {
  const { view } = history;
  if (view.kind === "failed") {
    return (
      <View testID="history-failed" style={styles.failed}>
        <Text variant="meta" tone="secondary">
          {t("sheet.history.failed")}
        </Text>
        <TextButton label={t("sheet.history.retry")} onPress={history.retry} />
      </View>
    );
  }
  if (view.kind !== "ok") return null;
  const lines = view.items.filter((item) => item.id !== currentId).map(lineOf);
  const latest = lines[0];
  if (latest === undefined) return null;
  const limit = waiting ? SHOWN_WHILE_WAITING : SHOWN_WITHOUT_WAITING;
  const shown = history.showAll ? lines : lines.slice(0, limit);
  const hidden = lines.length - shown.length;
  return (
    <View testID="input-history" style={styles.section}>
      <HistoryRow
        kind={latest.kind}
        label={t("sheet.history.row", { count: lines.length })}
        last={latest.answer}
        foldLabel={t("sheet.history.fold")}
        expanded={history.expanded}
        accessibilityLabel={t("sheet.history.rowLabel", {
          count: lines.length,
          answer: latest.answer,
        })}
        onPress={history.toggle}
      />
      {history.expanded ? (
        <View>
          {shown.map((line) => (
            <HistoryEntry
              key={line.id}
              kind={line.kind}
              title={line.title}
              code={line.code}
              answer={line.answer}
              tone={line.tone}
              meta={line.meta}
            />
          ))}
          {hidden > 0 ? (
            <View style={styles.more}>
              <TextButton
                label={t("sheet.history.more", { count: hidden })}
                onPress={history.expandAll}
              />
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: space.s1 },
  failed: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: space.s2 },
  more: { alignItems: "center" },
});
