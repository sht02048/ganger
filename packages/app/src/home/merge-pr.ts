import {
  AdapterError,
  MERGE_METHODS,
  MERGE_REJECTIONS,
  pullRequestRecord,
  toRunActionRequestId,
  toPrState,
  toRunId,
} from "@ganger/core";
import type {
  AdapterRegistry,
  CodeHost,
  PullRequestId,
  PullRequestSnapshot,
  RepoRef,
  RunId,
} from "@ganger/core";
import {
  getRunWithRecords,
  listCodeHostConnections,
  listRunPullRequests,
  listRunQuestions,
  recordMergeDenied,
  recordRunActionRequest,
  recordRunPullRequestMergeDenied,
  recordRunPullRequestRead,
  runActionRequestStatus,
  updateRunRecords,
  worktreeTakenOverBy,
} from "@ganger/db";
import type {
  Database,
  PullRequestRecord,
  RunActionRequest,
  RunPullRequestRead,
  RunRecords,
  SecretBox,
  StoredRun,
} from "@ganger/db";
import { log } from "@ganger/log";
import { z } from "zod";
import { AnswerRejectedError, submitHumanCheckAnswer } from "./actions.js";

export const MERGE_PR_ACTION = "merge-pr";

export const HUMAN_CHECK_MERGED_NOTE = "운영자가 PR을 머지했어요";

export const MERGE_PR_REJECTIONS = [
  ...MERGE_REJECTIONS,
  "no-pull-request",
  "no-code-host",
  "unauthorized",
  "rate-limited",
  "network",
  "superseded",
  "request-reused",
] as const;

export type MergePrRejection = (typeof MERGE_PR_REJECTIONS)[number];

export type MergePrResult =
  | { ok: true; replayed: boolean }
  | { ok: false; reason: MergePrRejection; message: string | null };

export const mergePrInput = z.object({
  runId: z.string().min(1).max(200),
  method: z.enum(MERGE_METHODS).nullable(),
  expectedHead: z.string().min(1).max(200).nullable(),
  requestId: z.string().min(16).max(64),
  pullRequestUrl: z.string().min(1).max(2000).nullable().default(null),
});

export type MergePrInput = z.input<typeof mergePrInput>;

export interface MergePrContext {
  db: Database;
  secretBox: SecretBox;
  registry: AdapterRegistry;
}

const inFlight = new Map<string, Promise<MergePrResult>>();

export function mergeRunPullRequest(
  context: MergePrContext,
  input: MergePrInput,
  now: () => Date,
): Promise<MergePrResult> {
  const key = JSON.stringify([
    input.runId,
    input.requestId,
    input.method,
    input.pullRequestUrl ?? null,
  ]);
  const running = inFlight.get(key);
  if (running !== undefined) return running;
  const merging = mergeOnce(context, input, now).finally(() => inFlight.delete(key));
  inFlight.set(key, merging);
  return merging;
}

function rejected(reason: MergePrRejection, message: string | null = null): MergePrResult {
  return { ok: false, reason, message };
}

async function mergeOnce(
  context: MergePrContext,
  input: MergePrInput,
  now: () => Date,
): Promise<MergePrResult> {
  const { db } = context;
  const runId = toRunId(input.runId);
  const found = getRunWithRecords(db, runId);
  if (found === null) return rejected("not-found");
  const request: RunActionRequest = {
    runId,
    requestId: toRunActionRequestId(input.requestId),
    action: MERGE_PR_ACTION,
    payload:
      input.pullRequestUrl == null
        ? [input.method ?? ""]
        : [input.method ?? "", input.pullRequestUrl],
  };
  const status = runActionRequestStatus(db, request);
  if (status === "reused") return rejected("request-reused");
  if (status === "handled") return { ok: true, replayed: true };
  if (worktreeTakenOverBy(db, runId) !== null) return rejected("superseded");

  const target = mergeTargetOf(db, found, input.pullRequestUrl ?? null);
  const pr = target.pullRequest;
  if (pr === null) return rejected("no-pull-request");
  const signals = pr.signals ?? null;
  if (signals !== null && !signals.open) return rejected("not-open");
  const method = input.method ?? signals?.merge?.defaultMethod ?? null;
  const allowed = signals?.merge?.methods;
  if (method !== null && allowed !== undefined && !allowed.includes(method)) {
    return rejected("method-not-allowed");
  }
  const host =
    target.teamUrl === null
      ? codeHostFor(context, (codeHost) => codeHost.repoOf(found.run.runnerProject))
      : codeHostFor(context, (codeHost) => codeHost.pullRequestOfUrl(pr.url)?.repo ?? null);
  if (host === null) return rejected("no-code-host");

  let outcome;
  try {
    outcome = await host.codeHost.mergePullRequest(host.repo, pr.id, {
      method,
      expectedHead: input.expectedHead ?? signals?.headCommit ?? null,
    });
  } catch (error) {
    return rejected(remoteFailureOf(error));
  }
  const at = now();
  if (!outcome.ok) {
    if (outcome.reason === "no-write-access") target.deny(at);
    await rereadPullRequest(host, target, pr.id, at, null).catch(() => undefined);
    return rejected(outcome.reason, outcome.message);
  }
  recordRunActionRequest(db, request, at);
  answerWaitingHumanCheck(db, runId, at);
  await rereadPullRequest(host, target, pr.id, at, pr).catch(() => undefined);
  return { ok: true, replayed: false };
}

