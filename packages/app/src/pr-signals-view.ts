import { summarizeRunOutcome } from "@ganger/core";
import type {
  CiState,
  MergeBlock,
  MergeMethod,
  PullRequestCheckState,
  TicketKey,
} from "@ganger/core";
import type { RunRecords, StoredRun } from "@ganger/db";
import { isWebUrl } from "./format/url.js";
import type { CiView } from "./run-detail/model.js";

export function toCiView(ci: CiState): CiView {
  const known: ReadonlyArray<CiView> = ["success", "failure", "pending", "none", "unavailable"];
  return known.find((value) => value === ci) ?? "unknown";
}

export interface PrSignalsView {
  ciFailed: boolean;
  checkTotal: number | null;
  failedCount: number;
  failedChecks: string[];
  checksTruncated: boolean;
  conflict: boolean | null;
  behindBy: number | null;
  checkedAt: string;
}

export function isStillReread(run: StoredRun, records: RunRecords): boolean {
  if (run.state !== "ended") return true;
  if (run.swarm !== null) return run.prState === "open" && records.laterPrState === null;
  return (
    run.prState === "open" &&
    records.laterPrState === null &&
    records.worktreeRemovedAt === null &&
    records.worktreeKept === null &&
    records.worktreeRemoveRequestedAt === null &&
    summarizeRunOutcome(run).worktree === "keep-until-pr-settles"
  );
}

export function prSignalsViewOf(run: StoredRun, records: RunRecords): PrSignalsView | null {
  const pr = records.pullRequest;
  if (pr === null || !isStillReread(run, records)) return null;
  const signals = pr.signals ?? null;
  const readWithCi = pr.signalsReadAt?.getTime() === pr.checkedAt.getTime();
  const checks = readWithCi && signals?.checkTotal != null ? signals : null;
  const lastKnownFailed = pr.ci === "unavailable" && signals?.ciFailed === true;
  const ciFailed = checks === null ? pr.ci === "failure" || lastKnownFailed : checks.ciFailed;
  if (signals === null) {
    if (!ciFailed) return null;
  } else if (!signals.open) {
    return null;
  }
  return {
    ciFailed,
    checkTotal: checks?.checkTotal ?? null,
    failedCount: checks?.failedCount ?? 0,
    failedChecks: [...(checks?.failedChecks ?? [])],
    checksTruncated: checks?.checksTruncated ?? false,
    conflict: signals?.conflict ?? null,
    behindBy: signals?.behindBy ?? null,
    checkedAt: (pr.signalsReadAt ?? pr.checkedAt).toISOString(),
  };
}

const SHORT_SHA_LENGTH = 7;

export interface PrCommitView {
  oid: string;
  shortSha: string;
  url: string | null;
  headline: string;
  author: string | null;
  committedAt: string;
  agoMs: number;
}

export function prDetailsOf(
  records: RunRecords,
  now: Date,
): { title: string | null; baseBranch: string | null; commits: PrCommitView[] } {
  const signals = records.pullRequest?.signals ?? null;
  return {
    title: signals?.title ?? null,
    baseBranch: signals?.baseBranch ?? null,
    commits: (signals?.commits ?? []).map((commit) => ({
      oid: commit.oid,
      shortSha: commit.oid.slice(0, SHORT_SHA_LENGTH),
      url: isWebUrl(commit.url) ? commit.url : null,
      headline: commit.headline,
      author: commit.author,
      committedAt: commit.committedAt,
      agoMs: Math.max(0, now.getTime() - new Date(commit.committedAt).getTime()),
    })),
  };
}

export interface MergeView {
  methods: MergeMethod[];
  defaultMethod: MergeMethod;
  blocked: MergeBlock | null;
  noPermission: boolean;
  headCommit: string;
}

export function mergeViewOf(run: StoredRun, records: RunRecords): MergeView | null {
  const signals = records.pullRequest?.signals ?? null;
  if (signals === null || !signals.open || !isStillReread(run, records)) return null;
  const merge = signals.merge;
  if (merge === undefined || merge.defaultMethod === null || merge.methods.length === 0) {
    return null;
  }
  return {
    methods: [...merge.methods],
    defaultMethod: merge.defaultMethod,
    blocked: merge.blocked,
    noPermission: merge.canWrite === false || signals.mergeDeniedAt !== undefined,
    headCommit: signals.headCommit,
  };
}

export function settledPrStateOf(
  records: RunRecords,
): { state: "merged" | "closed"; at: Date | null } | null {
  const signals = records.pullRequest?.signals ?? null;
  const settled = signals?.settled;
  if (signals === null || signals.open || settled === undefined) return null;
  return { state: settled.state, at: settled.at === null ? null : new Date(settled.at) };
}

export interface PrCheckView {
  name: string;
  state: PullRequestCheckState | "unknown";
  url: string | null;
}

export interface PrChecksView {
  items: PrCheckView[];
  total: number;
}

