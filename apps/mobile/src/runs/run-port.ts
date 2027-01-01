import { INPUT_HISTORY_MIN_CONTRACT_VERSION } from "@ganger/api";
import type {
  AppInputHistoryItem,
  AppRunDetail,
  AppRunRefusal,
  V1HumanCheckDecision,
  V1MergeMethod,
} from "@ganger/api";

import type { V1Failure, V1RunActionBody, V1RunFailure, V1RunsClient } from "../connection/client";
import type { DashboardRun } from "../dashboard/model";
import { RunRequestIds } from "./request-ids";

export type RunWrite =
  | { action: "answer"; questionId: string; answer: string }
  | { action: "human-check"; questionId: string; decision: V1HumanCheckDecision; note: string }
  | { action: "deny"; promptId: string; reason: string }
  | { action: "resume" }
  | { action: "cancel" }
  | { action: "retry" }
  | { action: "clear-todo" }
  | { action: "continue"; message: string }
  | { action: "merge"; method: V1MergeMethod; expectedHead: string };

export type RunWriteOutcome =
  | { kind: "sent" }
  | { kind: "demo" }
  | { kind: "refused"; reason: AppRunRefusal; message?: string }
  | { kind: "unconfirmed" }
  | { kind: "failed"; cause: "unreachable" | "invalid-request" | "other" };

export const LOST_WRITE_RETRY_MS = 3_000;

export type RunRead<Value> =
  | { kind: "ok"; value: Value }
  | { kind: "demo" }
  | { kind: "not-found" }
  | { kind: "unavailable" };

export type InputHistoryRead = RunRead<AppInputHistoryItem[]> | { kind: "unsupported" };

export interface CachedRunDetail {
  data: AppRunDetail;
  fetchedAt: number;
}

export interface RunPort {
  detail(run: DashboardRun): Promise<RunRead<AppRunDetail>>;
  cachedDetail?(run: DashboardRun): CachedRunDetail | null;
  ticketLink(run: DashboardRun): Promise<RunRead<string>>;
  inputHistory(run: DashboardRun): Promise<InputHistoryRead>;
  write(run: DashboardRun, write: RunWrite, onConfirming?: () => void): Promise<RunWriteOutcome>;
}

function slotOf(runId: string, write: RunWrite): string {
  switch (write.action) {
    case "answer":
    case "human-check":
      return `${runId}:${write.action}:${write.questionId}`;
    case "deny":
      return `${runId}:deny:${write.promptId}`;
    case "resume":
    case "cancel":
    case "retry":
    case "clear-todo":
    case "continue":
    case "merge":
      return `${runId}:${write.action}`;
  }
}

function requestOf(write: RunWrite, requestId: string): V1RunActionBody {
  switch (write.action) {
    case "answer":
      return {
        action: "answer",
        body: { requestId, questionId: write.questionId, answer: write.answer },
      };
    case "human-check":
      return {
        action: "human-check",
        body: {
          requestId,
          questionId: write.questionId,
          decision: write.decision,
          note: write.note,
        },
      };
    case "deny":
      return {
        action: "deny",
        body: { requestId, promptId: write.promptId, reason: write.reason },
      };
    case "resume":
    case "cancel":
    case "retry":
    case "clear-todo":
      return { action: write.action, body: { requestId } };
    case "continue":
      return { action: "continue", body: { requestId, message: write.message } };
    case "merge":
      return {
        action: "merge",
        body: { requestId, method: write.method, expectedHead: write.expectedHead },
      };
  }
}

function sessionFailure(failure: V1RunFailure): V1Failure | null {
  return failure.kind === "refused" || failure.kind === "invalid-request" ? null : failure;
}

function readFailure<Value>(failure: V1RunFailure): RunRead<Value> {
  return failure.kind === "refused" && failure.reason === "not-found"
    ? { kind: "not-found" }
    : { kind: "unavailable" };
}

function writeFailure(failure: V1RunFailure): RunWriteOutcome {
  if (failure.kind === "refused") return failure;
  if (failure.kind === "invalid-request") return { kind: "failed", cause: "invalid-request" };
  return { kind: "failed", cause: failure.kind === "unreachable" ? "unreachable" : "other" };
}

export interface RunPortSession {
  refresh(): Promise<void>;
  noteFailure(failure: V1Failure): void;
}

function waitBeforeResend(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, LOST_WRITE_RETRY_MS));
}

function isDefiniteAnswer(failure: V1RunFailure): boolean {
  return failure.kind === "refused" || failure.kind === "invalid-request";
}

export interface RunDetailCache {
  cachedRun(runId: string): CachedRunDetail | null;
  saveRun(detail: AppRunDetail, fetchedAt: number): void;
  forgetRun(runId: string): void;
}