interface MergeTarget {
  teamUrl: string | null;
  pullRequest: PullRequestRecord | null;
  store: (record: PullRequestRecord, state: RunPullRequestRead["state"]) => void;
  deny: (at: Date) => void;
}

function mergeTargetOf(
  db: Database,
  { run, records }: { run: StoredRun; records: RunRecords },
  requestedUrl: string | null,
): MergeTarget {
  if (run.swarm === null) {
    return {
      teamUrl: null,
      pullRequest: records.pullRequest,
      store: (pullRequest) => updateRunRecords(db, run.id, { pullRequest }),
      deny: (at) => recordMergeDenied(db, run.id, at),
    };
  }
  const url = requestedUrl ?? records.pullRequest?.url ?? "";
  const stored = listRunPullRequests(db, run.id).find((pr) => pr.url === url)?.read ?? null;
  return {
    teamUrl: url,
    pullRequest: stored?.record ?? null,
    store: (record, state) =>
      recordRunPullRequestRead(db, run.id, url, {
        state,
        headBranch: stored?.headBranch ?? null,
        record: { ...record, url },
      }),
    deny: (at) => recordRunPullRequestMergeDenied(db, run.id, url, at),
  };
}

interface FoundCodeHost {
  codeHost: CodeHost;
  repo: RepoRef;
}

function codeHostFor(
  context: MergePrContext,
  repoIn: (codeHost: CodeHost) => RepoRef | null,
): FoundCodeHost | null {
  for (const connection of listCodeHostConnections(context.db, context.secretBox)) {
    let codeHost: CodeHost;
    try {
      codeHost = context.registry.createCodeHost(connection.kind, {
        config: connection.config,
        secrets: connection.secrets,
      });
    } catch {
      continue;
    }
    const repo = repoIn(codeHost);
    if (repo !== null) return { codeHost, repo };
  }
  return null;
}

const remoteDetail = z.object({ kind: z.enum(["unauthorized", "rate-limited", "not-found"]) });

function remoteFailureOf(error: unknown): MergePrRejection {
  if (!(error instanceof AdapterError)) return "network";
  const detail = remoteDetail.safeParse(error.detail);
  return detail.success ? detail.data.kind : "network";
}

async function rereadPullRequest(
  host: FoundCodeHost,
  target: MergeTarget,
  prId: PullRequestId,
  at: Date,
  merged: NonNullable<RunRecords["pullRequest"]> | null,
): Promise<void> {
  const operatorMerged = merged === null ? {} : { operatorMergedAt: at.toISOString() };
  const read = await host.codeHost.getPullRequest(host.repo, prId).catch(() => null);
  if (read !== null && (merged === null || read.state === "merged")) {
    const state = toPrState(read.state);
    if (state === "none") return;
    target.store(pullRequestRecord(read, at, operatorMerged), state);
    return;
  }
  if (merged === null) return;
  const { openedAt: _assumedOpenedAt, ...assumed } = pullRequestRecord(
    assumedMerged(merged, at),
    at,
    operatorMerged,
  );
  target.store(assumed, "merged");
}

function assumedMerged(
  stored: NonNullable<RunRecords["pullRequest"]>,
  at: Date,
): PullRequestSnapshot {
  const signals = stored.signals ?? null;
  return {
    id: stored.id,
    displayId: stored.displayId,
    url: stored.url,
    title: signals?.title ?? "",
    body: "",
    state: "merged",
    createdAt: at,
    mergedAt: at,
    headBranch: "",
    sourceRepo: null,
    headCommit: signals?.headCommit ?? stored.headCommit ?? "",
    baseBranch: signals?.baseBranch ?? "",
    ci: stored.ci,
    signals: null,
  };
}

function answerWaitingHumanCheck(db: Database, runId: RunId, at: Date): void {
  const waiting = listRunQuestions(db, runId).filter(
    (question) => question.kind === "human-check" && question.answer === null,
  );
  for (const check of waiting) {
    try {
      submitHumanCheckAnswer(
        db,
        { runId, questionId: check.id, decision: "confirmed", note: HUMAN_CHECK_MERGED_NOTE },
        at,
      );
    } catch (error) {
      if (!(error instanceof AnswerRejectedError)) {
        log().warn("run.merge_human_check_answer_failed", { runId, error });
      }
    }
  }
}
