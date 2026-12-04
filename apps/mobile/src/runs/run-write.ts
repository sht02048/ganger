import type { AppRunRefusal } from "@ganger/api";
import { createContext, useContext, useState } from "react";
import { AccessibilityInfo } from "react-native";

import type { DashboardRun } from "../dashboard/model";
import type { TextTone } from "../design/text";
import { t } from "../i18n";
import type { MessageKey } from "../i18n";
import type { RunPort, RunWrite, RunWriteOutcome } from "./run-port";

function refusalKey(action: RunWrite["action"], reason: AppRunRefusal): MessageKey {
  if (action === "merge" && reason === "request-reused") {
    return "actions.refused.merge.request-reused";
  }
  if (action === "answer" && (reason === "already-answered" || reason === "not-found")) {
    return `actions.refused.answer.${reason}`;
  }
  if (action === "human-check" && (reason === "already-answered" || reason === "not-found")) {
    return `actions.refused.humanCheck.${reason}`;
  }
  if (action === "deny" && (reason === "already-denied" || reason === "resolved")) {
    return `actions.refused.deny.${reason}`;
  }
  if (action === "deny" && reason === "not-found") return "actions.refused.deny.not-found";
  switch (reason) {
    case "not-found":
    case "already-ended":
    case "not-paused":
    case "cancelling":
    case "request-reused":
    case "active-run":
    case "previous-agent":
    case "cannot-assign":
    case "unknown":
      return `actions.refused.run.${reason}`;
    case "already-answered":
    case "already-denied":
    case "resolved":
    case "state-changed":
      return "actions.refused.run.state-changed";
    case "no-write-access":
    case "blocked":
    case "head-changed":
    case "method-not-allowed":
    case "not-open":
    case "no-pull-request":
    case "pr-not-found":
    case "no-code-host":
    case "unauthorized":
    case "rate-limited":
    case "network":
    case "superseded":
      return `actions.refused.merge.${reason}`;
  }
}

export function outcomeMessage(
  action: RunWrite["action"],
  outcome: RunWriteOutcome,
): string | null {
  switch (outcome.kind) {
    case "sent":
      return null;
    case "demo":
      return t("common.demoAction");
    case "refused":
      return action === "merge" && outcome.reason === "blocked" && outcome.message !== undefined
        ? t("actions.refused.merge.blockedBecause", { message: outcome.message })
        : t(refusalKey(action, outcome.reason));
    case "unconfirmed":
      return t("actions.unconfirmed");
    case "failed":
      return t(`actions.failed.${outcome.cause}`);
  }
}

export interface Lock {
  held: () => boolean;
  hold: () => boolean;
  release: () => void;
}

export function createLock(): Lock {
  let held = false;
  return {
    held: () => held,
    hold: () => {
      if (held) return false;
      held = true;
      return true;
    },
    release: () => {
      held = false;
    },
  };
}

export const SendingLock = createContext<Lock>(createLock());

export function useCloseUnlessSending(onClose: () => void): () => void {
  const sending = useContext(SendingLock);
  return () => {
    if (!sending.held()) onClose();
  };
}

type WritePhase = "idle" | "sending" | "confirming";

function busyLabelOf(phase: WritePhase): string | null {
  switch (phase) {
    case "idle":
      return null;
    case "sending":
      return t("actions.sending");
    case "confirming":
      return t("actions.confirming");
  }
}

export interface UnconfirmedWrite {
  value: boolean;
  set: (value: boolean) => void;
}

export interface RunWriter {
  sending: boolean;
  busyLabel: string | null;
  message: string | null;
  messageTone: TextTone;
  locked: boolean;
  unconfirmed: boolean;
  send: (write: RunWrite, lockHeld?: boolean) => Promise<RunWriteOutcome | null>;
}

export function useRunWrite(
  port: RunPort,
  run: DashboardRun,
  onSent: () => void,
  disabled: boolean,
  sharedUnconfirmed?: UnconfirmedWrite,
): RunWriter {
  const [phase, setPhase] = useState<WritePhase>("idle");
  const [message, setMessage] = useState<string | null>(null);
  const [refused, setRefused] = useState(false);
  const [ownUnconfirmed, setOwnUnconfirmed] = useState(false);
  const unconfirmed = sharedUnconfirmed?.value ?? ownUnconfirmed;
  const setUnconfirmed = sharedUnconfirmed?.set ?? setOwnUnconfirmed;
  const [messageTone, setMessageTone] = useState<TextTone>("problem");
  const busy = useContext(SendingLock);
  const send = async (write: RunWrite, lockHeld = false): Promise<RunWriteOutcome | null> => {
    if (!lockHeld && !busy.hold()) return null;
    setPhase("sending");
    setMessage(null);
    const outcome = await port.write(run, write, () => {
      setPhase("confirming");
      AccessibilityInfo.announceForAccessibility(t("actions.confirming"));
    });
    busy.release();
    setPhase("idle");
    if (outcome.kind === "sent") {
      onSent();
      return outcome;
    }
    setRefused(outcome.kind === "refused");
    if (outcome.kind === "unconfirmed") setUnconfirmed(true);
    setMessageTone(outcome.kind === "demo" ? "secondary" : "problem");
    setMessage(outcomeMessage(write.action, outcome));
    return outcome;
  };
  return {
    sending: phase !== "idle",
    busyLabel: busyLabelOf(phase),
    message: unconfirmed
      ? t(disabled ? "actions.unconfirmed" : "actions.unconfirmedRead")
      : message,
    messageTone: unconfirmed ? "secondary" : messageTone,
    locked: refused || unconfirmed,
    unconfirmed,
    send,
  };
}
