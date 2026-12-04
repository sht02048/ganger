import { useContext, useEffect, useRef, useState } from "react";
import { AccessibilityInfo } from "react-native";

import type { DashboardRun } from "../dashboard/model";
import type { TextTone } from "../design/text";
import type { RunPort, RunWrite } from "./run-port";
import { SendingLock, outcomeMessage, useRunWrite } from "./run-write";

export const UNDO_MS = 5_000;

export type InputKind = "question" | "human-check" | "permission";

export interface SentInput {
  kind: InputKind;
  id: string;
  answer: string;
  note: string | null;
}

export type InputWrite = Extract<RunWrite, { action: "answer" | "human-check" | "deny" }>;

export interface Outgoing {
  write: InputWrite;
  sent: SentInput;
}

export interface InputSender {
  pending: Outgoing | null;
  sending: boolean;
  busyLabel: string | null;
  message: string | null;
  messageTone: TextTone;
  locked: boolean;
  hold: (outgoing: Outgoing) => void;
  undo: () => void;
  sendNow: (outgoing: Outgoing) => void;
  flush: () => boolean;
  commitNow: () => void;
}

export function useInputSend(
  port: RunPort,
  run: DashboardRun,
  disabled: boolean,
  onSent: (sent: SentInput) => void,
): InputSender {
  const writer = useRunWrite(port, run, () => undefined, disabled);
  const busy = useContext(SendingLock);
  const [pending, setPending] = useState<Outgoing | null>(null);
  const waiting = useRef<Outgoing | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stopTimer = () => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
  };
  const deliver = (outgoing: Outgoing, lockHeld: boolean) => {
    void writer.send(outgoing.write, lockHeld).then((outcome) => {
      if (outcome === null) return;
      if (outcome.kind === "sent") {
        onSent(outgoing.sent);
        return;
      }
      const message = outcomeMessage(outgoing.write.action, outcome);
      if (message !== null) AccessibilityInfo.announceForAccessibility(message);
    });
  };
  const release = (): Outgoing | null => {
    const outgoing = waiting.current;
    stopTimer();
    waiting.current = null;
    return outgoing;
  };
  const hold = (outgoing: Outgoing) => {
    if (waiting.current !== null || !busy.hold()) return;
    waiting.current = outgoing;
    setPending(outgoing);
    timer.current = setTimeout(() => {
      const due = release();
      setPending(null);
      if (due !== null) deliver(due, true);
    }, UNDO_MS);
  };
  const undo = () => {
    if (release() === null) return;
    setPending(null);
    busy.release();
  };
  const flush = () => {
    const due = release();
    if (due === null) return false;
    void port
      .write(run, due.write)
      .then((outcome) => {
        const message = outcomeMessage(due.write.action, outcome);
        if (outcome.kind !== "sent" && message !== null) {
          AccessibilityInfo.announceForAccessibility(message);
        }
      })
      .finally(() => busy.release());
    return true;
  };
  const commitNow = () => {
    const due = release();
    if (due === null) return;
    setPending(null);
    deliver(due, true);
  };
  const flushOnLeave = useRef(flush);
  useEffect(() => {
    flushOnLeave.current = flush;
  });
  useEffect(() => () => void flushOnLeave.current(), []);
  return {
    pending,
    sending: writer.sending,
    busyLabel: writer.busyLabel,
    message: writer.message,
    messageTone: writer.messageTone,
    locked: writer.locked,
    hold,
    undo,
    sendNow: (outgoing) => deliver(outgoing, false),
    flush,
    commitNow,
  };
}
