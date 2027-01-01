import { blockerChipState } from "@ganger/core/blockers";
import type { BlockerChipState } from "@ganger/core/blockers";
import { PixelRatio, StyleSheet, View } from "react-native";

import {
  BlockerChip,
  Button,
  Card,
  CardActions,
  CardFooter,
  CardInfo,
  Chip,
  PressableRow,
  StatusPill,
} from "../design/components";
import type { ButtonVariant, PillStatus } from "../design/components";
import { Text } from "../design/text";
import { space } from "../design/tokens";
import { agentName, formatAgo, formatDuration, queuedLine } from "../format";
import { t } from "../i18n";
import type { MessageKey } from "../i18n";
import { PR_CHIPS_VISIBLE } from "./model";
import type { DashboardRun, EndedRun, PrProblem } from "./model";

export function prProblemLabel(problem: PrProblem): string {
  switch (problem.kind) {
    case "ci-failed":
      return t("card.prChip.ciFailed");
    case "conflict":
      return t("card.prChip.conflict");
    case "behind":
      return t("card.prChip.behind", { count: problem.commits });
    case "unknown":
      return t("card.prChip.unknown");
  }
}

export function prProblemTone({ kind }: PrProblem): "problem" | "neutral" {
  return kind === "ci-failed" || kind === "conflict" ? "problem" : "neutral";
}

function PrChips({ run }: { run: DashboardRun }) {
  const problems = run.pullRequest?.problems ?? [];
  if (problems.length === 0) return null;
  const hidden = problems.length - PR_CHIPS_VISIBLE;
  return (
    <View style={styles.chips}>
      {problems.slice(0, PR_CHIPS_VISIBLE).map((problem, index) => (
        <Chip
          key={`${problem.kind}:${index}`}
          label={prProblemLabel(problem)}
          tone={prProblemTone(problem)}
        />
      ))}
      {hidden > 0 ? <Chip label={t("card.prChip.more", { count: hidden })} /> : null}
    </View>
  );
}

interface BlockerChipView {
  key: string;
  state: BlockerChipState;
  stateName: string;
}

function blockerChipsOf(run: DashboardRun): BlockerChipView[] {
  if (run.state !== "queued") return [];
  const reason = run.queuedReason;
  if (reason.kind !== "blockers-waiting" && reason.kind !== "blockers-stuck") return [];
  const blockers =
    reason.kind === "blockers-waiting" ? [...reason.blockers, ...reason.finished] : reason.blockers;
  const cycleKey =
    reason.kind === "blockers-stuck" && reason.cause === "cycle"
      ? (reason.blocker?.key ?? null)
      : null;
  return blockers.map((blocker) => {
    if (blocker.key === cycleKey) {
      return { key: blocker.key, state: "stuck", stateName: t("card.blocker.stuckCause.cycle") };
    }
    const state = blockerChipState(blocker.stateCategory);
    return {
      key: blocker.key,
      state,
      stateName: state === "canceled" ? t("card.blocker.stuckCause.canceled") : blocker.stateName,
    };
  });
}

function BlockerChips({ run }: { run: DashboardRun }) {
  const chips = blockerChipsOf(run);
  if (chips.length === 0) return null;
  return (
    <View style={styles.chips}>
      {chips.map((chip) => (
        <BlockerChip
          key={chip.key}
          state={chip.state}
          ticketKey={chip.key}
          stateName={chip.stateName}
        />
      ))}
    </View>
  );
}

function pillOf(run: DashboardRun): PillStatus | null {
  if (run.todoTag !== null) return run.todoTag;
  if (run.state === "unknown") return "unknown";
  return run.state === "paused" ? "paused" : null;
}

function inputHandled(run: DashboardRun): boolean {
  if (run.state !== "waiting-for-input" || run.input === null) return false;
  if (run.input.kind === "unknown") return false;
  return run.input.kind === "permission" ? run.input.denied : run.input.answered;
}

export function statusOf(run: DashboardRun): PillStatus {
  const pill = pillOf(run);
  if (pill !== null) return pill;
  switch (run.state) {
    case "ended":
      return run.summary;
    case "queued":
    case "running":
    case "paused":
    case "waiting-for-input":
    case "disconnected":
    case "unknown":
      return run.state;
  }
}

export function detailOf(run: DashboardRun): string | null {
  switch (run.state) {
    case "waiting-for-input":
      if (run.input === null) return t("card.inputUnknown");
      if (run.input.kind === "unknown") return t("card.inputUnknown");
      if (inputHandled(run)) {
        return run.input.kind === "permission" ? t("card.denied") : t("card.answered");
      }
      return run.input.kind === "permission" ? run.input.detail : null;
    case "disconnected": {
      const runner = run.runner?.name ?? t("card.noRunner");
      return run.unreachableMs === null
        ? t("card.unreachable", { runner })
        : t("card.unreachableFor", { runner, duration: formatDuration(run.unreachableMs) });
    }
    case "paused":
      return t(`card.paused.${run.pauseSource}`);
    case "queued":
      return queuedLine(run);
    case "ended":
      return run.summary === "failed" || run.summary === "needs-check"
        ? t(`card.agentResult.${run.agentResult}`)
        : null;
    case "running":
    case "unknown":
      return null;
  }
}