export function prChecksViewOf(
  run: StoredRun,
  records: RunRecords,
  { takenOver, settled }: { takenOver: boolean; settled: boolean },
): PrChecksView | null {
  const pr = records.pullRequest;
  const signals = pr?.signals ?? null;
  if (pr === null || signals?.checks === undefined) return null;
  if (!settled) {
    const readWithCi = pr.signalsReadAt?.getTime() === pr.checkedAt.getTime();
    if (takenOver || !signals.open || !readWithCi || !isStillReread(run, records)) return null;
  }
  return {
    items: signals.checks.map(({ name, state, url }) => ({
      name,
      state,
      url: url !== null && isWebUrl(url) ? url : null,
    })),
    total: Math.max(signals.checkTotal ?? 0, signals.checks.length),
  };
}

export interface PrStatusInput {
  state: "open" | "merged" | "closed";
  settledAt: string | null;
  settledAgoMs: number | null;
  ci: CiView;
  signals: PrSignalsView | null;
  merge: MergeView | null;
  checks?: PrChecksView | null;
}

export interface PrCheckGroups {
  unsettled: PrCheckView[];
  passed: PrCheckView[];
  total: number | null;
  hidden: number;
}

export function prCheckGroupsOf(pr: PrStatusInput): PrCheckGroups | null {
  const checks = pr.checks ?? null;
  if (checks !== null) {
    const items = pr.state === "open" ? checks.items : checks.items.map(withoutStalePendingState);
    const inState = (state: PrCheckView["state"]) => items.filter((check) => check.state === state);
    return {
      unsettled: [...inState("fail"), ...inState("pending"), ...inState("unknown")],
      passed: inState("pass"),
      total: checks.total,
      hidden: checks.total - checks.items.length,
    };
  }
  if (pr.state !== "open" || pr.signals === null) return null;
  const { failedChecks, checkTotal } = pr.signals;
  if (failedChecks.length === 0 && checkTotal === null) return null;
  return {
    unsettled: failedChecks.map((name) => ({ name, state: "fail", url: null })),
    passed: [],
    total: checkTotal,
    hidden: 0,
  };
}

function withoutStalePendingState(check: PrCheckView): PrCheckView {
  return check.state === "pending" ? { ...check, state: "unknown" } : check;
}

export type PrCiResult = "failed" | "passed" | "pending" | "none" | "unknown";

export function prCiResultOf(pr: Pick<PrStatusInput, "ci" | "signals">): PrCiResult {
  if (pr.signals?.ciFailed === true) return "failed";
  switch (pr.ci) {
    case "success":
      return "passed";
    case "failure":
      return pr.signals?.checkTotal == null ? "unknown" : "passed";
    case "pending":
    case "none":
      return pr.ci;
    case "unavailable":
    case "unknown":
      return "unknown";
  }
}

export type PrStatus =
  | { kind: "merged"; at: string | null; agoMs: number | null }
  | { kind: "closed" }
  | { kind: "conflict"; ciFailed: boolean; failedCount: number }
  | { kind: "ci-failed"; failedCount: number; atLeast: boolean; names: string[] }
  | { kind: "behind" }
  | { kind: "draft" }
  | {
      kind: "ci-pending";
      pendingCount: number;
      atLeast: boolean;
      effect: "blocks" | "free" | "unknown";
    }
  | { kind: "rules" }
  | { kind: "ready" | "unknown"; ci: PrCiResult; checkTotal: number | null; conflictFree: boolean };

export function prStatusOf(pr: PrStatusInput): PrStatus {
  if (pr.state === "closed") return { kind: "closed" };
  if (pr.state === "merged") return { kind: "merged", at: pr.settledAt, agoMs: pr.settledAgoMs };
  const { signals, merge } = pr;
  const blocked = merge?.blocked ?? null;
  const ci = prCiResultOf(pr);
  const failedCount = signals?.failedCount ?? 0;
  if (signals?.conflict === true || blocked === "conflict") {
    return { kind: "conflict", ciFailed: ci === "failed", failedCount };
  }
  if (ci === "failed") {
    return {
      kind: "ci-failed",
      failedCount,
      atLeast: signals?.checksTruncated ?? false,
      names: signals?.failedChecks ?? [],
    };
  }
  if (blocked === "behind" || blocked === "draft") return { kind: blocked };
  const conflictFree = signals?.conflict === false;
  if (ci === "pending") {
    const pendingCount = pr.checks?.items.filter((check) => check.state === "pending").length ?? 0;
    return {
      kind: "ci-pending",
      pendingCount,
      atLeast: signals?.checksTruncated === true,
      effect: blocked === "rules" ? "blocks" : merge !== null && conflictFree ? "free" : "unknown",
    };
  }
  if (blocked === "rules") return { kind: "rules" };
  return {
    kind: merge !== null && conflictFree ? "ready" : "unknown",
    ci,
    checkTotal: signals?.checkTotal ?? null,
    conflictFree,
  };
}

export function prTitleWithoutKey(title: string, ticketKey: TicketKey): string {
  const prefix = `[${ticketKey}]`;
  const trimmed = title.trimStart();
  if (!trimmed.toUpperCase().startsWith(prefix.toUpperCase())) return title;
  const rest = trimmed.slice(prefix.length).trim();
  return rest === "" ? title : rest;
}
