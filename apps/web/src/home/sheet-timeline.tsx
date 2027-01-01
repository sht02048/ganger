import * as stylex from "@stylexjs/stylex";
import { Button, Card, ClampedText, EventList, PanelSection, Text, TextLink } from "@ganger/ui";
import type { EventEntry, EventIcon, EventTone } from "@ganger/ui";
import { space } from "@ganger/ui/tokens.stylex";
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useTranslations } from "use-intl";
import { splitReport } from "@ganger/app/home/report-split";
import type { PanelTimeline, PanelTimelineEvent } from "@ganger/app/home/panel-timeline";
import type { HomePullRequest, HomeRun } from "@ganger/app/home/model";
import { prCiResultOf } from "@ganger/app/pr-signals-view";
import { allBlockersOf, blockerReasonOf } from "@ganger/app/runs/model";
import { readHumanCheck } from "@ganger/app/question";
import type { RunId, SummaryOutcome } from "@ganger/core";
import { BlockerChipList } from "../blockers";
import { LabeledTime } from "../format/labeled-time";
import { useTime } from "../format/time";
import { HumanCheckRequest } from "../question/human-check-answer";
import { useAgentName } from "../labels";
import { useRunText } from "./run-text";
import { prCiFailed } from "./sheet-tabs";

export type PanelTimelineLoader = (runId: RunId) => Promise<PanelTimeline | null>;

export function timelineKeyOf(run: HomeRun): string {
  const pr = run.pullRequest;
  return JSON.stringify([
    run.state,
    run.runner?.name ?? null,
    run.state === "waiting-for-input" ? run.input : null,
    run.lastAnswer ?? null,
    run.state === "ended" ? [run.agentResult, run.summary] : null,
    pr === null
      ? null
      : [pr.displayId, pr.state, pr.ci, pr.signals?.ciFailed, pr.signals?.conflict],
  ]);
}

interface LoadedTimeline {
  timeline: PanelTimeline | null;
  failed: boolean;
  retry: () => void;
}

function useRunTimeline(run: HomeRun, wanted: boolean, onLoad: PanelTimelineLoader) {
  const key = timelineKeyOf(run);
  const [requestedKey, setRequestedKey] = useState<string | null>(null);
  const [timeline, setTimeline] = useState<PanelTimeline | null>(null);
  const [failed, setFailed] = useState(false);
  const latestRequest = useRef(0);
  const request = (wantedKey: string) => {
    const id = latestRequest.current + 1;
    latestRequest.current = id;
    setRequestedKey(wantedKey);
    setFailed(false);
    onLoad(run.id).then(
      (loaded) => {
        if (latestRequest.current !== id) return;
        if (loaded === null) setFailed(true);
        else setTimeline(loaded);
      },
      () => {
        if (latestRequest.current === id) setFailed(true);
      },
    );
  };
  const due = wanted && requestedKey !== key;
  useEffect(() => {
    if (due) request(key);
  }, [due, key]);
  useEffect(
    () => () => {
      latestRequest.current += 1;
    },
    [],
  );
  const loaded: LoadedTimeline = {
    timeline,
    failed,
    retry: () => request(key),
  };
  return loaded;
}

export function RunTimeline({
  run,
  active,
  onLoad,
  logHref,
}: {
  run: HomeRun;
  active: boolean;
  onLoad: PanelTimelineLoader;
  logHref?: string;
}) {
  const t = useTranslations("home.sheet.timeline");
  const loaded = useRunTimeline(run, active, onLoad);
  const entries = useTimelineEntries(run, loaded.timeline, logHref);
  return (
    <div data-run-timeline="" {...stylex.props(styles.section)}>
      <PanelSection title={t("title")}>
        {entries === null ? null : (
          <EventList
            events={entries}
            labels={{ more: (hidden) => t("more", { count: hidden }), collapse: t("collapse") }}
          />
        )}
        {loaded.failed ? (
          <div {...stylex.props(styles.failed)}>
            <Text variant="ui" tone="muted" role="status">
              {t("failed")}
            </Text>
            <Button variant="ghost" compact onClick={loaded.retry}>
              {t("retry")}
            </Button>
          </div>
        ) : null}
      </PanelSection>
    </div>
  );
}

