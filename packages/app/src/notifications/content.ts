import type { RevivalSignal } from "@ganger/core";
import type { HomeRun, InputWait } from "../home/model.js";
import { questionSummary } from "../question.js";
import { calendarDay } from "../time-zone.js";
import { notificationMessages as m } from "./messages.js";

export const NOTIFICATION_BODY_MAX = 300;

export interface NotificationContent {
  ticketTitle: string | null;
  body: string;
}

type EndedRun = Extract<HomeRun, { state: "ended" }>;

export function clampNotificationBody(text: string): string {
  const trimmed = text.trim();
  const points = Array.from(trimmed);
  if (points.length <= NOTIFICATION_BODY_MAX) return trimmed;
  return `${points
    .slice(0, NOTIFICATION_BODY_MAX - 1)
    .join("")
    .trimEnd()}${m.ellipsis}`;
}

function present(text: string | null | undefined): string | null {
  const trimmed = text?.trim() ?? "";
  return trimmed === "" ? null : trimmed;
}

function questionBody(question: Extract<InputWait, { kind: "question" }>): string {
  const choices = question.choices
    .map((choice) => choice.trim())
    .filter((choice) => choice !== "")
    .map((choice, index) => m.choice(index + 1, choice))
    .join(" ");
  return [present(question.body), present(choices)].filter((line) => line !== null).join("\n");
}

function humanCheckBody(run: HomeRun, body: string): string {
  const check = present(body) ?? m.humanCheck;
  return run.pullRequest === null
    ? check
    : `${m.pullRequest(run.pullRequest.displayId)}${m.separator}${check}`;
}

function firstLine(text: string | null): string | null {
  if (text === null) return null;
  for (const line of text.split(/\r?\n/u)) {
    const cleaned = present(line.replace(/^\s*#+\s*/u, ""));
    if (cleaned !== null) return cleaned;
  }
  return null;
}

function failedBody(run: EndedRun, report: string | null): string {
  switch (run.agentResult) {
    case "team-failed":
    case "reported-failure": {
      const reason = m.failed.reasons[run.agentResult];
      const line = firstLine(report);
      return line === null ? reason : `${reason}${m.separator}${line}`;
    }
    case "ended-without-report":
    case "timed-out":
    case "stopped-waiting-for-input":
    case "runner-disconnected":
    case "worktree-missing":
    case "could-not-start":
    case "team-stopped":
      return m.failed.reasons[run.agentResult];
    case "reported-success":
    case "reported-partial":
    case "canceled":
      return m.failed.fallback;
  }
}

function content(run: HomeRun, body: string): NotificationContent {
  return { ticketTitle: present(run.ticketTitle), body: clampNotificationBody(body) };
}

export function questionContent(
  run: HomeRun,
  question: Extract<InputWait, { kind: "question" }>,
): NotificationContent {
  return content(run, questionBody(question));
}

export function permissionContent(
  run: HomeRun,
  permission: Extract<InputWait, { kind: "permission" }>,
): NotificationContent {
  return content(run, present(permission.detail) ?? m.permission);
}

export function humanCheckContent(
  run: HomeRun,
  check: Extract<InputWait, { kind: "human-check" }>,
): NotificationContent {
  return content(run, humanCheckBody(run, check.body));
}

export function failedContent(run: EndedRun, report: string | null): NotificationContent {
  return content(run, failedBody(run, report));
}

export function finishedContent(run: EndedRun, report: string | null): NotificationContent {
  const result = run.summary === "needs-check" ? m.finished.needsCheck : m.finished.succeeded;
  const line = firstLine(report);
  return content(run, line === null ? result : `${result}${m.separator}${line}`);
}

export function lateSignalContent(input: {
  ticketTitle: string | null;
  fromNumber: number;
  signal: RevivalSignal;
}): NotificationContent {
  return {
    ticketTitle: present(input.ticketTitle),
    body: clampNotificationBody(
      `${m.lateSignal.title(input.fromNumber)}${m.separator}${m.lateSignal.signals[input.signal]}\n${m.lateSignal.advice}`,
    ),
  };
}

export function disconnectedContent(run: HomeRun): NotificationContent {
  return content(
    run,
    run.runner === null ? m.disconnectedUnknownRunner : m.disconnected(run.runner.name),
  );
}

export function formatNotificationClock(at: Date, now: Date, timeZone: string): string {
  const time = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(at);
  const day = calendarDay(at, timeZone);
  if (day === calendarDay(now, timeZone)) return time;
  const date = new Date(day);
  return m.clock.otherDay(date.getUTCMonth() + 1, date.getUTCDate(), time);
}

function runnerContent(body: string): NotificationContent {
  return { ticketTitle: null, body: clampNotificationBody(body) };
}

export function runnerOfflineContent(
  offlineSince: Date | null,
  now: Date,
  timeZone: string,
): NotificationContent {
  return runnerContent(
    offlineSince === null
      ? m.runnerOfflineUnknownSince
      : m.runnerOffline(formatNotificationClock(offlineSince, now, timeZone)),
  );
}

export function runnerAuthContent(): NotificationContent {
  return runnerContent(m.runnerAuth);
}

export function runnerUsageLimitContent(
  provider: string,
  until: Date,
  now: Date,
  timeZone: string,
): NotificationContent {
  return runnerContent(
    m.runnerUsageLimit(m.providerName(provider), formatNotificationClock(until, now, timeZone)),
  );
}

function oneLine(text: string, fallback: string): string {
  return firstLine(text) ?? fallback;
}

function inputLine(run: HomeRun, input: InputWait | null): string {
  if (input === null) return m.waitingForInput;
  switch (input.kind) {
    case "question":
      return oneLine(questionSummary(input.body, input.choices), m.waitingForInput);
    case "permission":
      return oneLine(permissionContent(run, input).body, m.permission);
    case "human-check":
      return oneLine(humanCheckContent(run, input).body, m.humanCheck);
  }
}

export function todoLine(run: HomeRun, report: string | null): string {
  switch (run.state) {
    case "waiting-for-input":
      return inputLine(run, run.input);
    case "disconnected":
      return oneLine(disconnectedContent(run).body, m.disconnectedUnknownRunner);
    case "ended":
      return run.summary === "needs-check"
        ? oneLine(finishedContent(run, report).body, m.finished.needsCheck)
        : oneLine(failedContent(run, report).body, m.failed.fallback);
    case "queued":
    case "running":
    case "paused":
      return "";
  }
}
