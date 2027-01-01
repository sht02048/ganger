import type { PillStatus, SummaryStatus } from "@ganger/ui";
import { useTranslations } from "use-intl";

export type RunStatusInput =
  | { state: "queued" | "running" | "waiting-for-input" | "paused" | "disconnected" }
  | { state: "ended"; summary: SummaryStatus };

export function runStatus(run: RunStatusInput): PillStatus {
  return run.state === "ended" ? run.summary : run.state;
}

export type AwaitedInput = "question" | "permission" | "human-check";

export function runStatusAwaiting(
  run: RunStatusInput,
  awaited: { kind: AwaitedInput | null; awaitsOperator: boolean },
): PillStatus {
  if (run.state === "waiting-for-input" && awaited.kind !== null && awaited.awaitsOperator)
    return awaited.kind;
  return runStatus(run);
}

export function useStatusName(): (status: PillStatus) => string {
  const t = useTranslations("domain");
  return (status) => {
    switch (status) {
      case "queued":
      case "running":
      case "waiting-for-input":
      case "paused":
      case "disconnected":
        return t(`runState.${status}`);
      case "succeeded":
      case "needs-check":
      case "failed":
      case "canceled":
        return t(`summary.${status}`);
      case "online":
      case "offline":
        return t(`runnerState.${status}`);
      case "connected":
      case "connection-problem":
        return t(`connectionState.${status}`);
      case "question":
      case "permission":
      case "human-check":
      case "runner-issue":
        return t(`attention.${status}`);
    }
  };
}