function useTimelineEntries(
  run: HomeRun,
  timeline: PanelTimeline | null,
  logHref: string | undefined,
): EventEntry[] | null {
  const t = useTranslations("home.sheet.timeline");
  const { stamp, elapsed } = useTime();
  const agentName = useAgentName();
  const tail = useTailEntry(run);
  const pr = run.pullRequest;
  if (timeline === null) return null;
  const now = new Date(timeline.now);
  const time = (at: string) => (
    <LabeledTime dateTime={at} label={t("timeLabel")}>
      {stamp(at, now)}
    </LabeledTime>
  );
  const clampLabels = { expand: t("expand"), collapse: t("collapse") };
  const entries = timeline.events.map((event, index): EventEntry => {
    const base = { id: `${event.kind}:${event.at}:${index}`, time: time(event.at) };
    const look = lookOf(event);
    return {
      ...base,
      ...look,
      title: titleOf(event),
      ...bodyOf(event),
    };
  });
  return tail === null ? entries : [...entries, tail];

  function titleOf(event: PanelTimelineEvent): string {
    switch (event.kind) {
      case "assigned":
        return t("assigned");
      case "started":
        return event.runner === null
          ? t("startedNoRunner", { agent: agentName(event.agent) })
          : t("started", { runner: event.runner, agent: agentName(event.agent) });
      case "question":
        return t("question");
      case "human-check":
        return t("humanCheck");
      case "permission":
        return t("permission");
      case "answer":
        return t("answer");
      case "denied":
        return t("denied");
      case "pr-opened":
        return t("prOpened", { pr: event.displayId });
      case "merged":
        return t("merged", { pr: event.displayId });
      case "paused":
        return t("paused");
      case "unpaused":
        return t("unpaused");
      case "ended":
        return t(`ended.${event.agentResult}`);
    }
  }

  function questionBody(body: string, title: string): { body: ReactNode } {
    const rest = restAfter(body, title);
    return {
      body: (
        <ClampedText labels={clampLabels} {...(rest === "" ? {} : { more: rest })}>
          {title}
        </ClampedText>
      ),
    };
  }

  function bodyOf(event: PanelTimelineEvent): { body?: ReactNode } {
    switch (event.kind) {
      case "assigned":
        return event.blockers.length === 0 || run.state === "queued"
          ? {}
          : { body: t("assignedBlockers", { keys: event.blockers.join(", ") }) };
      case "started":
        return {
          body: (
            <>
              {t("startedWait", { wait: elapsed(event.waitMs) })}
              {event.branch === null ? null : (
                <>
                  {" · "}
                  <Text variant="ui" mono wrap="anywhere">
                    {event.branch}
                  </Text>
                </>
              )}
            </>
          ),
        };
      case "human-check":
        if (readHumanCheck(event.body) !== null)
          return {
            body: (
              <ClampedText
                labels={clampLabels}
                more={<HumanCheckRequest body={event.body} withoutHeadline />}
              >
                {event.title}
              </ClampedText>
            ),
          };
        return questionBody(event.body, event.title);
      case "question":
        return questionBody(event.body, event.title);
      case "permission":
        return {
          body: (
            <ClampedText labels={clampLabels}>
              <Text variant="ui" mono wrap="anywhere">
                {event.detail}
              </Text>
            </ClampedText>
          ),
        };
      case "answer": {
        const first = event.text.trim().split("\n")[0] ?? "";
        return first === "" ? {} : { body: first };
      }
      case "denied":
        return event.reason.trim() === "" ? {} : { body: event.reason.trim() };
      case "pr-opened":
        return pr === null || pr.state !== "open" || pr.displayId !== event.displayId
          ? {}
          : { body: <PrStateLine pr={pr} /> };
      case "merged":
      case "paused":
      case "unpaused":
        return {};
      case "ended": {
        const report = event.report?.trim() ?? "";
        if (report === "" && event.agentResult === "ended-without-report" && logHref !== undefined)
          return {
            body: (
              <span data-log-tail-link="">
                <TextLink standalone href={logHref}>
                  {t("logTail")}
                  <span aria-hidden="true">{" ›"}</span>
                </TextLink>
              </span>
            ),
          };
        if (report === "") return {};
        const { done, left } = splitReport(report);
        return {
          body: (
            <ClampedText
              labels={clampLabels}
              {...(left === null
                ? {}
                : {
                    more: (
                      <div data-report-left="">
                        <Card surface="inset" padding="compact">
                          <div {...stylex.props(styles.left)}>
                            <Text variant="label" as="p">
                              {t("left")}
                            </Text>
                            <Text variant="ui" as="p" wrap="anywhere">
                              {left}
                            </Text>
                          </div>
                        </Card>
                      </div>
                    ),
                  })}
            >
              {done}
            </ClampedText>
          ),
        };
      }
    }
  }
}