function noteOf(run: DashboardRun): string | null {
  if (run.state === "disconnected") return t("card.disconnected");
  if (run.state === "waiting-for-input" && run.input?.kind === "permission" && !run.input.denied) {
    return t("card.allowOnRunner");
  }
  return null;
}

export function canClearTodo(run: DashboardRun): boolean {
  return run.state === "ended" && run.todoTag === "failed" && run.todoCleared !== undefined;
}

export type RunCardAction = "answer" | "human-check" | "deny" | "resume" | "detail" | "retry";

function actionOf(
  run: DashboardRun,
): { action: RunCardAction; key: MessageKey; variant: ButtonVariant } | null {
  if (inputHandled(run)) return null;
  switch (run.todoTag) {
    case "question":
      return { action: "answer", key: "card.answer", variant: "answer" };
    case "human-check":
      return { action: "human-check", key: "card.check", variant: "check" };
    case "permission":
      return { action: "deny", key: "card.deny", variant: "danger" };
    case "failed":
    case "needs-check":
    case "disconnected":
    case "unknown":
      return { action: "detail", key: "card.detail", variant: "secondary" };
    case "waiting-for-input":
    case null:
      if (run.state === "unknown") {
        return { action: "detail", key: "card.detail", variant: "secondary" };
      }
      return run.state === "paused" &&
        !run.cancelling &&
        (run.control === null || run.control.status === "failed")
        ? { action: "resume", key: "card.resume", variant: "secondary" }
        : null;
  }
}

export function timeOf(run: DashboardRun): string | null {
  switch (run.state) {
    case "queued":
      return formatDuration(run.waitMs);
    case "running":
      return run.executionMs === null ? null : formatDuration(run.executionMs);
    case "paused":
      return run.pausedMs === null ? null : formatDuration(run.pausedMs);
    case "waiting-for-input":
      return run.waitingMs === null ? null : formatDuration(run.waitingMs);
    case "disconnected":
    case "unknown":
      return null;
    case "ended":
      return formatAgo(run.endedAt, run.endedAgoMs);
  }
}

function controlNote({ cancelling, control }: DashboardRun): string | null {
  if (cancelling) return t("card.cancelling");
  if (control?.status !== "pending") return null;
  switch (control.control) {
    case "pause":
      return t("card.pausing");
    case "resume":
      return t("card.resuming");
    case "unknown":
      return null;
  }
}

function isStuck(run: DashboardRun): boolean {
  return run.state === "queued" && run.queuedReason.kind === "blockers-stuck";
}

const CARD_STACK_FONT_SCALE = 1.3;

function ticketName({ ticketKey, ticketTitle }: DashboardRun): string {
  return ticketTitle === null
    ? ticketKey
    : t("card.ticketName", { key: ticketKey, title: ticketTitle });
}

function metaOf(run: DashboardRun, showWorkspace: boolean): string {
  const waitsOnBlockers =
    run.state === "queued" &&
    (run.queuedReason.kind === "blockers-waiting" || run.queuedReason.kind === "blockers-stuck");
  return [
    waitsOnBlockers ? null : (run.runner?.name ?? t("card.noRunner")),
    run.repo ?? (waitsOnBlockers ? null : agentName(run.agent)),
    showWorkspace ? run.workspace.name : null,
    run.pullRequest === null ? null : t("card.pullRequest", { pr: run.pullRequest.displayId }),
  ]
    .filter((part) => part !== null)
    .join(t("card.metaSeparator"));
}

export function runCardLabel(run: DashboardRun, showWorkspace = false): string {
  return [
    t(`status.${statusOf(run)}`),
    run.ticketKey,
    run.ticketTitle,
    timeOf(run),
    controlNote(run),
    detailOf(run),
    ...blockerChipsOf(run).map((chip) => `${chip.key} ${chip.stateName}`),
    noteOf(run),
    ...(run.pullRequest?.problems ?? []).map(prProblemLabel),
    metaOf(run, showWorkspace),
  ]
    .filter((part) => part !== null && part !== "")
    .join(t("card.labelSeparator"));
}

