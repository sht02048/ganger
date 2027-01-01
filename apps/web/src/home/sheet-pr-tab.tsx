import * as stylex from "@stylexjs/stylex";
import {
  CheckRunList,
  CommitHistory,
  MergeButton,
  PrCard,
  Tab,
  TabPanel,
  Tabs,
  Text,
  TextLink,
  showToast,
} from "@ganger/ui";
import type { CommitHistoryLoad, PrCardStatus } from "@ganger/ui";
import { space } from "@ganger/ui/tokens.stylex";
import { useEffect, useRef, useState } from "react";
import { useTranslations } from "use-intl";
import type { MergePrResult } from "@ganger/app/home/merge-pr";
import type {
  HomeCommitSummary,
  HomePullRequest,
  HomeRun,
  HomeTeamPullRequest,
} from "@ganger/app/home/model";
import { isWebUrl } from "@ganger/app/format/url";
import { prCheckGroupsOf, prStatusOf, prTitleWithoutKey } from "@ganger/app/pr-signals-view";
import type {
  MergeView,
  PrCheckGroups,
  PrCheckView,
  PrCommitView,
  PrStatus,
} from "@ganger/app/pr-signals-view";
import type { MergeBlock, MergeMethod, RunId } from "@ganger/core";
import { useTime } from "../format/time";
import { usePrReadDiagnosisText } from "../pr-read-diagnosis";

const GITHUB_TOKEN_SETTINGS_HREF = "/settings/connections#github";

export type MergeHandler = (
  runId: RunId,
  method: MergeMethod,
  expectedHead: string,
  pullRequestUrl?: string,
) => Promise<MergePrResult>;

export type CommitsLoader = (
  runId: RunId,
  pullRequestUrl?: string,
) => Promise<PrCommitView[] | null>;

export function PrTabContent({
  run,
  onMerge,
  onLoadCommits,
}: {
  run: HomeRun;
  onMerge: MergeHandler;
  onLoadCommits: CommitsLoader;
}) {
  const pr = run.pullRequest;
  const team = run.teamPullRequests ?? [];
  const columnRef = useRef<HTMLDivElement>(null);
  if (team.length > 0) {
    return (
      <div ref={columnRef} tabIndex={-1} {...stylex.props(styles.column)}>
        {team.map((entry) => (
          <TeamPullRequest
            key={entry.url}
            run={run}
            entry={entry}
            onMerge={onMerge}
            onMerged={() => columnRef.current?.focus()}
            onLoadCommits={onLoadCommits}
          />
        ))}
      </div>
    );
  }
  return (
    <div ref={columnRef} tabIndex={-1} {...stylex.props(styles.column)}>
      {pr === null ? (
        <NoPullRequest run={run} />
      ) : (
        <>
          <PullRequestCard
            key={pr.displayId}
            run={run}
            pr={pr}
            onMerge={onMerge}
            onMerged={() => columnRef.current?.focus()}
          />
          <PrSubTabs runId={run.id} pr={pr} onLoadCommits={onLoadCommits} />
        </>
      )}
    </div>
  );
}

function TeamPullRequest({
  run,
  entry,
  onMerge,
  onMerged,
  onLoadCommits,
}: {
  run: HomeRun;
  entry: HomeTeamPullRequest;
  onMerge: MergeHandler;
  onMerged: () => void;
  onLoadCommits: CommitsLoader;
}) {
  const t = useTranslations("home.sheet");
  const { pullRequest: pr, url, displayId } = entry;
  return (
    <section
      aria-label={t("openPr", { pr: displayId })}
      data-team-pr=""
      {...stylex.props(styles.block)}
    >
      {pr === null ? (
        <div {...stylex.props(styles.empty)}>
          <Text variant="body">
            {isWebUrl(url) ? (
              <TextLink href={url} external>
                {displayId}
              </TextLink>
            ) : (
              displayId
            )}
          </Text>
          <Text variant="ui" tone="muted" as="p">
            {t(entry.readError === null ? "pr.reading" : "pr.unread")}
          </Text>
        </div>
      ) : (
        <>
          <PullRequestCard
            run={run}
            pr={pr}
            onMerge={(runId, method, head) => onMerge(runId, method, head, url)}
            onMerged={onMerged}
          />
          <PrSubTabs runId={run.id} pr={pr} onLoadCommits={(runId) => onLoadCommits(runId, url)} />
        </>
      )}
    </section>
  );
}