function lookOf(event: PanelTimelineEvent): { icon: EventIcon; tone?: EventTone } {
  switch (event.kind) {
    case "assigned":
      return { icon: "assigned", tone: "idle" };
    case "started":
      return { icon: "started", tone: "progress" };
    case "question":
      return { icon: "question", tone: "answer" };
    case "human-check":
      return { icon: "human-check", tone: "check" };
    case "permission":
      return { icon: "permission", tone: "answer" };
    case "answer":
      return { icon: "answer", tone: "answer" };
    case "denied":
      return { icon: "denied", tone: "problem" };
    case "pr-opened":
      return { icon: "pull-request" };
    case "merged":
      return { icon: "merged", tone: "merged" };
    case "paused":
      return { icon: "paused", tone: "idle" };
    case "unpaused":
      return { icon: "started", tone: "progress" };
    case "ended":
      return endedLook(event.outcome);
  }
}

function endedLook(outcome: SummaryOutcome): { icon: EventIcon; tone: EventTone } {
  switch (outcome) {
    case "succeeded":
      return { icon: "succeeded", tone: "merged" };
    case "needs-check":
      return { icon: "succeeded", tone: "check" };
    case "failed":
      return { icon: "failed", tone: "problem" };
    case "canceled":
      return { icon: "stopped", tone: "idle" };
  }
}

function restAfter(body: string, title: string): string {
  const text = body.trim();
  if (text === title) return "";
  return text.startsWith(title) ? text.slice(title.length).trim() : text;
}

function useCiText(pr: HomePullRequest, failed: boolean): string {
  const t = useTranslations("home.sheet.pr.ciValue");
  const total = pr.signals?.checkTotal ?? null;
  if (failed) {
    const count = pr.signals?.failedCount ?? 0;
    if (total === null || count === 0) return t("failure");
    return t(pr.signals?.checksTruncated === true ? "failedOfAtLeast" : "failedOf", {
      total,
      failed: count,
    });
  }
  if (prCiResultOf(pr) === "passed")
    return total === null ? t("success") : t("passed", { count: total });
  return t(pr.ci === "failure" ? "unknown" : pr.ci);
}

function PrStateLine({ pr }: { pr: HomePullRequest }) {
  const t = useTranslations("home.sheet");
  const ci = useCiText(pr, prCiFailed(pr));
  const conflict = pr.signals?.conflict ?? null;
  return t("timeline.prState", {
    ci,
    conflict: t(
      conflict === null
        ? "pr.conflictValue.unknown"
        : conflict
          ? "pr.conflictValue.some"
          : "pr.conflictValue.none",
    ),
  });
}

function useTailEntry(run: HomeRun): EventEntry | null {
  const t = useTranslations("home.sheet.timeline");
  const domain = useTranslations("domain");
  const text = useRunText();
  switch (run.state) {
    case "running":
      return {
        id: "tail",
        time: null,
        live: true,
        icon: "started",
        tone: "progress",
        title: t("working"),
      };
    case "waiting-for-input": {
      const input = run.input;
      if (input === null) return null;
      const waiting = input.kind === "permission" ? !input.denied : !input.answered;
      if (!waiting) return null;
      return {
        id: "tail",
        time: null,
        live: true,
        icon: input.kind,
        tone: input.kind === "human-check" ? "check" : "answer",
        title: t(input.kind === "permission" ? "waitingPermission" : "waitingAnswer"),
      };
    }
    case "queued": {
      const waiting = blockerReasonOf(run.queuedReason);
      const blockers = waiting === null ? [] : allBlockersOf(waiting);
      return {
        id: "tail",
        time: null,
        live: true,
        icon: "assigned",
        tone: "idle",
        title: t("notStarted"),
        body: (
          <div {...stylex.props(styles.queued)}>
            {blockers.length === 0 ? null : <BlockerChipList blockers={blockers} />}
            <span>{text.queued(run)}</span>
          </div>
        ),
      };
    }
    case "paused":
      return {
        id: "tail",
        time: null,
        icon: "paused",
        tone: "idle",
        title: t("pausedNow"),
        ...(run.pauseSource === "operator"
          ? {}
          : { body: domain(`pauseSource.${run.pauseSource}`) }),
      };
    case "disconnected":
      return {
        id: "tail",
        time: null,
        icon: "disconnected",
        tone: "problem",
        title: t("disconnectedNow"),
      };
    case "ended":
      return null;
  }
}

const styles = stylex.create({
  section: { minWidth: 0 },
  failed: { display: "flex", alignItems: "center", flexWrap: "wrap", gap: space.s2 },
  left: { display: "flex", flexDirection: "column", gap: space.s1, minWidth: 0 },
  queued: { display: "flex", flexDirection: "column", gap: space.s1, minWidth: 0 },
});
