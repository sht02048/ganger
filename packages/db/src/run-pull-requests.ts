import type { PrReadError, ReadPrState, RunId } from "@ganger/core";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { recordRunChange } from "./change-events.js";
import { inTransaction } from "./database.js";
import type { Database } from "./database.js";
import { updateRunRecords, withStoredDetails } from "./runs.js";
import type { PullRequestRecord } from "./runs.js";
import { runPullRequests } from "./schema.js";

export interface RunPullRequestRead {
  state: Exclude<ReadPrState, "none">;
  headBranch: string | null;
  record: PullRequestRecord;
}

export interface StoredRunPullRequest {
  url: string;
  read: RunPullRequestRead | null;
  readError: PrReadError | null;
}

type Row = typeof runPullRequests.$inferSelect;

function toStored(row: Row): StoredRunPullRequest {
  return {
    url: row.url,
    readError: row.readError,
    read:
      row.state === null || row.pullRequestId === null || row.checkedAt === null
        ? null
        : {
            state: row.state,
            headBranch: row.headBranch,
            record: {
              id: row.pullRequestId,
              displayId: row.displayId ?? "",
              url: row.url,
              ci: row.ciState ?? "none",
              checkedAt: row.checkedAt,
              signals: row.signals,
              signalsReadAt: row.signalsReadAt,
              openedAt: row.openedAt,
              mergedAt: row.mergedAt,
            },
          },
  };
}

export function listRunPullRequests(db: Database, runId: RunId): StoredRunPullRequest[] {
  return pullRequestsOfRuns(db, [runId]).get(runId) ?? [];
}

export function pullRequestsOfRuns(
  db: Database,
  runIds: ReadonlyArray<RunId>,
): Map<RunId, StoredRunPullRequest[]> {
  const byRun = new Map<RunId, StoredRunPullRequest[]>();
  if (runIds.length === 0) return byRun;
  const rows = db
    .select()
    .from(runPullRequests)
    .where(inArray(runPullRequests.runId, [...runIds]))
    .orderBy(asc(runPullRequests.runId), asc(runPullRequests.position))
    .all();
  for (const row of rows) {
    const list = byRun.get(row.runId) ?? [];
    list.push(toStored(row));
    byRun.set(row.runId, list);
  }
  return byRun;
}

export function addRunPullRequests(db: Database, runId: RunId, urls: ReadonlyArray<string>): void {
  inTransaction(db, () => {
    const known = new Set(listRunPullRequests(db, runId).map((pr) => pr.url));
    const added = [...new Set(urls)].filter((url) => !known.has(url));
    if (added.length === 0) return;
    db.insert(runPullRequests)
      .values(added.map((url, index) => ({ runId, url, position: known.size + index })))
      .run();
    recordRunChange(db, runId);
  });
}

function rowOf(db: Database, runId: RunId, url: string): Row | undefined {
  return db.select().from(runPullRequests).where(keyOf(runId, url)).get();
}

function keyOf(runId: RunId, url: string) {
  return and(eq(runPullRequests.runId, runId), eq(runPullRequests.url, url));
}

export function recordRunPullRequestRead(
  db: Database,
  runId: RunId,
  url: string,
  read: RunPullRequestRead,
): void {
  inTransaction(db, () => {
    const before = rowOf(db, runId, url);
    if (before === undefined) return;
    const { record } = read;
    const stored = { prId: before.pullRequestId, prSignals: before.signals };
    const sameHead =
      before.pullRequestId === record.id && before.signals?.headCommit === record.headCommit;
    const signals =
      record.signals == null
        ? sameHead
          ? { signals: before.signals, signalsReadAt: before.signalsReadAt }
          : { signals: null, signalsReadAt: null }
        : {
            signals: withStoredDetails(stored, record, record.signals),
            signalsReadAt: record.checkedAt,
          };
    db.update(runPullRequests)
      .set({
        pullRequestId: record.id,
        displayId: record.displayId,
        ciState: record.ci,
        ...signals,
        checkedAt: record.checkedAt,
        openedAt: record.openedAt ?? before.openedAt,
        mergedAt: record.mergedAt ?? before.mergedAt,
        headBranch: read.headBranch ?? before.headBranch,
        state: read.state,
        readError: null,
      })
      .where(keyOf(runId, url))
      .run();
    recordIfVisible(db, runId, before);
    updateRunRecords(db, runId, {
      pullRequest: leadingPullRequest(listRunPullRequests(db, runId)),
    });
  });
}

function leadingPullRequest(prs: ReadonlyArray<StoredRunPullRequest>): PullRequestRecord | null {
  const reads = prs.flatMap((pr) => (pr.read === null ? [] : [pr.read]));
  const leading =
    reads.find((read) => read.state === "open") ??
    reads.find((read) => read.state === "closed") ??
    reads.at(-1);
  return leading?.record ?? null;
}

export function recordRunPullRequestReadError(
  db: Database,
  runId: RunId,
  url: string,
  readError: PrReadError,
): void {
  inTransaction(db, () => {
    const before = rowOf(db, runId, url);
    if (before === undefined) return;
    db.update(runPullRequests).set({ readError }).where(keyOf(runId, url)).run();
    recordIfVisible(db, runId, before);
  });
}

export function recordRunPullRequestMergeDenied(
  db: Database,
  runId: RunId,
  url: string,
  at: Date,
): void {
  inTransaction(db, () => {
    const before = rowOf(db, runId, url);
    if (before?.signals == null) return;
    db.update(runPullRequests)
      .set({ signals: { ...before.signals, mergeDeniedAt: at.toISOString() } })
      .where(keyOf(runId, url))
      .run();
    recordIfVisible(db, runId, before);
  });
}

export function clearPullRequestMergeDenials(db: Database): number {
  const denied = db
    .select()
    .from(runPullRequests)
    .where(sql`json_extract(${runPullRequests.signals}, '$.mergeDeniedAt') IS NOT NULL`)
    .all();
  for (const row of denied) {
    if (row.signals === null) continue;
    const { mergeDeniedAt: _cleared, ...signals } = row.signals;
    db.update(runPullRequests).set({ signals }).where(keyOf(row.runId, row.url)).run();
    recordRunChange(db, row.runId);
  }
  return denied.length;
}

function recordIfVisible(db: Database, runId: RunId, before: Row): void {
  const after = rowOf(db, runId, before.url);
  if (after !== undefined && visibleOf(before) !== visibleOf(after)) recordRunChange(db, runId);
}

function visibleOf({ checkedAt: _checkedAt, signalsReadAt: _signalsReadAt, ...row }: Row): string {
  return JSON.stringify(row);
}