function PullRequestCard({
  run,
  pr,
  onMerge,
  onMerged,
}: {
  run: HomeRun;
  pr: HomePullRequest;
  onMerge: MergeHandler;
  onMerged: () => void;
}) {
  const t = useTranslations("home.sheet");
  const status = prStatusOf(pr);
  const statusText = usePrStatusText(pr);
  const open = pr.state === "open";
  const behindBy = open ? (pr.signals?.behindBy ?? 0) : 0;
  const merge = open ? pr.merge : null;
  return (
    <PrCard
      title={pr.title === null ? pr.displayId : prTitleWithoutKey(pr.title, run.ticketKey)}
      number={pr.displayId}
      branches={branchesText(pr, (head, base) => t("pr.branches", { head, base }))}
      href={pr.url}
      linkLabel={`${t("openPr", { pr: pr.displayId })} (${t("newTab")})`}
      status={statusText(status)}
      clear={open && pr.signals?.conflict === false ? t("pr.noConflict") : null}
      note={behindBy > 0 ? t("pr.behind", { count: behindBy }) : null}
      {...(merge === null
        ? {}
        : {
            action: (
              <MergeControl
                runId={run.id}
                merge={merge}
                status={status}
                onMerge={onMerge}
                onMerged={onMerged}
              />
            ),
          })}
      {...(merge?.noPermission === true ? { help: <NoMergePermission /> } : {})}
    />
  );
}

function usePrStatusText(pr: HomePullRequest): (status: PrStatus) => PrCardStatus {
  const t = useTranslations("home.sheet.pr.status");
  const { ago } = useTime();
  return (status) => {
    switch (status.kind) {
      case "merged":
        return {
          tone: "merged",
          title: t("merged"),
          detail: status.at === null || status.agoMs === null ? null : ago(status.at, status.agoMs),
        };
      case "closed":
        return { tone: "notice", title: t("closed") };
      case "conflict":
        return {
          tone: "problem",
          title: t("conflict"),
          detail: joined([
            pr.baseBranch === null
              ? t("conflictDetailNoBase")
              : t("conflictDetail", { base: pr.baseBranch }),
            !status.ciFailed
              ? null
              : status.failedCount === 0
                ? t("conflictCiFailed")
                : t("conflictCiFailedCount", { count: status.failedCount }),
          ]),
        };
      case "ci-failed":
        return {
          tone: "problem",
          title:
            status.failedCount === 0
              ? t("ciFailed")
              : t(status.atLeast ? "ciFailedAtLeast" : "ciFailedCount", {
                  count: status.failedCount,
                }),
          detail: status.names.length === 0 ? null : status.names.join(", "),
        };
      case "behind":
      case "draft":
      case "rules":
        return { tone: "notice", title: t(status.kind), detail: t(`${status.kind}Detail`) };
      case "ci-pending":
        return {
          tone: "waiting",
          title:
            status.pendingCount === 0
              ? t("ciPending")
              : t(status.atLeast ? "ciPendingAtLeast" : "ciPendingCount", {
                  count: status.pendingCount,
                }),
          detail:
            status.effect === "unknown"
              ? null
              : t(status.effect === "blocks" ? "ciPendingBlocks" : "ciPendingFree"),
        };
      case "ready":
      case "unknown":
        return {
          tone: status.kind === "ready" ? "ready" : "notice",
          title: t(status.kind),
          detail: joined([
            status.ci === "passed"
              ? status.checkTotal === null
                ? t("ciPassed")
                : t("ciPassedCount", { count: status.checkTotal })
              : t(status.ci === "none" ? "ciNone" : "ciUnknown"),
            status.conflictFree ? t("noConflict") : null,
          ]),
        };
    }
  };
}

function joined(parts: ReadonlyArray<string | null>): string {
  return parts.filter((part) => part !== null).join(" · ");
}