export function createLiveRunPort(
  client: V1RunsClient,
  session: RunPortSession,
  wait: () => Promise<void> = waitBeforeResend,
  cache: RunDetailCache | null = null,
): RunPort {
  const ids = new RunRequestIds();
  const note = (failure: V1RunFailure) => {
    const relevant = sessionFailure(failure);
    if (relevant !== null) session.noteFailure(relevant);
  };
  return {
    detail: async (run) => {
      const reply = await client.runDetail(run.id);
      if (reply.ok) {
        cache?.saveRun(reply.data, Date.now());
        return { kind: "ok", value: reply.data };
      }
      note(reply.failure);
      const read = readFailure<AppRunDetail>(reply.failure);
      if (read.kind === "not-found") cache?.forgetRun(run.id);
      return read;
    },
    cachedDetail: (run) => cache?.cachedRun(run.id) ?? null,
    ticketLink: async (run) => {
      const reply = await client.ticketLink(run.id);
      if (reply.ok) return { kind: "ok", value: reply.data.url };
      if (reply.failure.kind === "token-rejected") session.noteFailure(reply.failure);
      return readFailure(reply.failure);
    },
    inputHistory: async (run) => {
      if (client.serverContractVersion() === null) {
        const probe = await client.runDetail(run.id);
        if (!probe.ok) {
          note(probe.failure);
          return readFailure(probe.failure);
        }
      }
      const contractVersion = client.serverContractVersion();
      if (contractVersion === null || contractVersion < INPUT_HISTORY_MIN_CONTRACT_VERSION) {
        return { kind: "unsupported" };
      }
      const reply = await client.inputHistory(run.id);
      if (reply.ok) return { kind: "ok", value: reply.data.items };
      if (reply.failure.kind === "token-rejected") session.noteFailure(reply.failure);
      return readFailure(reply.failure);
    },
    write: async (run, write, onConfirming) => {
      const slot = slotOf(run.id, write);
      let content = JSON.stringify(write);
      if (write.action === "resume") {
        const current = await client.runDetail(run.id);
        if (!current.ok) {
          note(current.failure);
          return writeFailure(current.failure);
        }
        content = JSON.stringify([write, current.data.pausedSince]);
      }
      const requestId = ids.idFor(slot, content);
      const request = requestOf(write, requestId);
      let reply = await client.runAction(run.id, request);
      const lostFirstReply = !reply.ok && reply.failure.kind === "unreachable";
      if (lostFirstReply) {
        onConfirming?.();
        await wait();
        reply = await client.runAction(run.id, request);
      }
      if (reply.ok) {
        ids.forget(slot);
        void session.refresh();
        return { kind: "sent" };
      }
      const { failure } = reply;
      note(failure);
      if (isDefiniteAnswer(failure)) ids.forget(slot);
      if (failure.kind === "refused") void session.refresh();
      if (failure.kind === "incompatible" || (lostFirstReply && !isDefiniteAnswer(failure))) {
        return { kind: "unconfirmed" };
      }
      return writeFailure(failure);
    },
  };
}

function demoInput(run: DashboardRun): AppRunDetail["input"] {
  if (run.state !== "waiting-for-input" || run.input === null) return null;
  const { input } = run;
  switch (input.kind) {
    case "question":
      return {
        kind: "question",
        questionId: input.questionId,
        lead: [input.summary],
        choices: input.choices.map((choice) => ({ text: choice, answer: choice })),
        after: [],
        answered: input.answered,
      };
    case "human-check":
    case "permission":
      return input;
    case "unknown":
      return { kind: "unknown" };
  }
}

function demoNextStep(run: DashboardRun): AppRunDetail["nextStep"] {
  switch (run.todoTag) {
    case "question":
    case "permission":
    case "human-check":
    case "disconnected":
    case "failed":
    case "needs-check":
    case "unknown":
      return run.todoTag;
    case "waiting-for-input":
      return "waiting-input";
    case null:
      return run.state === "paused" ? "paused" : "none";
  }
}

function demoPrState(
  run: DashboardRun,
): Pick<NonNullable<AppRunDetail["pullRequest"]>, "state" | "stateSince"> {
  if (run.state !== "ended") return { state: "open", stateSince: null };
  const state = run.prState === "none" ? "open" : run.prState;
  return {
    state,
    stateSince: state === "merged" ? { at: run.endedAt, agoMs: run.endedAgoMs } : null,
  };
}

function demoMerge(run: DashboardRun): NonNullable<AppRunDetail["pullRequest"]>["merge"] {
  if (run.pullRequest === null || demoPrState(run).state !== "open") return null;
  const conflict = run.pullRequest.problems.some((problem) => problem.kind === "conflict");
  return {
    methods: ["squash", "merge"],
    defaultMethod: "squash",
    blocked: conflict ? "conflict" : null,
    noPermission: false,
    headCommit: `demo-${run.id}`,
  };
}

