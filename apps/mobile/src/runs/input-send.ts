import { useContext } from "react";

import type { DashboardRun } from "../dashboard/model";
import type { TextTone } from "../design/text";
import { InputHandled } from "./handled-inputs";
import type { HandledKind } from "./handled-inputs";
import type { RunPort, RunWrite } from "./run-port";
import { useRunWrite } from "./run-write";

export type InputKind = HandledKind;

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
  sending: boolean;
  busyLabel: string | null;
  message: string | null;
  messageTone: TextTone;
  locked: boolean;
  send: (outgoing: Outgoing) => void;
}

export function useInputSend(
  port: RunPort,
  run: DashboardRun,
  disabled: boolean,
  onSent: (sent: SentInput) => void,
): InputSender {
  const writer = useRunWrite(port, run, () => undefined, disabled);
  const markHandled = useContext(InputHandled);
  const send = (outgoing: Outgoing) => {
    void writer.send(outgoing.write).then((outcome) => {
      if (outcome?.kind !== "sent") return;
      markHandled({ runId: run.id, kind: outgoing.sent.kind });
      onSent(outgoing.sent);
    });
  };
  return {
    sending: writer.sending,
    busyLabel: writer.busyLabel,
    message: writer.message,
    messageTone: writer.messageTone,
    locked: writer.locked,
    send,
  };
}