function MergeControl({
  runId,
  merge,
  status,
  onMerge,
  onMerged,
}: {
  runId: RunId;
  merge: MergeView;
  status: PrStatus;
  onMerge: MergeHandler;
  onMerged: () => void;
}) {
  const t = useTranslations("home.sheet.pr.merge");
  const [sending, setSending] = useState(false);
  const describeFailure = useMergeFailure();
  const send = async (method: MergeMethod) => {
    setSending(true);
    try {
      const result = await onMerge(runId, method, merge.headCommit);
      showToast(result.ok ? t("done") : describeFailure(result));
      if (result.ok) onMerged();
    } catch {
      showToast(t("failed.network"));
    } finally {
      setSending(false);
    }
  };
  return (
    <MergeButton<MergeMethod>
      options={merge.methods.map((value) => ({ value, label: t(`button.${value}`) }))}
      onPick={(method) => void send(method)}
      menuLabel={t("methodMenu")}
      disabledReason={
        merge.noPermission
          ? t("noPermission")
          : merge.blocked === null
            ? null
            : t(`blocked.${blockedReasonOf(status, merge.blocked)}`)
      }
      busy={{ active: sending, label: t("busy") }}
      onClick={() => void send(merge.defaultMethod)}
    >
      {t(`button.${merge.defaultMethod}`)}
    </MergeButton>
  );
}

function blockedReasonOf(
  status: PrStatus,
  blocked: MergeBlock,
): MergeBlock | "ci-failed" | "ci-pending" {
  return status.kind === "ci-failed" || status.kind === "ci-pending" ? status.kind : blocked;
}

function NoMergePermission() {
  const t = useTranslations("home.sheet.pr.merge");
  return (
    <Text variant="ui" tone="muted" as="p">
      {t("noPermission")} · <TextLink href={GITHUB_TOKEN_SETTINGS_HREF}>{t("toSettings")}</TextLink>
    </Text>
  );
}

function useMergeFailure(): (result: Extract<MergePrResult, { ok: false }>) => string {
  const t = useTranslations("home.sheet.pr.merge.failed");
  return (result) =>
    result.reason === "blocked" && result.message !== null
      ? t("blockedBecause", { message: result.message })
      : t(result.reason);
}

function NoPullRequest({ run }: { run: HomeRun }) {
  const t = useTranslations("home.sheet.pr");
  const diagnosisText = usePrReadDiagnosisText();
  if (run.state === "ended") {
    if (run.prState !== "unknown") return <Text variant="body">{t("noneEnded")}</Text>;
    const diagnosis = run.prReadDiagnosis ?? null;
    return (
      <div {...stylex.props(styles.empty)}>
        <Text variant="body">{t("unread")}</Text>
        {diagnosis === null ? null : (
          <Text variant="ui" tone="muted" as="p">
            {diagnosisText(diagnosis, "run")}
          </Text>
        )}
      </div>
    );
  }
  return (
    <div {...stylex.props(styles.empty)}>
      <Text variant="body">{t("none")}</Text>
      <Text variant="ui" tone="muted" as="p">
        {t("noneYet")}
      </Text>
    </div>
  );
}

type PrSubTab = "checks" | "commits";

function PrSubTabs({
  runId,
  pr,
  onLoadCommits,
}: {
  runId: RunId;
  pr: HomePullRequest;
  onLoadCommits: CommitsLoader;
}) {
  const t = useTranslations("home.sheet.pr.tabs");
  const [picked, setPicked] = useState<PrSubTab>("checks");
  const groups = prCheckGroupsOf(pr);
  const total = groups?.total ?? null;
  const commits = pr.commitSummary;
  return (
    <div>
      <Tabs<PrSubTab>
        value={commits === null ? "checks" : picked}
        onValueChange={setPicked}
        label={t("label")}
        variant="sub"
        panels={
          <>
            <TabPanel value="checks" keepMounted>
              <PrChecks groups={groups} noChecks={pr.ci === "none"} />
            </TabPanel>
            {commits === null ? null : (
              <TabPanel value="commits" keepMounted>
                <PrCommits runId={runId} summary={commits} onLoadCommits={onLoadCommits} />
              </TabPanel>
            )}
          </>
        }
      >
        <Tab value="checks" {...(total === null ? {} : { count: total })}>
          {t("checks")}
        </Tab>
        {commits === null ? null : (
          <Tab value="commits" count={commits.count}>
            {t("commits")}
          </Tab>
        )}
      </Tabs>
    </div>
  );
}

function PrChecks({ groups, noChecks }: { groups: PrCheckGroups | null; noChecks: boolean }) {
  const t = useTranslations("home.sheet.pr.checks");
  const newTab = useTranslations("home.sheet")("newTab");
  const listed = groups === null ? 0 : groups.unsettled.length + groups.passed.length;
  if (groups === null || listed === 0) {
    return (
      <Text variant="ui" tone="muted" as="p">
        {t(noChecks || groups?.total === 0 ? "none" : "unread")}
      </Text>
    );
  }
  return (
    <CheckRunList
      unsettled={groups.unsettled.map(checkRunItem)}
      passed={groups.passed.map(checkRunItem)}
      passedSummary={t("passed", { count: groups.passed.length })}
      rest={groups.hidden > 0 ? t("rest", { count: groups.hidden }) : null}
      stateLabels={{
        fail: t("state.fail"),
        pending: t("state.pending"),
        pass: t("state.pass"),
        unknown: t("state.unknown"),
      }}
      newTabLabel={newTab}
    />
  );
}

