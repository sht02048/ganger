import { pullRequestRecord, teamPrState, teamPullRequestUrls, toPrState } from "@ganger/core";
import type { CodeHost, PrReadError, ReadPrState, TeamStatus } from "@ganger/core";
import {
  addRunPullRequests,
  listRunPullRequests,
  recordRunPullRequestRead,
  recordRunPullRequestReadError,
} from "@ganger/db";
import type { StoredRun, StoredRunPullRequest } from "@ganger/db";
import { prReadErrorOf, tryWrite } from "./context.js";
import type { TickContext } from "./context.js";

export type TeamPrRead = { prState: ReadPrState } | { prState: "unknown"; error: PrReadError };

export function addTeamPullRequests(
  context: TickContext,
  run: StoredRun,
  status: TeamStatus,
): void {
  const known = listRunPullRequests(context.db, run.id).map((pr) => pr.url);
  const urls = teamPullRequestUrls(known, status);
  if (urls.length === known.length) return;
  const codeHosts = codeHostsOf(context, run);
  const keys = new Set(known.map((url) => pullRequestKey(codeHosts, url)));
  const added = urls.filter((url) => {
    if (known.includes(url)) return false;
    const key = pullRequestKey(codeHosts, url);
    if (keys.has(key)) return false;
    keys.add(key);
    return true;
  });
  addRunPullRequests(context.db, run.id, added);
}

export async function readTeamPullRequests(
  context: TickContext,
  run: StoredRun,
): Promise<TeamPrRead> {
  const unsettled = listRunPullRequests(context.db, run.id).filter(
    (pr) => pr.read?.state !== "merged",
  );
  if (unsettled.length > 0) {
    const codeHosts = codeHostsOf(context, run);
    for (const pr of unsettled) await readTeamPullRequest(context, run, codeHosts, pr);
  }
  return teamPrReadOf(listRunPullRequests(context.db, run.id));
}

function teamPrReadOf(prs: ReadonlyArray<StoredRunPullRequest>): TeamPrRead {
  const unread = prs.find((pr) => pr.read === null);
  if (unread !== undefined) return { prState: "unknown", error: unread.readError ?? "other" };
  return { prState: teamPrState(prs.flatMap((pr) => (pr.read === null ? [] : [pr.read.state]))) };
}

async function readTeamPullRequest(
  context: TickContext,
  run: StoredRun,
  codeHosts: ReadonlyArray<CodeHost>,
  pr: StoredRunPullRequest,
): Promise<void> {
  const fail = (readError: PrReadError, error?: unknown): void => {
    context.logger.warn("run.pr_read_failed", { runId: run.id, reason: readError, error });
    tryWrite(context, run.id, () =>
      recordRunPullRequestReadError(context.db, run.id, pr.url, readError),
    );
  };
  const found = locatePullRequest(codeHosts, pr.url);
  if (found === null) {
    fail("other");
    return;
  }
  try {
    const snapshot = await found.codeHost.getPullRequest(found.repo, found.id);
    if (snapshot === null) {
      fail("no-access");
      return;
    }
    const state = toPrState(snapshot.state);
    tryWrite(context, run.id, () =>
      recordRunPullRequestRead(context.db, run.id, pr.url, {
        state: state === "none" ? "open" : state,
        headBranch: snapshot.headBranch,
        record: pullRequestRecord(snapshot, context.now()),
      }),
    );
  } catch (error) {
    fail(prReadErrorOf(error), error);
  }
}

function codeHostsOf(context: TickContext, run: StoredRun): CodeHost[] {
  return [
    ...context.adapters.allCodeHosts(context.db, (codeHostConnectionId, error) => {
      context.logger.warn("run.code_host_adapter_failed", {
        runId: run.id,
        codeHostConnectionId,
        error,
      });
    }),
  ];
}

function locatePullRequest(codeHosts: ReadonlyArray<CodeHost>, url: string) {
  for (const codeHost of codeHosts) {
    const found = codeHost.pullRequestOfUrl(url);
    if (found !== null) return { codeHost, ...found };
  }
  return null;
}

function pullRequestKey(codeHosts: ReadonlyArray<CodeHost>, url: string): string {
  const found = locatePullRequest(codeHosts, url);
  return found === null ? url : `${found.repo}#${found.id}`;
}
