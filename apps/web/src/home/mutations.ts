import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { QueryClient } from "@tanstack/react-query";
import type { RunControlOutcome } from "@ganger/app/run-control-view";
import { toRunId } from "@ganger/core";
import type { MergeMethod, RunId } from "@ganger/core";
import {
  ANSWER_REJECT_REASONS,
  DENY_REJECT_REASONS,
  okOrThrow,
  rejectedAs,
} from "../query/mutation-error";
import { withRunActionRequestId } from "../query/run-action-request-ids";
import { keysChangedByRunWrite } from "../runs/queries";
import {
  answerHumanCheck,
  answerQuestion,
  cancelRun,
  clearRunTodo,
  controlRun,
  denyPermission,
  getRunInputHistory,
  getRunPanelTimeline,
  getRunPrCommits,
  mergePullRequest,
} from "../server/functions";
import type { AnswerInput, ControlInput, DenyInput, HumanCheckInput } from "./home-screen";
import type { CommitsLoader, MergeHandler } from "./sheet-pr-tab";
import type { InputHistoryLoader } from "./sheet-input-history";
import type { PanelTimelineLoader } from "./sheet-timeline";

async function invalidateRunWrite(queryClient: QueryClient, runId: RunId): Promise<void> {
  await Promise.all(
    keysChangedByRunWrite(runId).map((queryKey) => queryClient.invalidateQueries({ queryKey })),
  );
}

export interface DashboardActions {
  onAnswer: (input: AnswerInput) => Promise<void>;
  onHumanCheck: (input: HumanCheckInput) => Promise<void>;
  onDeny: (input: DenyInput) => Promise<void>;
  onControl: (input: ControlInput) => Promise<RunControlOutcome>;
  onMerge: MergeHandler;
  onLoadCommits: CommitsLoader;
  onLoadInputHistory: InputHistoryLoader;
  onLoadTimeline: PanelTimelineLoader;
  onClearTodo: (runId: RunId) => Promise<void>;
  onCancel: (runId: RunId) => Promise<void>;
}

export function useDashboardActions(): DashboardActions {
  const queryClient = useQueryClient();
  const afterWrite = (runId: RunId) => invalidateRunWrite(queryClient, runId);
  const answer = useMutation({
    mutationFn: (input: AnswerInput) =>
      withRunActionRequestId(
        queryClient,
        input.runId,
        `answer:${input.questionId}`,
        input.answer,
        (requestId) =>
          rejectedAs(
            () => answerQuestion({ data: { ...input, requestId } }),
            ANSWER_REJECT_REASONS,
          ),
      ),
    onSuccess: (_result, input) => afterWrite(toRunId(input.runId)),
  });
  const humanCheck = useMutation({
    mutationFn: (input: HumanCheckInput) =>
      withRunActionRequestId(
        queryClient,
        input.runId,
        `human-check:${input.questionId}`,
        `${input.decision}:${input.note}`,
        (requestId) =>
          rejectedAs(
            () => answerHumanCheck({ data: { ...input, requestId } }),
            ANSWER_REJECT_REASONS,
          ),
      ),
    onSuccess: (_result, input) => afterWrite(toRunId(input.runId)),
  });
  const deny = useMutation({
    mutationFn: (input: DenyInput) =>
      rejectedAs(() => denyPermission({ data: input }), DENY_REJECT_REASONS),
    onSuccess: (_result, input) => afterWrite(toRunId(input.runId)),
  });
  const control = useMutation({
    mutationFn: (input: ControlInput): Promise<RunControlOutcome> =>
      withRunActionRequestId(
        queryClient,
        input.runId,
        "control",
        input.control,
        async (requestId) => {
          const result = await controlRun({ data: { ...input, requestId } });
          return result.ok ? "requested" : "state-changed";
        },
      ),
    onSuccess: (_outcome, input) => afterWrite(toRunId(input.runId)),
  });
  const merge = useMutation({
    mutationFn: (input: {
      runId: RunId;
      method: MergeMethod;
      expectedHead: string;
      pullRequestUrl: string | null;
    }) =>
      withRunActionRequestId(
        queryClient,
        input.runId,
        "merge-pr",
        `${input.method}:${input.expectedHead}:${input.pullRequestUrl ?? ""}`,
        (requestId) => mergePullRequest({ data: { ...input, requestId } }),
      ),
    onSettled: (_result, _error, input) => afterWrite(toRunId(input.runId)),
  });
  const clearTodo = useMutation({
    mutationFn: (runId: RunId) =>
      withRunActionRequestId(queryClient, runId, "clear-todo", "", async (requestId) => {
        const result = await clearRunTodo({ data: { runId, requestId } });
        if (!result.ok) throw new Error(result.reason);
      }),
    onSettled: (_result, _error, runId) => afterWrite(runId),
  });
  const cancel = useMutation({
    mutationFn: (runId: RunId) =>
      withRunActionRequestId(queryClient, runId, "cancel", "", async (requestId) =>
        okOrThrow<object, string>(await cancelRun({ data: { runId, requestId } })),
      ),
    onSettled: (_result, _error, runId) => afterWrite(runId),
  });
  return {
    onAnswer: async (input) => {
      await answer.mutateAsync(input);
    },
    onHumanCheck: async (input) => {
      await humanCheck.mutateAsync(input);
    },
    onDeny: async (input) => {
      await deny.mutateAsync(input);
    },
    onControl: (input) => control.mutateAsync(input),
    onMerge: (runId, method, expectedHead, pullRequestUrl) =>
      merge.mutateAsync({ runId, method, expectedHead, pullRequestUrl: pullRequestUrl ?? null }),
    onLoadCommits: (runId, pullRequestUrl) =>
      getRunPrCommits({ data: { runId, pullRequestUrl: pullRequestUrl ?? null } }),
    onLoadInputHistory: (runId) => getRunInputHistory({ data: { runId } }),
    onLoadTimeline: (runId) => getRunPanelTimeline({ data: { runId } }),
    onClearTodo: async (runId) => {
      await clearTodo.mutateAsync(runId);
    },
    onCancel: async (runId) => {
      await cancel.mutateAsync(runId);
    },
  };
}