function checkRunItem(check: PrCheckView, index: number) {
  return {
    id: `${check.url ?? check.name}:${index}`,
    name: check.name,
    state: check.state,
    href: check.url,
  };
}

interface LoadedCommits {
  summaryKey: string;
  commits: PrCommitView[];
}

function summaryKeyOf(summary: HomeCommitSummary): string {
  return `${summary.count}:${summary.latestAt}`;
}

function agoAsOfSummary(summary: HomeCommitSummary, committedAt: string): number {
  const now = Date.parse(summary.latestAt) + summary.latestAgoMs;
  return Math.max(0, now - Date.parse(committedAt));
}

function useRunCommits(
  runId: RunId,
  summaryKey: string,
  onLoadCommits: CommitsLoader,
): {
  loaded: LoadedCommits | null;
  failed: boolean;
  setExpanded: (expanded: boolean) => void;
  retry: () => void;
} {
  const [expanded, setExpanded] = useState(false);
  const [requestedKey, setRequestedKey] = useState<string | null>(null);
  const [loaded, setLoaded] = useState<LoadedCommits | null>(null);
  const [failedKey, setFailedKey] = useState<string | null>(null);
  const latestRequest = useRef(0);
  const request = (key: string) => {
    const id = latestRequest.current + 1;
    latestRequest.current = id;
    setRequestedKey(key);
    setFailedKey(null);
    onLoadCommits(runId).then(
      (commits) => {
        if (latestRequest.current !== id) return;
        if (commits === null) setFailedKey(key);
        else setLoaded({ summaryKey: key, commits });
      },
      () => {
        if (latestRequest.current === id) setFailedKey(key);
      },
    );
  };
  const wanted = expanded && requestedKey !== summaryKey;
  useEffect(() => {
    if (wanted) request(summaryKey);
  }, [wanted, summaryKey]);
  useEffect(
    () => () => {
      latestRequest.current += 1;
    },
    [],
  );
  return {
    loaded,
    failed: failedKey !== null && loaded === null,
    setExpanded,
    retry: () => request(summaryKey),
  };
}

function PrCommits({
  runId,
  summary,
  onLoadCommits,
}: {
  runId: RunId;
  summary: HomeCommitSummary;
  onLoadCommits: CommitsLoader;
}) {
  const t = useTranslations("home.sheet");
  const { ago } = useTime();
  const { loaded, failed, setExpanded, retry } = useRunCommits(
    runId,
    summaryKeyOf(summary),
    onLoadCommits,
  );
  const load: CommitHistoryLoad | null =
    loaded !== null
      ? null
      : failed
        ? {
            kind: "failed",
            message: t("pr.commitsFailed"),
            retryLabel: t("pr.commitsRetry"),
            onRetry: retry,
          }
        : { kind: "loading", label: t("pr.commitsLoading") };
  return (
    <CommitHistory
      summary={t("pr.commits", {
        count: summary.count,
        ago: ago(summary.latestAt, summary.latestAgoMs),
      })}
      newTabLabel={t("newTab")}
      load={load}
      onExpandedChange={setExpanded}
      commits={(loaded?.commits ?? []).map((commit) => ({
        id: commit.oid,
        headline: commit.headline,
        sha: commit.shortSha,
        author: commit.author,
        time: ago(commit.committedAt, agoAsOfSummary(summary, commit.committedAt)),
        href: commit.url,
      }))}
    />
  );
}

function branchesText(
  pr: HomePullRequest,
  format: (head: string, base: string) => string,
): string | null {
  if (pr.branch === null) return null;
  return pr.baseBranch === null ? pr.branch : format(pr.branch, pr.baseBranch);
}

const styles = stylex.create({
  column: {
    display: "flex",
    flexDirection: "column",
    gap: space.s4,
    minWidth: 0,
    paddingTop: space.s2,
  },
  block: { display: "flex", flexDirection: "column", gap: space.s4, minWidth: 0 },
  empty: { display: "flex", flexDirection: "column", gap: space.s1 },
});