function CardHead({ run }: { run: DashboardRun }) {
  const pill = pillOf(run);
  const progress = controlNote(run);
  const time = timeOf(run);
  return (
    <View testID="card-head" style={styles.head}>
      {pill === null ? null : <StatusPill status={pill} label={t(`status.${pill}`)} />}
      <View style={styles.headText}>
        <Text variant="meta" numberOfLines={1}>
          {run.ticketKey}
        </Text>
      </View>
      {progress === null ? null : (
        <View style={styles.headText}>
          <Text variant="meta" tone="secondary" numberOfLines={1}>
            {progress}
          </Text>
        </View>
      )}
      {time === null ? null : (
        <View testID="card-time" style={styles.headTime}>
          <Text variant="meta" tabular numberOfLines={1}>
            {time}
          </Text>
        </View>
      )}
    </View>
  );
}

export function RunCard({
  run,
  showWorkspace = false,
  actionsDisabled = false,
  confirming = false,
  onAction,
  onOpen,
}: {
  run: DashboardRun;
  showWorkspace?: boolean;
  actionsDisabled?: boolean;
  confirming?: boolean;
  onAction: (action: RunCardAction) => void;
  onOpen?: () => void;
}) {
  const detail = detailOf(run);
  const note = noteOf(run);
  const action = actionOf(run);
  const stuck = isStuck(run);
  const showRetry = run.todoTag === "failed";
  const meta = metaOf(run, showWorkspace);
  const fontScale = PixelRatio.getFontScale();
  return (
    <Card
      emphasis={stuck ? "problem" : "none"}
      {...(onOpen === undefined
        ? {}
        : { onPress: onOpen, accessibilityLabel: runCardLabel(run, showWorkspace) })}
    >
      <CardInfo>
        <CardHead run={run} />
        {run.ticketTitle === null ? null : (
          <Text variant="title" weight="semibold" numberOfLines={2}>
            {run.ticketTitle}
          </Text>
        )}
        <BlockerChips run={run} />
        {detail === null ? null : (
          <Text variant="meta" tone={stuck ? "problem" : "secondary"} numberOfLines={2}>
            {detail}
          </Text>
        )}
        {note === null ? null : <Text variant="meta">{note}</Text>}
        <PrChips run={run} />
      </CardInfo>
      <CardFooter stacked={fontScale > CARD_STACK_FONT_SCALE}>
        <CardInfo grow>
          <Text variant="small" numberOfLines={1}>
            {meta}
          </Text>
        </CardInfo>
        {action === null && !showRetry ? null : (
          <CardActions>
            {action === null ? null : (
              <Button
                label={
                  confirming && action.action === "resume" ? t("actions.confirming") : t(action.key)
                }
                variant={action.variant}
                disabled={action.action !== "detail" && actionsDisabled}
                onPress={() => onAction(action.action)}
              />
            )}
            {showRetry ? (
              <Button
                label={t("card.retry")}
                disabled={actionsDisabled}
                onPress={() => onAction("retry")}
              />
            ) : null}
          </CardActions>
        )}
      </CardFooter>
    </Card>
  );
}

function settledPrLabel(run: EndedRun): string | null {
  if (run.pullRequest === null) return null;
  const pr = run.pullRequest.displayId;
  switch (run.todoCleared === "pr-merged" ? "merged" : run.prState) {
    case "merged":
      return t("card.prMerged", { pr });
    case "closed":
      return t("card.prClosed", { pr });
    case "open":
      return t("card.pullRequest", { pr });
    case "unknown":
      return t("card.prUnread");
    case "none":
      return null;
  }
}

export function SettledRow({
  run,
  showWorkspace = false,
  onOpen,
}: {
  run: EndedRun;
  showWorkspace?: boolean;
  onOpen?: () => void;
}) {
  const status = run.summary;
  const trailing = [
    showWorkspace ? run.workspace.name : null,
    settledPrLabel(run),
    formatAgo(run.endedAt, run.endedAgoMs),
  ]
    .filter((part) => part !== null)
    .join(t("card.metaSeparator"));
  const content = (
    <>
      <StatusPill status={status} label={t(`status.${status}`)} />
      <View style={styles.settledTitle}>
        <Text variant="meta" tone="secondary" numberOfLines={1}>
          {run.ticketKey} {run.ticketTitle}
        </Text>
        <Text variant="small" numberOfLines={1}>
          {trailing}
        </Text>
        <PrChips run={run} />
      </View>
    </>
  );
  if (onOpen === undefined) return <View style={styles.settled}>{content}</View>;
  return (
    <PressableRow
      accessibilityLabel={[
        ticketName(run),
        t(`status.${status}`),
        trailing,
        ...(run.pullRequest?.problems ?? []).map(prProblemLabel),
      ]
        .filter((part) => part !== "")
        .join(t("card.labelSeparator"))}
      onPress={onOpen}
    >
      {content}
    </PressableRow>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: "row", alignItems: "center", gap: space.s2 },
  headText: { flexShrink: 1 },
  headTime: { marginLeft: "auto", flexShrink: 0 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: space.s1 },
  settled: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.s2,
    paddingVertical: space.s2,
  },
  settledTitle: { flex: 1 },
});