function demoPrReadDiagnosis(run: DashboardRun): AppRunDetail["prReadDiagnosis"] {
  if (run.state !== "ended" || run.prReadError !== "no-access" || run.runner === null) return null;
  return {
    kind: "different",
    runner: run.runner.name,
    runnerLogin: "acme-dev",
    server: { kind: "gh", logins: ["acme-bot"] },
  };
}

function demoControl(run: DashboardRun): AppRunDetail["availableControl"] {
  if (run.cancelling || run.control?.status === "pending") return null;
  if (run.state === "running") return "pause";
  return run.state === "paused" ? "resume" : null;
}

export function demoRunDetail(run: DashboardRun): AppRunDetail {
  const ended = run.state === "ended" ? run : null;
  return {
    id: run.id,
    ticketKey: run.ticketKey,
    ticketTitle: run.ticketTitle,
    workspace: run.workspace,
    runner: run.runner,
    agent: run.agent,
    state: run.state,
    nextStep: demoNextStep(run),
    cancelling: run.cancelling,
    pausedSince: null,
    summary: {
      outcome: ended?.summary ?? null,
      agentResult: ended?.agentResult ?? null,
      report: null,
      startError: null,
    },
    pullRequest:
      run.pullRequest === null
        ? null
        : {
            displayId: run.pullRequest.displayId,
            url: run.pullRequest.url,
            ci: run.pullRequest.problems.some((problem) => problem.kind === "ci-failed")
              ? "failure"
              : "success",
            problems: run.pullRequest.problems,
            ...demoPrState(run),
            merge: demoMerge(run),
          },
    prReadError: ended?.prReadError ?? null,
    prReadDiagnosis: demoPrReadDiagnosis(run),
    input: demoInput(run),
    nextActions:
      run.todoTag === "failed" || ended?.summary === "failed"
        ? { retry: "available", continue: "available" }
        : { retry: "not-offered", continue: "not-offered" },
    executionMs: run.executionMs,
    trackerProject: run.trackerProject,
    availableControl: demoControl(run),
  };
}

const MINUTE_MS = 60_000;

export function demoInputHistory(now: number = Date.now()): AppInputHistoryItem[] {
  const handled = (minutesAgo: number) => ({
    handledAt: new Date(now - minutesAgo * MINUTE_MS).toISOString(),
    handledAgoMs: minutesAgo * MINUTE_MS,
  });
  return [
    {
      kind: "question",
      id: "demo-question-2",
      title: "CI 러너 라벨을 바꿀까요?",
      choices: ["바꾸기", "그대로 두기"],
      picked: null,
      written: "runs-on 만 맞춰 주세요",
      note: null,
      ...handled(4),
    },
    {
      kind: "permission",
      id: "demo-permission-2",
      detail: "rm -rf .turbo",
      outcome: "denied",
      denyReason: "캐시는 지우지 말아 주세요",
      ...handled(12),
    },
    {
      kind: "human-check",
      id: "demo-human-check-2",
      title: "미리보기 화면을 확인해 주세요",
      body: "미리보기 화면을 확인해 주세요\n\nCheck: 로그인 버튼, 빈 상태 문구",
      decision: "changes-requested",
      answer: "고쳐 주세요",
      note: "로그인 버튼이 안 보여요",
      ...handled(25),
    },
    {
      kind: "permission",
      id: "demo-permission-1",
      detail: "gh run rerun 1234",
      outcome: "allowed-on-runner",
      denyReason: null,
      ...handled(40),
    },
    {
      kind: "human-check",
      id: "demo-human-check-1",
      title: "설계 문서를 확인해 주세요",
      body: "설계 문서를 확인해 주세요",
      decision: "confirmed",
      answer: "확인했어요",
      note: null,
      ...handled(65),
    },
    {
      kind: "question",
      id: "demo-question-1",
      title: "브라우저 시험을 몇 개로 나눌까요?",
      choices: ["4개로 나누기", "2개 그대로"],
      picked: "4개로 나누기",
      written: null,
      note: "느린 파일부터 나눠 주세요",
      ...handled(90),
    },
  ];
}

export const demoRunPort: RunPort = {
  detail: (run) => Promise.resolve({ kind: "ok", value: demoRunDetail(run) }),
  ticketLink: () => Promise.resolve({ kind: "demo" }),
  inputHistory: () => Promise.resolve({ kind: "ok", value: demoInputHistory() }),
  write: () => Promise.resolve({ kind: "demo" }),
};
