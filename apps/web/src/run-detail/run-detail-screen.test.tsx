import {
  toAgentMessageRequestId,
  toFollowUpRef,
  toPermissionRequestId,
  toPullRequestId,
  toQuestionId,
  toRunId,
  toRunnerId,
} from "@ganger/core";
import {
  changeRunState,
  completeAgentMessage,
  getRun,
  recordGhAccounts,
  recordAgentMessageFollowUp,
  completeRunControlRequest,
  requestAgentMessage,
  requestRunCancel,
  requestRunControl,
  recordMcpAction,
  completeLogTailRequest,
  recordProviderUsage,
  recordPermissionWaits,
  recordRunQuestions,
  recordAgentCheck,
  recordContinuePlace,
  requestPreviousAgentStop,
  recordStartFailure,
  recordStartRequested,
  saveWorkspaceBrief,
  toWorkspaceId,
  updateRunRecords,
} from "@ganger/db";
import type { RunId } from "@ganger/core";
import type { Database } from "@ganger/db";
import { describe, expect, it } from "vitest";
import domain from "../../messages/ko/domain.json" with { type: "json" };
import homeJson from "../../messages/ko/home.json" with { type: "json" };
import runJson from "../../messages/ko/run.json" with { type: "json" };
import { buttonsOf } from "../testing/buttons";
import { loadTicketsPage } from "@ganger/app/tickets/load";
import { retryOptionOf } from "@ganger/app/tickets/model";
import type { RetryOption } from "@ganger/app/tickets/model";
import { now as ticketsNow, setupTickets } from "../tickets/test-fixtures";
import { labeledTimesOf } from "../testing/labeled-times";
import { pillsOf } from "../testing/pills";
import { renderWithMessages } from "../testing/render";
import { addTitledRun, endedCases, minutes, now, seedDatabase } from "../testing/seed";
import { loadRunDetail, requestRunLogTail } from "@ganger/app/run-detail/load";
import questionJson from "../../messages/ko/question.json" with { type: "json" };
import { LOG_POLL_LIMIT, runDetailPollMs } from "./actions";
import { runMessages } from "./messages";
import type { RunDetail, RunDetailPage } from "@ganger/app/run-detail/model";
import { RunDetailScreen, timelineRows } from "./run-detail-screen";
import type { RunDetailBack } from "./run-detail-screen";
import { addExtraEnded, assign, extraEndedCases, startedOn, walk } from "./testing";
import { nextStepInputOfDetail, runNextStep } from "@ganger/app/run-next-step";
import { answerInput, submitAnswer } from "@ganger/app/home/actions";
import {
  cancelRunRequest,
  continueRunRequest,
  removeWorktreeRequest,
} from "@ganger/app/run-detail/actions";

const resolved = () => Promise.resolve();

const labels = (html: string): string[] => buttonsOf(html).map((button) => button.label);

function render(
  page: RunDetailPage,
  timeZone?: string,
  back?: RunDetailBack,
  retry?: RetryOption,
): string {
  return renderWithMessages(
    <RunDetailScreen
      page={page}
      {...(retry === undefined ? {} : { retry })}
      runsHref="/runs"
      runHref={(id) => `/runs/${id}`}
      runnerHref={(id) => `/runs?runner=${id}`}
      {...(back === undefined ? {} : { back })}
      onAnswer={resolved}
      onHumanCheck={resolved}
      onDeny={resolved}
      onCancel={resolved}
      onRemoveWorktree={resolved}
      onContinue={resolved}
      onStopPreviousAgent={resolved}
      onControl={() => Promise.resolve("requested" as const)}
      onStartWithoutWaiting={resolved}
      onSendAgentMessage={() => Promise.resolve("requested" as const)}
      onRefreshLog={resolved}
    />,
    runMessages,
    timeZone,
  );
}

function text(html: string): string {
  return html
    .replace(/<[^>]+>/g, " ")
    .replaceAll("&#x27;", "'")
    .replace(/\s+/g, " ");
}

function problemCalloutBlocks(html: string, title: string): string[] {
  const titleAt = html.indexOf(`>${title}</h3>`);
  if (titleAt === -1) throw new Error(`no problem callout titled ${title}`);
  return childBlocks(html.slice(html.lastIndexOf("<section", titleAt))).flatMap((block) =>
    block.startsWith("<div data-callout-text") ? childBlocks(block) : [block],
  );
}

function childBlocks(section: string): string[] {
  const blocks: string[] = [];
  let depth = 0;
  let blockStart = 0;
  for (const tag of section.matchAll(/<(\/?)[a-zA-Z][\w-]*(?:"[^"]*"|[^>"])*?(\/?)>/g)) {
    if (tag[2] === "/") continue;
    if (tag[1] === "/") {
      depth -= 1;
      if (depth === 0) return blocks;
      if (depth === 1) blocks.push(section.slice(blockStart, tag.index + tag[0].length));
    } else {
      if (depth === 1) blockStart = tag.index;
      depth += 1;
    }
  }
  throw new Error("unclosed problem callout");
}

function panelOf(html: string, tab: "exchange" | "brief" | "log" | "info"): string {
  const start = html.indexOf(`-panel-${tab}"`);
  if (start === -1) throw new Error(`no ${tab} panel`);
  const from = html.lastIndexOf("<div", start);
  const next = html.indexOf('role="tabpanel"', start);
  return html.slice(from, next === -1 ? undefined : html.lastIndexOf("<div", next));
}

function laneOf(html: string): string {
  const start = html.indexOf("data-exchange-lane");
  if (start === -1) throw new Error("no lane");
  return html.slice(start, html.indexOf("</ol>", start));
}

function valueOf(html: string, label: string): string | undefined {
  const after = html.split(`>${label}</dt>`)[1];
  return after === undefined ? undefined : text(after.split("</dd>")[0] ?? "").trim();
}

function page(db: Database, id: string | undefined): RunDetailPage {
  if (id === undefined) throw new Error("no run id");
  return loadRunDetail(db, id, now);
}

function found(db: Database, id: string | undefined): RunDetail {
  const p = page(db, id);
  if (p.kind !== "found") throw new Error("not found");
  return p.run;
}

describe("Run 상세의 돌아가기 (0181)", () => {
  const backName = (back?: RunDetailBack) => {
    const { db, ids } = seedDatabase();
    const html = render({ kind: "found", run: found(db, ids.get("ACME-10")) }, undefined, back);
    return /<a href="\/runs"[^>]*aria-label="([^"]+)"/.exec(html)?.[1];
  };

  it("앱 안 기록이 없으면 Runs로 돌아간다", () => {
    expect(backName()).toBe(runJson.backTo.runs);
  });

  it.each(["dashboard", "tickets", "runs", "run", "runners", "stats", "settings"] as const)(
    "%s 에서 왔으면 그 화면 이름으로 돌아간다",
    (origin) => {
      expect(backName({ origin, go: () => {} })).toBe(runJson.backTo[origin]);
    },
  );
});

describe("Run 상세 머리(GAN-46)", () => {
  const headerOf = (html: string) => /<header[^]*?<\/header>/.exec(html)?.[0] ?? "";

  it("머리 요약 한 줄은 러너 · 에이전트 · 일한 시간 · 주고받음 N번이다", () => {
    const { db, ids } = seedDatabase();
    const run = found(db, ids.get("ACME-10"));
    const html = render({ kind: "found", run: { ...run, exchangeCount: 3 } });
    const subtitle = /<p[^>]*>([^<]*)<\/p>/.exec(headerOf(html))?.[1] ?? "";
    expect(subtitle.split(runJson.metaSeparator)).toEqual([
      run.runner?.name,
      "Claude Code",
      expect.stringMatching(/일함$/),
      runJson.head.exchanges.replace("{count}", "3"),
    ]);
  });

  it("머리에 돌아가기, 상태 알약, 티켓 제목이 이 순서로 있다", () => {
    const { db } = seedDatabase();
    const header = headerOf(render(page(db, addTitledRun(db, "ACME-30", "결제 실패 재시도"))));
    const back = header.indexOf(`aria-label="${runJson.backTo.runs}"`);
    const pill = header.indexOf("data-status=");
    const title = header.indexOf(">결제 실패 재시도</h1>");
    expect([back, pill, title].every((at) => at > -1)).toBe(true);
    expect(back).toBeLessThan(pill);
    expect(pill).toBeLessThan(title);
  });

  it("머리에 Linear 키 링크와, PR 이 있으면 PR 링크를 새 탭으로 둔다", () => {
    const { db, ids } = seedDatabase();
    const id = ids.get("ACME-10");
    if (id === undefined) throw new Error("no ACME-10");
    const without = headerOf(render(page(db, id)));
    expect(text(without)).toContain("ACME-10");
    expect(without).not.toContain("PR #");
    updateRunRecords(db, id, {
      pullRequest: {
        id: toPullRequestId("pr-10"),
        displayId: "#10",
        url: "https://example.com/acme/web/pull/10",
        ci: "success",
        checkedAt: minutes(100),
      },
    });
    const header = headerOf(render(page(db, id)));
    const prLink = header
      .match(/<a [^>]*>/g)
      ?.find((tag) => tag.includes('href="https://example.com/acme/web/pull/10"'));
    expect(prLink).toContain('target="_blank"');
    expect(prLink).toContain(
      `aria-label="${runJson.head.openPr.replace("{pr}", "#10")} (${runJson.newTab})"`,
    );
    expect(text(header)).toContain(runJson.head.pr.replace("{pr}", "#10"));
  });
});

describe("Run 상세의 티켓 링크 (0197)", () => {
  it("머리에 런의 트래커 경로를 새 탭으로 여는 이름 있는 링크가 있다", () => {
    const { db, ids } = seedDatabase();
    const id = ids.get("ACME-10");
    const html = render({ kind: "found", run: found(db, id) });
    const anchor = html
      .match(/<a [^>]*>/g)
      ?.find((tag) => tag.includes(`href="/runs/${encodeURIComponent(id ?? "")}/ticket"`));
    expect(anchor).toContain('target="_blank"');
    expect(anchor).toContain(
      `aria-label="${runJson.head.openTicket.replace("{key}", "ACME-10")} (${runJson.newTab})"`,
    );
  });
});

describe("Run 상세의 먼저 끝나야 하는 티켓 (0160)", () => {
  const blocker = (key: string, stateName: string, stateCategory: string) => ({
    key,
    title: `${key} 제목`,
    stateName,
    stateCategory,
  });
  const queuedWith = (queuedReason: RunDetail["status"] & { state: "queued" }) => {
    const { db, ids } = seedDatabase();
    return render({
      kind: "found",
      run: { ...found(db, ids.get("ACME-10")), status: queuedReason },
    });
  };

  it("기다림은 선행 목록과 끝난 티켓, 기다리지 않고 시작을 보이고 자리 안내는 뺀다", () => {
    const html = queuedWith({
      state: "queued",
      queuedReason: {
        kind: "blockers-waiting",
        blockers: [blocker("ACME-11", "In Progress", "started")],
        finished: [blocker("ACME-9", "Done", "completed")],
      },
    });
    const body = text(html);

    expect(body).toContain(runJson.blockerWait.waiting);
    expect(body).toContain("ACME-11");
    expect(body).toContain("ACME-9");
    expect(labels(html)).toContain(runJson.blockerWait.trigger);
    expect(body).not.toContain("러너가 비면");
  });

  it("멈춘 기다림은 까닭에 맞는 안내를 보인다", () => {
    const canceled = blocker("ACME-10", "Canceled", "canceled");
    const body = text(
      queuedWith({
        state: "queued",
        queuedReason: {
          kind: "blockers-stuck",
          cause: "canceled",
          blocker: canceled,
          blockers: [canceled],
        },
      }),
    );

    expect(body).toContain(runJson.blockerWait.stuck.canceled);
    expect(body).not.toContain(runJson.blockerWait.waiting);
  });

  it("선행 티켓을 기다리지 않는 Queued 런에는 시작 버튼이 없다", () => {
    const html = queuedWith({ state: "queued", queuedReason: { kind: "behind" } });

    expect(labels(html)).not.toContain(runJson.blockerWait.trigger);
    expect(text(html)).not.toContain(runJson.blockerWait.title);
  });
});

describe("Run 상세의 에이전트에게 보내기 (0147)", () => {
  const started = (db: Database, key: string, at: number) => {
    const id = assign(db, key, at);
    walk(db, id, at, [startedOn(key)]);
    return id;
  };
  const sent = (db: Database, id: Parameters<typeof requestAgentMessage>[1], body: string) => {
    const result = requestAgentMessage(
      db,
      id,
      { requestId: toAgentMessageRequestId(`request-${body}`), body },
      minutes(910),
    );
    if (!result.ok) throw new Error("not requested");
    return result.id;
  };

  it("Running·Waiting for Input·Paused 런에만 입력칸을 보인다", () => {
    const { db } = seedDatabase();
    const id = started(db, "ACME-91", 900);
    expect(text(render(page(db, id)))).toContain(runJson.agentMessage.title);

    changeRunState(db, id, { to: "waiting-for-input" }, minutes(901));
    expect(text(render(page(db, id)))).not.toContain(runJson.agentMessage.hint.waiting);
    recordRunQuestions(db, id, [
      { id: toQuestionId("q-91"), body: "어느 쪽?", options: [], askedAt: minutes(901) },
    ]);
    const waiting = text(render(page(db, id)));
    expect(waiting).toContain(runJson.agentMessage.title);
    expect(waiting).toContain(runJson.agentMessage.hint.waiting);

    changeRunState(db, id, { to: "running" }, minutes(902));
    changeRunState(db, id, { to: "paused", source: "operator" }, minutes(903));
    const paused = text(render(page(db, id)));
    expect(paused).toContain(runJson.agentMessage.title);
    expect(paused).toContain(runJson.agentMessage.hint.paused);

    changeRunState(db, id, { to: "disconnected" }, minutes(904));
    expect(text(render(page(db, id)))).not.toContain(runJson.agentMessage.title);

    changeRunState(db, id, { to: "ended", agentResult: "canceled", prState: "none" }, minutes(905));
    expect(text(render(page(db, id)))).not.toContain(runJson.agentMessage.title);
  });

  it("Queued 런과 취소 중인 런에는 입력칸이 없다", () => {
    const { db } = seedDatabase();
    const queued = assign(db, "ACME-92", 900);
    expect(text(render(page(db, queued)))).not.toContain(runJson.agentMessage.title);
    const id = started(db, "ACME-93", 900);
    requestRunCancel(db, id, minutes(901));
    expect(text(render(page(db, id)))).not.toContain(runJson.agentMessage.title);
  });

  it("타임라인에 운영자가 보냄과 보낸 말을 남기고, Paused 런은 재개하면 전한다고 보인다", () => {
    const { db } = seedDatabase();
    const id = started(db, "ACME-94", 900);
    changeRunState(db, id, { to: "paused", source: "operator" }, minutes(901));
    sent(db, id, "끝내기 전에 PR 까지 열어 줘요");
    const html = text(render(page(db, id)));
    expect(html).toContain(runJson.lane.message);
    expect(html).toContain(runJson.lane.delivery.sending);
    expect(html).toContain("끝내기 전에 PR 까지 열어 줘요");
    expect(html).toContain(runJson.agentMessage.delivery["after-resume"]);
  });

  it("후속 워커를 멈추는 동안에는 보내는 중이라고 하지 않고 다시 읽기를 돌리지 않는다", () => {
    const { db } = seedDatabase();
    const id = started(db, "ACME-97", 900);
    const messageId = sent(db, id, "다시 시작된 말");
    recordAgentMessageFollowUp(db, messageId, toFollowUpRef("ctx_follow_up"));
    const detail = page(db, id);
    const html = text(render(detail));
    expect(html).toContain(runJson.agentMessage.delivery["stopping-follow-up"]);
    expect(html).not.toContain(runJson.agentMessage.delivery.sending);
    expect(runDetailPollMs(detail, LOG_POLL_LIMIT)).toBe(false);
  });

  it("후속 워커를 멈추지 못하면 러너에서 직접 멈추라고 보인다", () => {
    const { db } = seedDatabase();
    const id = started(db, "ACME-96", 900);
    const messageId = sent(db, id, "다시 시작된 말");
    completeAgentMessage(db, {
      id: messageId,
      runId: id,
      completedAt: minutes(911),
      error: "follow-up-not-stopped",
    });
    expect(text(render(page(db, id)))).toContain(
      runJson.agentMessage.failure["follow-up-not-stopped"],
    );
  });

  it("보내지 못하면 입력칸과 타임라인에 이유를 보인다", () => {
    const { db } = seedDatabase();
    const id = started(db, "ACME-95", 900);
    const messageId = sent(db, id, "안 닿는 말");
    completeAgentMessage(db, {
      id: messageId,
      runId: id,
      completedAt: minutes(911),
      error: "runner-unreachable",
    });
    const html = render(page(db, id));
    const reason = runJson.agentMessage.failure["runner-unreachable"];
    expect(text(html).split(reason).length - 1).toBe(2);
    expect(html).toMatch(/role="status"[^>]*>[^<]*보내지 못했어요/);
  });
});

describe("Run 상세의 받은 지시서 (0146)", () => {
  it("시작한 런은 받은 지시서 탭에 지시서 전문을 줄바꿈 그대로 보인다", () => {
    const { db } = seedDatabase();
    const id = assign(db, "ACME-90", 900);
    const brief = "Read AGENTS.md first.\n\nACME-90 Fix totals\n\n## 운영자에게 물을 때\n";
    recordStartRequested(db, id, minutes(900), brief);
    walk(db, id, 900, [startedOn("ACME-90")]);
    const panel = panelOf(render(page(db, id)), "brief");
    expect(panel).toContain(`aria-label="${runJson.brief.label}"`);
    expect(panel).toContain("Read AGENTS.md first.\n\nACME-90 Fix totals\n\n## 운영자에게 물을 때");
    expect(panel).not.toContain("<details");
  });

  it("Workspace 지시를 바꿔도 이미 시작한 런의 받은 지시서는 그대로다", () => {
    const { db } = seedDatabase();
    const id = assign(db, "ACME-91", 910);
    recordStartRequested(db, id, minutes(910), "Old rule.\n\nACME-91\n");
    walk(db, id, 910, [startedOn("ACME-91")]);
    saveWorkspaceBrief(db, {
      id: toWorkspaceId(found(db, id).workspace.id),
      brief: { before: "New rule.", after: "" },
    });
    expect(found(db, id).brief).toBe("Old rule.\n\nACME-91\n");
  });

  it("지시서를 보내기 전이거나 시작하지 못한 런에는 받은 지시서 구역이 없다", () => {
    const { db } = seedDatabase();
    const id = assign(db, "ACME-92", 920);
    recordStartRequested(db, id, minutes(920), "never received");
    expect(found(db, id).brief).toBeNull();
    walk(db, id, 920, [{ to: "ended", agentResult: "could-not-start", prState: "none" }]);
    expect(found(db, id).brief).toBeNull();
    const panel = panelOf(render(page(db, id)), "brief");
    expect(text(panel)).toContain(runJson.brief.none);
    expect(panel).not.toContain(`aria-label="${runJson.brief.label}"`);
  });
});

describe("Run 상세의 처리할 일 띠와 배치 (0174)", () => {
  const prUrl = "https://code.example.com/acme/web/pull/70";
  const endedWithPr = (
    ciFailed: boolean,
    conflict: boolean,
    {
      checkTotal = 4,
      keptWorktree = false,
      failed = false,
    }: { checkTotal?: number | null; keptWorktree?: boolean; failed?: boolean } = {},
  ) => {
    const { db } = seedDatabase();
    const id = assign(db, "ACME-70", 400);
    walk(db, id, 400, [
      startedOn("ACME-70"),
      {
        to: "ended",
        agentResult: failed ? "reported-failure" : "reported-success",
        prState: "open",
      },
    ]);
    updateRunRecords(db, id, {
      pullRequest: {
        id: toPullRequestId("70"),
        displayId: "#70",
        url: prUrl,
        ci: ciFailed ? "failure" : "success",
        checkedAt: minutes(403),
        signals: {
          open: true,
          headCommit: "abc",
          ciFailed,
          checkTotal,
          failedCount: ciFailed ? 1 : 0,
          failedChecks: ciFailed ? ["lint"] : [],
          checksTruncated: false,
          conflict,
          behindBy: 0,
        },
      },
    });
    const run = found(db, id);
    if (run.status.state !== "ended") throw new Error("run has not ended");
    return render({
      kind: "found",
      run: {
        ...run,
        report: "시계 adapter를 합쳤어요.",
        status: keptWorktree
          ? {
              ...run.status,
              keptWorktree: { reason: "unpushed-commits", removing: false },
            }
          : run.status,
      },
    });
  };
  const primaryLinks = (html: string): string[] =>
    [...html.matchAll(/<a [^>]*data-variant="primary"[^>]*>/g)].map(
      (match) => /href="([^"]+)"/.exec(match[0])?.[1] ?? "",
    );

  it("PR CI 가 실패한 Failed 런은 띠의 PR 버튼만 주이고, 이어서·처음부터 다시 맡기기는 보조다(GAN-144 Q2)", () => {
    const html = endedWithPr(true, false, { failed: true });
    expect(primaryLinks(html)).toHaveLength(1);
    expect(buttonsOf(html).filter((b) => b.variant === "primary")).toEqual([]);
    expect(buttonsOf(html)).toContainEqual({
      label: runJson.failedRun.retry,
      variant: "secondary",
    });
  });

  it("PR CI 가 실패한 끝난 런은 띠의 노란 버튼이 실패한 검사로 가고 할 일이 없다고 하지 않는다", () => {
    const html = endedWithPr(true, false);
    expect(text(html)).toContain(domain.runNextStep.body["pr-ci-failed"]);
    expect(text(html)).toContain(domain.runNextStep.action["pr-ci-failed"]);
    expect(primaryLinks(html)).toEqual([`${prUrl}/checks`]);
    expect(buttonsOf(html).filter((b) => b.variant === "primary")).toEqual([]);
    expect(text(html)).not.toContain("할 일이 없어요");
  });

  it("충돌한 PR 은 띠의 노란 버튼이 PR 로 간다", () => {
    const html = endedWithPr(false, true);
    expect(text(html)).toContain(domain.runNextStep.body["pr-conflict"]);
    expect(primaryLinks(html)).toEqual([prUrl]);
  });

  it.each([
    { step: "pr-conflict", ciFailed: false, conflict: true },
    { step: "pr-ci-failed", ciFailed: true, conflict: false },
  ] as const)(
    "$step 띠는 덧붙일 말과 보존 워크트리가 없으면 빈 본문을 두지 않는다(0177)",
    ({ step, ciFailed, conflict }) => {
      const html = endedWithPr(ciFailed, conflict, { checkTotal: null });
      const blocks = problemCalloutBlocks(html, domain.runNextStep.body[step]);
      expect(blocks).toHaveLength(2);
      expect(blocks[0]).toContain("<h3");
      expect(blocks[1]).toContain("<a ");
    },
  );

  it.each([
    { step: "pr-conflict", ciFailed: false, conflict: true },
    { step: "pr-ci-failed", ciFailed: true, conflict: false },
  ] as const)(
    "$step 띠는 보존 워크트리가 있으면 본문에 그 안내를 보인다(0177)",
    ({ step, ciFailed, conflict }) => {
      const html = endedWithPr(ciFailed, conflict, { checkTotal: null, keptWorktree: true });
      const blocks = problemCalloutBlocks(html, domain.runNextStep.body[step]);
      expect(blocks).toHaveLength(3);
      expect(text(blocks[1] ?? "")).toContain(runJson.keptWorktree["unpushed-commits"]);
      expect(text(blocks[1] ?? "")).toContain(runJson.keptWorktreeNext["unpushed-commits"]);
    },
  );

  it("Human Check 카드는 새 칸 본문을 Status ✓ 줄, 머지하면·되돌리려면 박스, 확인할 것 순서로 보인다(GAN-55)", () => {
    const { db, ids } = seedDatabase();
    const id = ids.get("ACME-11");
    if (id === undefined) throw new Error("no ACME-11");
    const body = [
      "PR #12 머지 확인",
      "설정 화면과 알림 연결 이전",
      "",
      "Status: 판정 통과, 필수 CI 5개 통과, head 1a2b3c4",
      "",
      "Check:",
      "- 설정 화면 캡처 (PR 본문)",
      "",
      "Effect: 옛 알림 연결 기록을 옮겨요",
      "",
      "Undo: revert 뒤 다시 연결",
      "",
      "Refs: https://github.com/acme/app/pull/12, docs/guide/settings-guide.md",
    ].join("\n");
    recordRunQuestions(db, id, [
      { id: toQuestionId("q-55"), kind: "human-check", body, options: [], askedAt: minutes(50) },
    ]);
    const html = render(page(db, id));
    const start = html.indexOf("data-human-check-brief");
    expect(start).toBeGreaterThan(-1);
    const brief = html.slice(start);
    const statuses = [...brief.matchAll(/data-status-look="(\w+)"/g)].map((match) => match[1]);
    expect(statuses).toEqual(["result", "result", "commit"]);
    const order = [
      "PR #12 머지 확인",
      "설정 화면과 알림 연결 이전",
      "✓",
      "판정 통과",
      "head 1a2b3c4",
      "data-human-check-effect",
      questionJson.humanCheck.effect,
      "옛 알림 연결 기록을 옮겨요",
      questionJson.humanCheck.undo,
      "revert 뒤 다시 연결",
      questionJson.humanCheck.checks,
      "설정 화면 캡처",
      "data-check-note",
      "PR 본문",
      "settings-guide.md",
    ].map((part) => brief.indexOf(part));
    expect(order.every((index) => index >= 0)).toBe(true);
    expect(order).toEqual(order.toSorted((a, b) => a - b));
    const shown = text(brief);
    for (const label of ["Status:", "Check:", "Effect:", "Undo:", "Refs:"])
      expect(shown).not.toContain(label);
    expect(shown).not.toContain("docs/guide/");
  });

  it("Effect·Undo 가 있으면 옛 Risk 줄은 박스에 붙이지 않는다(GAN-55)", () => {
    const { db, ids } = seedDatabase();
    const id = ids.get("ACME-11");
    if (id === undefined) throw new Error("no ACME-11");
    const body = [
      "PR #12 머지 확인",
      "",
      "Effect: 옛 기록을 옮겨요",
      "",
      "Risk: 되돌리기 쉬워요",
      "",
      "Refs: N/A, docs/guide/settings-guide.md",
    ].join("\n");
    recordRunQuestions(db, id, [
      { id: toQuestionId("q-56"), kind: "human-check", body, options: [], askedAt: minutes(50) },
    ]);
    const brief = text(render(page(db, id)).split("data-human-check-brief")[1] ?? "");
    expect(brief).toContain("옛 기록을 옮겨요");
    expect(brief).not.toContain("되돌리기 쉬워요");
    expect(brief).toContain("N/A");
    expect(brief).toContain("settings-guide.md");
    expect(brief).not.toContain("docs/guide/");
  });

  it("Question 은 띠의 답하기가 보조 버튼이고 노란 버튼은 보내기 하나다", () => {
    const { db, ids } = seedDatabase();
    const id = ids.get("ACME-11");
    if (id === undefined) throw new Error("no ACME-11");
    recordRunQuestions(db, id, [
      { id: toQuestionId("q-1"), body: "계속할까요?", options: ["네"], askedAt: minutes(50) },
    ]);
    const buttons = buttonsOf(render(page(db, id)));
    expect(buttons.find((b) => b.label === domain.runNextStep.action.question)?.variant).toBe(
      "secondary",
    );
    expect(buttons.filter((b) => b.variant === "primary").map((b) => b.label)).toEqual([
      questionJson.send,
    ]);
  });

  it("Permission 은 띠에 허용 안내만 두고 노란 버튼이 없다", () => {
    const { db, ids } = seedDatabase();
    const id = ids.get("ACME-11");
    if (id === undefined) throw new Error("no ACME-11");
    recordPermissionWaits(db, id, [
      { id: toPermissionRequestId("perm-1"), detail: "Bash: ls", requestedAt: minutes(50) },
    ]);
    const html = render(page(db, id));
    expect(text(html)).toContain(domain.runNextStep.body.permission);
    expect(buttonsOf(html).filter((b) => b.variant === "primary")).toEqual([]);
  });

  it("Paused 런의 재개하기는 띠에 하나만 있다", () => {
    const { db, ids } = seedDatabase();
    const id = ids.get("ACME-10");
    if (id === undefined) throw new Error("no ACME-10");
    changeRunState(db, id, { to: "paused" }, minutes(90));
    const resumes = buttonsOf(render(page(db, id))).filter(
      (b) => b.label === runJson.control.resume,
    );
    expect(resumes).toEqual([{ variant: "primary", label: runJson.control.resume }]);
  });

  it("Disconnected 와 Failed 는 띠에 문장을 보이고 노란 button 이 없다", () => {
    const { db, ids } = seedDatabase();
    const disconnected = render(page(db, ids.get("ACME-12")));
    expect(text(disconnected)).toContain(domain.runNextStep.body.disconnected);
    expect(buttonsOf(disconnected).filter((b) => b.variant === "primary")).toEqual([]);
    const extra = addExtraEnded(db);
    const failed = render(page(db, extra.get("ACME-24")));
    expect(text(failed)).toContain(runJson.failedBand.next.retry);
    expect(buttonsOf(failed).filter((b) => b.variant === "primary")).toEqual([
      { variant: "primary", label: runJson.failedRun.retry },
    ]);
    expect(buttonsOf(failed).filter((b) => b.variant === "answer")).toEqual([]);
  });

  it("처리할 일이 없는 Running 런은 띠 없이 조용한 한 줄만 둔다", () => {
    const { db, ids } = seedDatabase();
    const html = render(page(db, ids.get("ACME-10")));
    expect(text(html)).toContain(runJson.reason.running);
    for (const body of Object.values(domain.runNextStep.body)) {
      expect(text(html)).not.toContain(body);
    }
    expect(primaryLinks(html)).toEqual([]);
  });

  it("CI 가 도는 중이면 PR 구역에 그 상태와 검사 수를 함께 보인다", () => {
    const { db, ids } = seedDatabase();
    const run = found(db, ids.get("ACME-2"));
    if (run.pullRequest === null) throw new Error("no PR");
    const html = render({
      kind: "found",
      run: {
        ...run,
        pullRequest: {
          ...run.pullRequest,
          ci: "pending",
          signals: {
            ciFailed: false,
            checkTotal: 4,
            failedCount: 0,
            failedChecks: [],
            checksTruncated: false,
            conflict: false,
            behindBy: 0,
            checkedAt: minutes(100).toISOString(),
          },
        },
      },
    });
    expect(valueOf(html, runJson.pr.ci)).toBe(
      `${runJson.ci.pending} · ${runJson.pr.checks.replace("{total}", "4")}`,
    );
  });

  it("CI 를 못 읽어도 마지막으로 아는 실패는 PR 구역에 실패로 보인다", () => {
    const { db, ids } = seedDatabase();
    const run = found(db, ids.get("ACME-2"));
    if (run.pullRequest === null) throw new Error("no PR");
    const html = render({
      kind: "found",
      run: {
        ...run,
        pullRequest: {
          ...run.pullRequest,
          ci: "unavailable",
          signals: {
            ciFailed: true,
            checkTotal: null,
            failedCount: 0,
            failedChecks: [],
            checksTruncated: false,
            conflict: null,
            behindBy: null,
            checkedAt: minutes(100).toISOString(),
          },
        },
      },
    });
    expect(valueOf(html, runJson.pr.ci)).toContain(runJson.ci.failure);
    expect(valueOf(html, runJson.pr.ci)).not.toContain(runJson.ci.unavailable);
  });

  it("지우는 중인 워크트리에는 지워 달라는 안내를 보이지 않는다", () => {
    const { db, ids } = seedDatabase();
    const id = ids.get("ACME-3");
    if (id === undefined) throw new Error("no ACME-3");
    updateRunRecords(db, id, { worktreeKept: "unpushed-commits" });
    removeWorktreeRequest(db, id, minutes(110));
    expect(text(render(page(db, id)))).not.toContain(runJson.keptWorktreeNext["unpushed-commits"]);
  });

  it("새 런이 생긴 옛 런도 워크트리를 남긴 이유와 다음 행동을 보인다", () => {
    const { db, ids } = seedDatabase();
    const id = ids.get("ACME-3");
    if (id === undefined) throw new Error("no ACME-3");
    updateRunRecords(db, id, { worktreeKept: "uncommitted-changes" });
    const run = found(db, id);
    const newer = new Date(Date.parse(run.assignedAt) + 60_000).toISOString();
    const html = render({
      kind: "found",
      run: {
        ...run,
        otherRuns: [{ id: "run-new", assignedAt: newer, state: "running" }],
      },
    });
    expect(text(html)).toContain(
      `${runJson.keptWorktree["uncommitted-changes"]} ${runJson.keptWorktreeNext["uncommitted-changes"]}`,
    );
    expect(labels(html)).toContain(runJson.removeWorktree.trigger);
  });

  it("다음 런으로 넘긴 PR 은 지난 CI 실패를 문제로 보이지 않는다", () => {
    const { db, ids } = seedDatabase();
    const run = found(db, ids.get("ACME-2"));
    if (run.pullRequest === null) throw new Error("no PR");
    const html = render({
      kind: "found",
      run: {
        ...run,
        prHandedOver: true,
        pullRequest: { ...run.pullRequest, ci: "failure", signals: null },
      },
    });
    expect(text(html)).not.toContain(runJson.pr.checksLink);
    expect(html).not.toContain('data-signal-tone="problem"');
  });

  it("끝난 런의 이어서 맡기기는 보조 버튼이다", () => {
    const { db } = seedDatabase();
    const id = assign(db, "ACME-71", 400);
    walk(db, id, 400, [
      startedOn("ACME-71"),
      { to: "ended", agentResult: "reported-success", prState: "none" },
    ]);
    const run = found(db, id);
    const html = render({
      kind: "found",
      run: {
        ...run,
        continueOffer: {
          sourceNumber: 1,
          nextNumber: 2,
          runnerName: "runner-a",
          place: "same-worktree",
          hasReport: false,
          hasWorkspaceBrief: false,
          agent: "gone",
          agentStopRequested: false,
        },
      },
    });
    expect(buttonsOf(html).find((b) => b.label === runJson.continue.trigger)?.variant).toBe(
      "secondary",
    );
  });

  it("머리에 PR 링크가 있고, PR 카드는 정보 탭에 있다", () => {
    const html = endedWithPr(true, false);
    const header = /<header[^]*?<\/header>/.exec(html)?.[0] ?? "";
    expect(header).toContain(`href="${prUrl}"`);
    expect(text(header)).toContain(runJson.head.pr.replace("{pr}", "#70"));
    const info = panelOf(html, "info");
    expect(info.match(/aria-label="PR #70"/g)).toHaveLength(1);
    expect(panelOf(html, "exchange")).not.toContain('aria-label="PR #70"');
  });

  it("완료 보고는 레인의 에이전트 카드이고 끝남 축 사건 앞에 있으며 따로 있던 카드는 없다", () => {
    const { db } = seedDatabase();
    const id = assign(db, "ACME-71", 400);
    walk(db, id, 400, [
      startedOn("ACME-71"),
      {
        to: "ended",
        agentResult: "reported-success",
        prState: "none",
        reportBody: "시계 adapter를 합쳤어요.",
      },
    ]);
    const html = render(page(db, id));
    const lane = laneOf(html);
    const reportAt = lane.indexOf("시계 adapter를 합쳤어요.");
    const cardAt = lane.lastIndexOf('data-lane-card="agent"', reportAt);
    expect(reportAt).toBeGreaterThan(-1);
    expect(text(lane.slice(cardAt))).toContain(runJson.lane.report);
    expect(lane.indexOf(">종료<")).toBeGreaterThan(reportAt);
    expect(html).not.toMatch(/<h2[^>]*>완료 보고<\/h2>/);
  });

  it("PR 열림·머지 시각이 있으면 지나온 일에 PR 열림·머지 사건을 시각 순서로 보이고, 비면 보이지 않는다", () => {
    const { db } = seedDatabase();
    const id = assign(db, "ACME-40", 50);
    walk(db, id, 50, [
      startedOn("ACME-40"),
      { to: "ended", agentResult: "reported-success", prState: "open" },
    ]);
    const pullRequest = {
      id: toPullRequestId("pr-42"),
      displayId: "#42",
      url: "https://example.com/acme/web/pull/42",
      ci: "success" as const,
      checkedAt: minutes(52),
    };
    const opened = "PR #42를 열었어요";
    const merged = "PR #42 머지됐어요";
    const timeline = () => text(laneOf(render(page(db, id))));

    updateRunRecords(db, id, { pullRequest });
    expect(timeline()).not.toContain(opened);
    expect(timeline()).not.toContain(merged);

    db.$client
      .prepare("UPDATE runs SET pr_opened_at = ?, pr_merged_at = ?")
      .run(minutes(51).getTime(), minutes(60).getTime());
    const body = timeline();
    const endedAt = body.indexOf(runJson.timeline.ended);
    expect(body.indexOf(opened)).toBeGreaterThan(-1);
    expect(body.indexOf(opened)).toBeLessThan(endedAt);
    expect(body.indexOf(merged)).toBeGreaterThan(endedAt);
  });

  it("정보 탭은 PR 카드, 러너·에이전트·브랜치·워크트리, 기다린 시간·일한 시간·결과, 같은 티켓의 다른 런이다", () => {
    const html = endedWithPr(false, false);
    const info = panelOf(html, "info");
    const labels = [...info.matchAll(/<dt[^>]*>([^<]*)<\/dt>/g)].map((match) => match[1]);
    expect(labels.slice(labels.indexOf(runJson.props.runner))).toEqual([
      runJson.props.runner,
      runJson.props.agentModel,
      runJson.props.branch,
      runJson.props.worktree,
      runJson.props.waitedExecuted,
      runJson.props.result,
    ]);
    expect(info.indexOf('aria-label="PR #70"')).toBeLessThan(info.indexOf(runJson.props.runner));
    expect(valueOf(info, runJson.props.branch)).toBe("acme/acme-70");
    expect(valueOf(info, runJson.props.result)).toBe(domain.agentResult["reported-success"]);
    expect(info).toContain('href="/runs?runner=');
  });

  it("탭은 주고받은 말·받은 지시서·터미널 끝부분·정보 넷이고 기본은 주고받은 말이다", () => {
    const html = endedWithPr(false, false);
    const tabs = [...html.matchAll(/<button[^>]*role="tab"[^>]*>([^]*?)<\/button>/g)].map(
      (match) => ({
        selected: match[0].includes('aria-selected="true"'),
        label: text(match[1] ?? "").trim(),
      }),
    );
    expect(tabs.map((tab) => tab.label)).toEqual([
      expect.stringContaining(runJson.tabs.exchange),
      runJson.tabs.brief,
      runJson.tabs.log,
      runJson.tabs.info,
    ]);
    expect(tabs.filter((tab) => tab.selected).map((tab) => tab.label)).toEqual([
      expect.stringContaining(runJson.tabs.exchange),
    ]);
    expect(panelOf(html, "log")).toContain(runJson.log.title);
  });
});

describe("Run 상세 화면", () => {
  it("에이전트 결과 아홉과 PR 상태 넷이 각각의 칸에, 요약 결과(Canceled 포함)가 계산 표대로 보인다", () => {
    const { db, ids } = seedDatabase();
    const extra = addExtraEnded(db);
    const cases = [
      ...endedCases.map((c) => ({ ...c, id: ids.get(c.key) })),
      ...extraEndedCases.map((c) => ({ ...c, id: extra.get(c.key) })),
    ];
    for (const c of cases) {
      const html = render(page(db, c.id));
      const body = text(html);
      const quiet = runNextStep(nextStepInputOfDetail(found(db, c.id))) === "none";
      expect({
        key: c.key,
        agent: body.includes(domain.agentResult[c.agentResult]),
        pr: c.prState === "none" || body.includes(domain.prState[c.prState]),
        summary: body.includes(domain.summary[c.summary]),
        reason: !quiet || body.includes(runJson.reason[c.summary]),
      }).toEqual({ key: c.key, agent: true, pr: true, summary: true, reason: true });
    }
  });

  it.each(["no-access", "other"] as const)(
    "PR 정보를 읽지 못한 런(%s)은 못 읽음과 이유, 할 일을 보인다 (0144)",
    (reason) => {
      const { db } = seedDatabase();
      const id = assign(db, "ACME-40", 400);
      walk(db, id, 400, [
        startedOn("ACME-40"),
        {
          to: "ended",
          agentResult: "reported-success",
          prState: "unknown",
          prReadError: reason,
        },
      ]);
      expect(found(db, id).status).toMatchObject({ prState: "unknown", prReadError: reason });
      const html = render(page(db, id));
      const body = text(html);
      expect(body).toContain(`${runJson.prUnread.title} ${runJson.prUnread[reason]}`);
      expect(body).toContain(`PR ${domain.prState.unknown}`);
      expect(pillsOf(html).map((pill) => pill.label)).toEqual([domain.summary.succeeded]);
    },
  );

  it("저장소를 볼 수 없어 PR 을 못 읽은 런은 러너와 서버의 gh 계정 진단을 함께 보인다 (0207)", () => {
    const { db } = seedDatabase();
    const id = assign(db, "ACME-40", 400);
    walk(db, id, 400, [
      startedOn("ACME-40"),
      {
        to: "ended",
        agentResult: "reported-success",
        prState: "unknown",
        prReadError: "no-access",
      },
    ]);
    const runnerId = getRun(db, toRunId(id))?.runnerId;
    if (runnerId === null || runnerId === undefined) throw new Error("runner");
    recordGhAccounts(db, {
      runnerId,
      readAt: now,
      reading: {
        kind: "logged-in",
        accounts: [{ host: "github.com", login: "acme-dev", active: true, expired: false }],
      },
    });
    const server = { ghLogins: ["my-personal"], tokenSaved: true, tokenOnly: false };
    const body = text(render(loadRunDetail(db, id, now, server)));
    expect(body).toContain(`${runJson.prUnread.title} ${runJson.prUnread["no-access"]}`);
    expect(body).toContain(
      "는 acme-dev, 서버는 my-personal 계정으로 읽어요. 서버 계정이 이 저장소를 볼 수 없어요.",
    );
    expect(text(render(loadRunDetail(db, id, now)))).not.toContain("서버는");
  });

  it("열린 PR 의 검사·충돌·뒤처짐을 PR 구역에 줄로 보이고 요약 결과는 그대로다 (0150)", () => {
    const { db } = seedDatabase();
    const id = assign(db, "ACME-42", 400);
    walk(db, id, 400, [
      startedOn("ACME-42"),
      { to: "ended", agentResult: "reported-success", prState: "open" },
    ]);
    updateRunRecords(db, id, {
      pullRequest: {
        id: toPullRequestId("12"),
        displayId: "#12",
        url: "https://code.example.com/acme/web/pull/12",
        ci: "failure",
        checkedAt: minutes(403),
        signals: {
          open: true,
          headCommit: "abc",
          ciFailed: true,
          checkTotal: 4,
          failedCount: 2,
          failedChecks: ["lint", "e2e"],
          checksTruncated: false,
          conflict: true,
          behindBy: 3,
        },
      },
    });
    const html = render(page(db, id));
    expect(valueOf(html, runJson.pr.ci)).toContain(
      runJson.pr.failedChecks
        .replace("{total}", "4")
        .replace("{failed}", "2")
        .replace("{names}", "lint, e2e"),
    );
    expect(valueOf(html, runJson.pr.conflict)).toBe(runJson.pr.hasConflict);
    expect(valueOf(html, runJson.pr.base)).toBe(runJson.pr.behindBy.replace("{count}", "3"));
    const readTime = labeledTimesOf(html).find((time) => time.title === runJson.pr.readLabel);
    expect(readTime?.hidden).toBe(runJson.pr.readLabel);
    expect(readTime?.visible).toMatch(/^\d{2}:\d{2}$/);
    expect(text(html)).not.toMatch(/\d{2}:\d{2} 읽음/);
    const endedTime = labeledTimesOf(html).find((time) => time.title === runJson.when.endedLabel);
    expect(endedTime).toMatchObject({ hidden: runJson.when.endedLabel });
    expect(text(html)).toContain(`${runJson.when.endedLabel} ${endedTime?.visible ?? "?"} · `);
    expect(text(html)).not.toContain(`${endedTime?.visible ?? "?"} 끝남`);
    expect(pillsOf(html).map((pill) => pill.label)).toEqual([domain.summary.succeeded]);
    expect(text(html)).not.toContain("CI 다시");
  });

  it("도는 런의 열린 PR 은 보이고, 다시 읽지 않게 된 끝난 런은 지난 값을 보이지 않는다 (0150)", () => {
    const { db } = seedDatabase();
    const id = assign(db, "ACME-44", 400);
    walk(db, id, 400, [startedOn("ACME-44")]);
    updateRunRecords(db, id, {
      pullRequest: {
        id: toPullRequestId("14"),
        displayId: "#14",
        url: "https://code.example.com/acme/web/pull/14",
        ci: "failure",
        checkedAt: minutes(403),
        signals: {
          open: true,
          headCommit: "abc",
          ciFailed: true,
          checkTotal: 4,
          failedCount: 1,
          failedChecks: ["lint"],
          checksTruncated: false,
          conflict: true,
          behindBy: 3,
        },
      },
    });
    expect(valueOf(render(page(db, id)), runJson.pr.conflict)).toBe(runJson.pr.hasConflict);

    walk(db, id, 410, [{ to: "ended", agentResult: "reported-success", prState: "open" }]);
    expect(valueOf(render(page(db, id)), runJson.pr.conflict)).toBe(runJson.pr.hasConflict);

    updateRunRecords(db, id, { worktreeRemovedAt: minutes(420) });
    expect(valueOf(render(page(db, id)), runJson.pr.conflict)).toBeUndefined();
  });

  it("같은 커밋에서 PR 정보만 못 읽으면 지난 검사 결과 대신 새 CI 값을 따른다 (0150)", () => {
    const { db } = seedDatabase();
    const id = assign(db, "ACME-46", 400);
    walk(db, id, 400, [startedOn("ACME-46")]);
    const pullRequest = {
      id: toPullRequestId("16"),
      displayId: "#16",
      url: "https://code.example.com/acme/web/pull/16",
      headCommit: "abc",
    };
    updateRunRecords(db, id, {
      pullRequest: {
        ...pullRequest,
        ci: "failure",
        checkedAt: minutes(403),
        signals: {
          open: true,
          headCommit: "abc",
          ciFailed: true,
          checkTotal: 4,
          failedCount: 1,
          failedChecks: ["lint"],
          checksTruncated: false,
          conflict: true,
          behindBy: 3,
        },
      },
    });
    updateRunRecords(db, id, {
      pullRequest: { ...pullRequest, ci: "success", checkedAt: minutes(404), signals: null },
    });
    expect(found(db, id).pullRequest?.signals).toMatchObject({
      ciFailed: false,
      checkTotal: null,
      failedCount: 0,
      failedChecks: [],
      conflict: true,
      behindBy: 3,
    });
  });

  it("같은 커밋에서 CI 를 아예 못 읽으면 지난 CI 실패 표시를 둔다 (0150)", () => {
    const { db } = seedDatabase();
    const id = assign(db, "ACME-47", 400);
    walk(db, id, 400, [startedOn("ACME-47")]);
    const pullRequest = {
      id: toPullRequestId("17"),
      displayId: "#17",
      url: "https://code.example.com/acme/web/pull/17",
      headCommit: "abc",
    };
    updateRunRecords(db, id, {
      pullRequest: {
        ...pullRequest,
        ci: "failure",
        checkedAt: minutes(403),
        signals: {
          open: true,
          headCommit: "abc",
          ciFailed: true,
          checkTotal: 4,
          failedCount: 1,
          failedChecks: ["lint"],
          checksTruncated: false,
          conflict: false,
          behindBy: 0,
        },
      },
    });
    updateRunRecords(db, id, {
      pullRequest: { ...pullRequest, ci: "unavailable", checkedAt: minutes(404), signals: null },
    });
    expect(found(db, id).pullRequest?.signals).toMatchObject({ ciFailed: true, checkTotal: null });
  });

  it("PR 정보를 못 읽은 도는 런도 Actions 로 읽은 CI 실패는 표시한다 (0150)", () => {
    const { db } = seedDatabase();
    const id = assign(db, "ACME-45", 400);
    walk(db, id, 400, [startedOn("ACME-45")]);
    updateRunRecords(db, id, {
      pullRequest: {
        id: toPullRequestId("15"),
        displayId: "#15",
        url: "https://code.example.com/acme/web/pull/15",
        ci: "failure",
        checkedAt: minutes(403),
        signals: null,
      },
    });
    expect(found(db, id).pullRequest?.signals).toMatchObject({ ciFailed: true, conflict: null });
  });

  it("병합된 PR 에는 충돌과 뒤처짐 줄을 보이지 않는다 (0150)", () => {
    const { db } = seedDatabase();
    const id = assign(db, "ACME-43", 400);
    walk(db, id, 400, [
      startedOn("ACME-43"),
      { to: "ended", agentResult: "reported-success", prState: "merged" },
    ]);
    updateRunRecords(db, id, {
      pullRequest: {
        id: toPullRequestId("13"),
        displayId: "#13",
        url: "https://code.example.com/acme/web/pull/13",
        ci: "success",
        checkedAt: minutes(403),
        signals: {
          open: false,
          headCommit: "abc",
          ciFailed: false,
          checkTotal: 4,
          failedCount: 0,
          failedChecks: [],
          checksTruncated: false,
          conflict: null,
          behindBy: null,
        },
      },
    });
    const html = render(page(db, id));
    expect(valueOf(html, runJson.pr.conflict)).toBeUndefined();
    expect(valueOf(html, runJson.pr.base)).toBeUndefined();
  });

  it("제목은 할당 때 저장한 티켓 제목이고, 머리 링크에 키를 함께 보인다(ADR 0010 9번, 0064)", () => {
    const { db } = seedDatabase();
    const html = render(page(db, addTitledRun(db, "ACME-30", "결제 실패 재시도")));
    expect(html).toMatch(/<h1[^>]*>결제 실패 재시도<\/h1>/);
    expect(text(/<header[^]*?<\/header>/.exec(html)?.[0] ?? "")).toContain("ACME-30");
  });

  it("제목을 모르는 런은 키를 제목으로 보인다", () => {
    const { db, ids } = seedDatabase();
    expect(render(page(db, ids.get("ACME-2")))).toMatch(/<h1[^>]*>ACME-2<\/h1>/);
  });

  it("에이전트는 ID 대신 공용 에이전트 이름으로 보인다", () => {
    const { db, ids } = seedDatabase();
    expect(valueOf(render(page(db, ids.get("ACME-2"))), runJson.props.agentModel)).toContain(
      "Claude Code",
    );
  });

  it("런에 적은 모델을 보이고, 정하지 않았으면 러너 기본값을 쓴다고 보인다(0043)", () => {
    const { db, ids } = seedDatabase();
    expect(valueOf(render(page(db, ids.get("ACME-2"))), runJson.props.agentModel)).toContain(
      runJson.props.defaultModel,
    );
    const id = assign(db, "ACME-90", 500, "sonnet");
    expect(valueOf(render(page(db, id)), runJson.props.agentModel)).toContain("sonnet");
  });

  it("러너에 닿지 못한 채 끝난 취소 런은 워크트리를 남긴 이유와 지우기 버튼을 보인다", () => {
    const { db } = seedDatabase();
    const extra = addExtraEnded(db);
    const kept = render(page(db, extra.get("ACME-22")));
    expect(text(kept)).toContain(runJson.keptWorktree["runner-unreached"]);
    expect(labels(kept)).toContain(runJson.removeWorktree.trigger);
    const removed = render(page(db, extra.get("ACME-21")));
    expect(text(removed)).not.toContain(runJson.keptWorktree["runner-unreached"]);
    expect(labels(removed)).not.toContain(runJson.removeWorktree.trigger);
  });

  it("PR 구역에 PR 번호와 지금 PR 상태를 보이고, 이후 PR 상태가 있으면 그것을 보인다 (0145, 0174)", () => {
    const { db, ids } = seedDatabase();
    const id = ids.get("ACME-2");
    if (id === undefined) throw new Error("no ACME-2");
    const body = (): string => text(render(page(db, id)));
    expect(body()).toContain(`PR #2 ${domain.prState.open}`);
    updateRunRecords(db, id, { laterPrState: { state: "merged", at: minutes(110) } });
    expect(body()).toContain(`PR #2 ${domain.prState.merged}`);
    const noPr = text(render(page(db, ids.get("ACME-4"))));
    expect(noPr).not.toContain(runJson.pr.open);
  });

  it("Succeeded 인데 PR 이 없으면 워크트리를 남겼다고 보이고 워크트리 지우기를 둔다 (0145 R7-2·R7-3)", () => {
    const { db } = seedDatabase();
    const id = assign(db, "ACME-41", 400);
    walk(db, id, 400, [
      startedOn("ACME-41"),
      { to: "ended", agentResult: "reported-success", prState: "none" },
    ]);
    const html = render(page(db, id));
    const body = text(html);
    expect(body).toContain(`${runJson.keptWorktree["no-pr"]} ${runJson.keptWorktreeNext["no-pr"]}`);
    expect(body).not.toContain("할 일이 없어요");
    expect(labels(html)).toContain(runJson.removeWorktree.trigger);
    expect(html).toMatch(/data-variant="danger"[^>]*>워크트리 지우기|워크트리 지우기/);
  });

  it.each(["uncommitted-changes", "unpushed-commits", "check-failed"] as const)(
    "worker 가 일이 남아 남긴 워크트리(%s)는 그 이유를 보인다 (0145 R7-1)",
    (reason) => {
      const { db, ids } = seedDatabase();
      const id = ids.get("ACME-3");
      if (id === undefined) throw new Error("no ACME-3");
      updateRunRecords(db, id, { worktreeKept: reason });
      const html = render(page(db, id));
      expect(text(html)).toContain(
        `${runJson.keptWorktree[reason]} ${runJson.keptWorktreeNext[reason]}`,
      );
      expect(labels(html)).toContain(runJson.removeWorktree.trigger);
    },
  );

  it("워크트리 지우기를 요청하면 버튼 대신 지우는 중을 상태 문장으로 보인다 (0145 R7-3)", () => {
    const { db, ids } = seedDatabase();
    const id = ids.get("ACME-3");
    if (id === undefined) throw new Error("no ACME-3");
    updateRunRecords(db, id, { worktreeKept: "unpushed-commits" });
    removeWorktreeRequest(db, id, minutes(110));
    const html = render(page(db, id));
    expect(labels(html)).not.toContain(runJson.removeWorktree.trigger);
    expect(html).toMatch(new RegExp(`role="status"[^>]*>${runJson.removeWorktree.pending}<`));
  });

  it("시작하지 않고 끝난 런은 0초 만에 끝났다고 하지 않는다", () => {
    const { db } = seedDatabase();
    const extra = addExtraEnded(db);
    const body = text(render(page(db, extra.get("ACME-23"))));
    expect(body).toContain("시작하지 않고 1분 기다린 뒤 끝났어요");
    expect(body).not.toContain("만에 끝났어요");
  });

  it("시작할 수 없음 런은 시작 오류를 보인다", () => {
    const { db } = seedDatabase();
    const id = assign(db, "ACME-30", 60);
    recordStartFailure(db, id, { failures: 3, error: "worker-start: project not found" });
    walk(db, id, 60, [{ to: "ended", agentResult: "could-not-start", prState: "none" }]);
    const body = text(render(page(db, id)));
    expect(body).toContain(runJson.startError.title);
    expect(body).toContain("worker-start: project not found");
  });

  it("Disconnected 런은 연결 끊김과 ssh 가 실패하기 시작한 시각을 보인다", () => {
    const { db, ids } = seedDatabase();
    const id = ids.get("ACME-12");
    if (id === undefined) throw new Error("no ACME-12");
    updateRunRecords(db, id, { unreachableSince: minutes(40) });
    const body = text(render(page(db, id)));
    expect(body).toContain(domain.runState.disconnected);
    expect(body).toContain("09:40부터 러너에 닿지 않아요");
    expect(body).toContain(runJson.timeline.unreachable);
  });

  it("같은 런의 타임라인 시각을 운영자 시간대로 보인다(0044)", () => {
    const { db, ids } = seedDatabase();
    const id = ids.get("ACME-12");
    if (id === undefined) throw new Error("no ACME-12");
    updateRunRecords(db, id, { unreachableSince: minutes(40) });
    const detail = page(db, id);
    expect(text(render(detail))).toContain("09:40부터 러너에 닿지 않아요");
    expect(text(render(detail, "Asia/Seoul"))).toContain("18:40부터 러너에 닿지 않아요");
    expect(text(render(detail, "America/Los_Angeles"))).toContain("01:40부터 러너에 닿지 않아요");
  });

  it("워크트리를 지우지 않은 러너 연결 끊김 런은 워크트리를 남긴 이유와 지우기 버튼을 보인다", () => {
    const { db, ids } = seedDatabase();
    const html = render(page(db, ids.get("ACME-5")));
    expect(text(html)).toContain(
      `${runJson.keptWorktree["runner-disconnected"]} ${runJson.keptWorktreeNext["runner-disconnected"]}`,
    );
    expect(labels(html)).toContain(runJson.removeWorktree.trigger);
    const removed = render(page(db, ids.get("ACME-3")));
    expect(text(removed)).not.toContain(runJson.keptWorktree["runner-disconnected"]);
    expect(labels(removed)).not.toContain(runJson.removeWorktree.trigger);
  });

  it("Ended 가 아닌 런에서만 취소 행동이 보이고, 취소 요청이 있으면 취소 중을 보인다", () => {
    const { db, ids } = seedDatabase();
    for (const key of ["ACME-10", "ACME-11", "ACME-12", "ACME-13"]) {
      expect({
        key,
        cancel: render(page(db, ids.get(key))).includes(runJson.cancel.trigger),
      }).toEqual({ key, cancel: true });
    }
    for (const c of endedCases) {
      expect(render(page(db, ids.get(c.key)))).not.toContain(runJson.cancel.trigger);
    }
    const running = ids.get("ACME-10");
    if (running === undefined) throw new Error("no ACME-10");
    expect(cancelRunRequest(db, running, minutes(100))).toEqual({ ok: true });
    const pending = render(page(db, running));
    expect(pending).toContain(runJson.cancelPending);
    expect(pending).not.toContain(runJson.cancel.trigger);
  });

  it("Running 런은 멈추기, 요청 중이면 멈추는 중, 실패하면 이유를 알림 역할 없이 보인다(0118)", () => {
    const { db, ids } = seedDatabase();
    const running = ids.get("ACME-10");
    if (running === undefined) throw new Error("no ACME-10");
    expect(labels(render(page(db, running)))).toContain(runJson.control.pause);

    expect(requestRunControl(db, running, "pause", minutes(100))).toMatchObject({ ok: true });
    const pending = render(page(db, running));
    expect(text(pending)).toContain(runJson.control.pausePending);
    expect(labels(pending)).not.toContain(runJson.control.pause);

    completeRunControlRequest(db, {
      runId: running,
      requestedAt: minutes(100),
      completedAt: minutes(115),
      error: "runner-unreachable",
    });
    const failed = render(page(db, running));
    const reason = runJson.control.pauseFailed.replace(
      "{reason}",
      domain.runControlFailure["runner-unreachable"],
    );
    expect(text(failed)).toContain(reason);
    expect(failed).not.toMatch(/role="alert"[^>]*>[^<]*멈추지 못했어요/);
    expect(labels(failed)).toContain(runJson.control.pause);

    const later = loadRunDetail(db, running, minutes(126));
    expect(later.kind === "found" ? later.run.control : "missing").toBeNull();
  });

  it("러너에서 멈춘 런과 보고 없이 멈춘 런은 이유를 다르게 보이고, 보고 없이 멈추면 마지막 출력을 접지 않고 보인다(0120)", () => {
    const { db, ids } = seedDatabase();
    const id = ids.get("ACME-10");
    if (id === undefined) throw new Error("no ACME-10");
    expect(changeRunState(db, id, { to: "paused", source: "runner" }, minutes(90))).toMatchObject({
      ok: true,
    });
    const onRunner = text(render(page(db, id)));
    expect(onRunner).toContain(
      runJson.reason.paused.replace("{source}", domain.pauseSource.runner),
    );
    expect(onRunner).not.toContain(runJson.lane.lastOutput);
    expect(onRunner).not.toContain(runJson.lastOutput.title);

    expect(changeRunState(db, id, { to: "running" }, minutes(95))).toMatchObject({ ok: true });
    expect(
      changeRunState(db, id, { to: "paused", source: "unreported" }, minutes(100)),
    ).toMatchObject({ ok: true });
    updateRunRecords(db, id, {
      lastLog: ["[assistant] 로그인 버튼을 고쳤어요", "[assistant] 시험을 돌릴게요", "❯"],
    });
    const detail = found(db, id);
    expect(detail.status).toMatchObject({
      state: "paused",
      pauseSource: "unreported",
      lastOutput: ["[assistant] 로그인 버튼을 고쳤어요", "[assistant] 시험을 돌릴게요", "❯"],
    });
    const html = render(page(db, id));
    expect(text(html)).toContain(
      runJson.reason.paused.replace("{source}", domain.pauseSource.unreported),
    );
    const lane = laneOf(html);
    const quote = lane.slice(lane.indexOf("data-lane-quote"));
    expect(text(quote)).toContain(runJson.lane.lastOutput);
    expect(text(quote)).toContain("시험을 돌릴게요");
    expect(lane).not.toContain("로그인 버튼을 고쳤어요");
    const logPanel = text(panelOf(html, "log"));
    expect(logPanel).toContain(runJson.lastOutput.title);
    expect(logPanel).toContain("로그인 버튼을 고쳤어요");

    updateRunRecords(db, id, { lastLog: null });
    const empty = render(page(db, id));
    expect(laneOf(empty)).not.toContain("data-lane-quote");
    expect(text(panelOf(empty, "log"))).toContain(runJson.lastOutput.none);
  });

  it("Paused 런은 Paused 알약, 멈춘 시간, 재개하기를 보이고 실행 시간에서 멈춘 시간을 뺀다(0118)", () => {
    const { db, ids } = seedDatabase();
    const id = ids.get("ACME-10");
    if (id === undefined) throw new Error("no ACME-10");
    const before = found(db, id).executionMs ?? 0;
    expect(changeRunState(db, id, { to: "paused" }, minutes(90))).toMatchObject({ ok: true });
    const detail = found(db, id);
    expect(detail.status.state).toBe("paused");
    const html = render(page(db, id));
    expect(pillsOf(html)).toContainEqual({ status: "paused", label: domain.runState.paused });
    expect(buttonsOf(html)).toContainEqual({ variant: "primary", label: runJson.control.resume });
    expect(labels(html)).not.toContain(runJson.control.pause);
    expect(text(html)).toContain(domain.runNextStep.body.paused);
    expect(text(html)).toContain(
      `${domain.runNextStep.body.paused} ${runJson.reason.paused} ${runJson.control.resume}`,
    );
    expect(runJson.reason.paused).toBe("최대 실행 시간도 멈춰 있어요.");
    expect(text(html)).not.toContain(domain.pauseSource.operator);
    expect(text(html)).toContain(runJson.timeline.paused);
    expect(detail.executionMs).toBe(before - 30 * 60_000);

    expect(changeRunState(db, id, { to: "disconnected" }, minutes(110))).toMatchObject({
      ok: true,
    });
    const offline = text(render(page(db, id)));
    expect(offline).toContain(runJson.reason.disconnectedPaused);
    expect(offline).not.toContain(runJson.reason.disconnected);
  });

  it("질문으로 기다리는 런은 질문 내용, 선택지, 답하기 칸을 보인다", () => {
    const { db, ids } = seedDatabase();
    const id = ids.get("ACME-11");
    if (id === undefined) throw new Error("no ACME-11");
    recordRunQuestions(db, id, [
      {
        id: toQuestionId("q-1"),
        body: "마이그레이션을 지금 돌릴까요?",
        options: ["돌려 주세요", "멈춰 주세요"],
        askedAt: minutes(50),
      },
    ]);
    const html = render(page(db, id));
    const body = text(html);
    expect(body).toContain("마이그레이션을 지금 돌릴까요?");
    expect(body).toContain("돌려 주세요");
    expect(body).toContain(questionJson.send);
    expect(html).toMatch(/<input type="radio"[^>]*value="0"/);
    expect(body).toContain(domain.runNextStep.body.question);
    expect(body).not.toContain(runJson.permission.deny);
  });

  it("권한 대기 런은 러너 이름과 그 터미널을 말하며 허용을 안내하고 거절만 둔다(GAN-123 C1)", () => {
    const { db, ids } = seedDatabase();
    const id = ids.get("ACME-11");
    if (id === undefined) throw new Error("no ACME-11");
    recordPermissionWaits(db, id, [
      {
        id: toPermissionRequestId("perm-1"),
        detail: "Bash: rm -rf node_modules",
        requestedAt: minutes(50),
      },
    ]);
    const html = render(page(db, id));
    const body = text(html);
    expect(body).toContain("Bash: rm -rf node_modules");
    expect(body).toContain("허용은 runner-a의 터미널에서 해 주세요. 여기서는 거절만 할 수 있어요.");
    expect(body).toContain(runJson.permission.deny);
    expect(body).not.toContain("허용하기");
    expect(html).not.toMatch(/<button[^>]*>[^<]*허용/);
    expect(body.split(runJson.agentMessage.title)[0]).not.toContain(questionJson.send);
  });

  it("답이나 거절을 남긴 뒤에는 입력 칸을 닫고 에이전트에게 보낸다고 보인다", () => {
    const { db, ids } = seedDatabase();
    const id = ids.get("ACME-11");
    if (id === undefined) throw new Error("no ACME-11");
    recordRunQuestions(db, id, [
      { id: toQuestionId("q-1"), body: "계속할까요?", options: [], askedAt: minutes(50) },
    ]);
    submitAnswer(
      db,
      answerInput.parse({ runId: id, questionId: "q-1", answer: "네" }),
      minutes(51),
    );
    const html = render(page(db, id));
    expect(html).not.toContain('name="answer"');
    expect(text(html)).toContain(runJson.reason.answered);
    expect(html).toContain('data-question-sent="sending"');
    expect(text(html)).toContain(questionJson.sent.sending);
    expect(text(html)).toContain("“네”");
  });

  const structuredBody = [
    "리뷰 지적을 고칠까요, 티켓대로 머지할까요?",
    "",
    "Why:",
    "- 독립 리뷰: 브라우저 선택기가 잠그지 않은 빌드에도 보여요",
    "- 기본값이 chrome이라 안 고르면 동작은 같아요",
    "",
    "Effects:",
    "- 티켓대로 머지: 바로 머지 / 선택기가 보여요",
    "- 스위치 더하기: 리뷰 지적이 풀려요 / 다시 리뷰",
    "",
    "Refs: https://github.com/acme/app/pull/918, AGENTS.md",
  ].join("\n");
  const structuredOptions = ["티켓대로 머지 (추천)", "스위치 더하기"];

  function structuredQuestionRun() {
    const { db, ids } = seedDatabase();
    const id = ids.get("ACME-11");
    if (id === undefined) throw new Error("no ACME-11");
    recordRunQuestions(db, id, [
      {
        id: toQuestionId("q-1"),
        body: structuredBody,
        options: structuredOptions,
        askedAt: minutes(50),
      },
    ]);
    return { db, id };
  }

  it("구조 질문은 Dashboard 답하기 창과 같이 결정 먼저로 보인다(GAN-4 C9)", () => {
    const { db, id } = structuredQuestionRun();
    const rendered = render(page(db, id));
    const html = rendered.slice(rendered.indexOf('data-lane-slot="operator"'));
    const body = text(html);
    const order = [
      "리뷰 지적을 고칠까요, 티켓대로 머지할까요?",
      `aria-label="${questionJson.structure.reasons}"`,
      "독립 리뷰: 브라우저 선택기가 잠그지 않은 빌드에도 보여요",
      ">티켓대로 머지<",
      questionJson.structure.recommended,
      "바로 머지",
      "선택기가 보여요",
      "스위치 더하기",
      questionJson.other,
      `aria-label="${questionJson.structure.refs}"`,
      ">PR #918<",
      questionJson.send,
    ].map((part) => [part, html.indexOf(part)] as const);
    expect(order.filter(([, at]) => at === -1)).toEqual([]);
    expect(order).toEqual(order.toSorted(([, a], [, b]) => a - b));
    expect(body).not.toContain("티켓대로 머지 (추천)");
    expect(html).not.toContain(`aria-label="${questionJson.otherLabel}"`);
    expect(html).toContain('href="https://github.com/acme/app/pull/918"');
    expect(html).not.toContain('href="AGENTS.md"');
  });

  it("답한 구조 질문도 레인 카드에서 headline 뒤 전체 보기로 원문을 펼친다(GAN-46)", () => {
    const { db, id } = structuredQuestionRun();
    submitAnswer(
      db,
      answerInput.parse({ runId: id, questionId: "q-1", answer: "티켓대로 머지 (추천)" }),
      minutes(51),
    );
    expect(found(db, id).timeline.find((event) => event.kind === "question")).toMatchObject({
      body: "리뷰 지적을 고칠까요, 티켓대로 머지할까요?",
      fullBody: structuredBody,
    });
    const lane = laneOf(render(page(db, id)));
    const card = lane.slice(lane.indexOf('data-lane-card="agent"'));
    expect(text(card)).toContain("리뷰 지적을 고칠까요, 티켓대로 머지할까요?");
    expect(card).toMatch(/aria-expanded="false"[^>]*>전체 보기/);
  });

  it("구조 질문에 답하면 질문 영역과 타임라인 질문 줄이 headline 이고 전달 상태를 보인다(GAN-4 C9)", () => {
    const { db, id } = structuredQuestionRun();
    const before = found(db, id).timeline.find((event) => event.kind === "question");
    expect(before).toMatchObject({ body: structuredBody });
    submitAnswer(
      db,
      answerInput.parse({
        runId: id,
        questionId: "q-1",
        answer: "티켓대로 머지 (추천)\n\n근거는 PR에",
      }),
      minutes(51),
    );
    const run = found(db, id);
    expect(run.timeline.find((event) => event.kind === "question")).toMatchObject({
      body: "리뷰 지적을 고칠까요, 티켓대로 머지할까요?",
    });
    const html = render({ kind: "found", run });
    const body = text(html);
    expect(body).not.toContain("Why:");
    expect(body).not.toContain("Effects:");
    expect(body).toContain(questionJson.sent.sending);
    expect(body).toContain("“티켓대로 머지” — 근거는 PR에");
    expect(html).not.toContain('name="answer"');
  });

  it("줄글 질문은 답한 뒤에도 타임라인 질문 줄이 원문 그대로다", () => {
    const { db, ids } = seedDatabase();
    const id = ids.get("ACME-11");
    if (id === undefined) throw new Error("no ACME-11");
    recordRunQuestions(db, id, [
      {
        id: toQuestionId("q-1"),
        body: "어느 쪽?\n\n자세한 사정",
        options: ["A"],
        askedAt: minutes(50),
      },
    ]);
    submitAnswer(db, answerInput.parse({ runId: id, questionId: "q-1", answer: "A" }), minutes(51));
    expect(found(db, id).timeline.find((event) => event.kind === "question")).toMatchObject({
      body: "어느 쪽?\n\n자세한 사정",
    });
  });

  it("CI 상태를 볼 수 없으면 그렇게 보이고 요약 결과는 그대로다(Q79)", () => {
    const { db, ids } = seedDatabase();
    const run = found(db, ids.get("ACME-2"));
    if (run.pullRequest === null) throw new Error("no PR");
    const body = text(
      render({
        kind: "found",
        run: { ...run, pullRequest: { ...run.pullRequest, ci: "unavailable" } },
      }),
    );
    expect(body).toContain(runJson.ci.unavailable);
    expect(body).toContain(domain.summary.failed);
  });

  it("로그 꼬리: 폴링이 끝나도 로그가 오지 않았으면 가져오는 중 대신 다시 요청하는 길을 보인다", () => {
    const { db, ids } = seedDatabase();
    const id = ids.get("ACME-10");
    if (id === undefined) throw new Error("no ACME-10");
    requestRunLogTail(db, id, minutes(100));
    const html = renderWithMessages(
      <RunDetailScreen
        page={page(db, id)}
        runsHref="/runs"
        runHref={(other) => `/runs/${other}`}
        runnerHref={(runner) => `/runs?runner=${runner}`}
        logStalled
        onAnswer={resolved}
        onHumanCheck={resolved}
        onDeny={resolved}
        onCancel={resolved}
        onRemoveWorktree={resolved}
        onContinue={resolved}
        onStopPreviousAgent={resolved}
        onControl={() => Promise.resolve("requested" as const)}
        onStartWithoutWaiting={resolved}
        onSendAgentMessage={() => Promise.resolve("requested" as const)}
        onRefreshLog={resolved}
      />,
      runMessages,
    );
    const body = text(html);

    expect(html).toMatch(new RegExp(`role="status"[^>]*>${runJson.log.stalled}<`));
    expect(body).toContain(runJson.log.stalled);
    expect(body).not.toContain(runJson.log.pending);
    expect(body).toContain(runJson.log.refresh);
  });

  it("로그 꼬리: 요청 중이면 가져오는 중을, 결과가 들어오면 그 줄을 보인다", () => {
    const { db, ids } = seedDatabase();
    const id = ids.get("ACME-10");
    if (id === undefined) throw new Error("no ACME-10");
    requestRunLogTail(db, id, minutes(100));
    expect(text(render(page(db, id)))).toContain(runJson.log.pending);
    completeLogTailRequest(db, {
      runId: id,
      requestedAt: minutes(100),
      completedAt: minutes(101),
      lines: ["$ pnpm test", "Tests 42 passed"],
    });
    const html = render(page(db, id));
    const body = text(html);
    expect(body).toContain("Tests 42 passed");
    expect(body).not.toContain(runJson.log.pending);
    const fetched = labeledTimesOf(html).find((time) => time.title === runJson.log.fetchedLabel);
    expect(fetched?.hidden).toBe(runJson.log.fetchedLabel);
    expect(body).toContain(`가져온 2줄 · ${runJson.log.fetchedLabel} ${fetched?.visible ?? "?"}`);
    const textAfterLabeledTimes = html
      .split(/<time dateTime="[^"]*" title="[^"]*">/)
      .slice(1)
      .map((rest) =>
        rest.slice(rest.indexOf("</time>") + "</time>".length).replace(/<[^>]+>/g, ""),
      );
    expect(textAfterLabeledTimes.length).toBeGreaterThan(0);
    for (const rest of textAfterLabeledTimes) expect(rest).not.toMatch(/^\s*[가-힣]/);
  });

  it("완료 보고 본문과 같은 티켓의 다른 런을 보인다", () => {
    const { db, ids } = seedDatabase();
    const run = found(db, ids.get("ACME-1"));
    const html = render({
      kind: "found",
      run: {
        ...run,
        timeline: [
          ...run.timeline,
          {
            kind: "report",
            side: "agent",
            body: "PR을 열고 CI 통과를 확인했어요.",
            at: run.endedAt ?? run.now,
          },
        ],
        otherRuns: [
          {
            id: "run-old",
            assignedAt: minutes(0).toISOString(),
            state: "ended",
            summary: "failed",
          },
        ],
      },
    });
    const body = text(html);
    expect(body).toContain("PR을 열고 CI 통과를 확인했어요.");
    expect(body).toContain(runJson.otherRuns.title);
    expect(text(panelOf(html, "info"))).toContain(runJson.otherRuns.title);
    expect(body).toContain(domain.summary.failed);
  });

  it("노란 주 버튼은 하나 이하이고, 질문 선택지는 버튼이 아닌 라디오, 런 취소는 위험 버튼이다(ADR 0010 6번)", () => {
    const { db, ids } = seedDatabase();
    const question = ids.get("ACME-11");
    if (question === undefined) throw new Error("no ACME-11");
    recordRunQuestions(db, question, [
      {
        id: toQuestionId("q-1"),
        body: "재시도 간격을 바꿀까요?",
        options: ["지수 백오프", "30초 고정"],
        askedAt: minutes(50),
      },
    ]);
    const html = render(page(db, question));
    const buttons = buttonsOf(html);
    expect(buttons.filter((b) => b.variant === "primary").map((b) => b.label)).toEqual([
      questionJson.send,
    ]);
    for (const choice of ["지수 백오프", "30초 고정"]) {
      expect(buttons.some((b) => b.label === choice)).toBe(false);
      expect(html).toMatch(new RegExp(`<input type="radio"[^>]*>\\s*<span[^>]*>${choice}</span>`));
    }
    expect(buttons.find((b) => b.label === runJson.cancel.trigger)?.variant).toBe("danger");
    const tabNames = [
      runJson.tabs.exchange,
      runJson.tabs.brief,
      runJson.tabs.log,
      runJson.tabs.info,
    ];
    expect(
      buttons
        .filter((b) => b.variant === "other")
        .filter((b) => !tabNames.some((name) => b.label.startsWith(name))),
    ).toEqual([]);

    const extra = addExtraEnded(db);
    for (const id of [...ids.values(), ...extra.values()]) {
      const primaries = buttonsOf(render(page(db, id))).filter((b) => b.variant === "primary");
      expect(primaries.length).toBeLessThanOrEqual(1);
    }
  });

  it("권한 대기의 거절은 위험 버튼이다", () => {
    const { db, ids } = seedDatabase();
    const id = ids.get("ACME-11");
    if (id === undefined) throw new Error("no ACME-11");
    recordPermissionWaits(db, id, [
      { id: toPermissionRequestId("perm-1"), detail: "Bash: ls", requestedAt: minutes(50) },
    ]);
    const buttons = buttonsOf(render(page(db, id)));
    expect(buttons.find((b) => b.label === runJson.permission.denyWithoutReason)?.variant).toBe(
      "danger",
    );
    expect(buttons.filter((b) => b.variant === "primary")).toEqual([]);
  });

  it("맞는 러너가 모두 런의 공급자 한도에 닿으면 대기 사유에 공급자와 풀리는 시간을 보인다", () => {
    const { db } = seedDatabase();
    recordProviderUsage(db, {
      runnerId: toRunnerId("runner-a"),
      readAt: minutes(110),
      reading: {
        kind: "read",
        providers: [
          {
            provider: "claude",
            status: "ok",
            windows: [{ kind: "session", usedPercent: 100, resetsAt: minutes(188) }],
          },
        ],
      },
    });
    const id = assign(db, "ACME-90", 115);

    expect(found(db, id).status).toEqual({
      state: "queued",
      queuedReason: { kind: "usage-limit", provider: "claude", resetsInMs: 68 * 60_000 },
    });
    expect(text(render(page(db, id)))).toContain(
      "모든 러너가 Claude 한도에 닿아 1시간 8분 뒤 풀려요",
    );
  });

  it("상태 알약 글은 GLOSSARY 영어 용어다(ADR 0010 1번)", () => {
    const { db, ids } = seedDatabase();
    const id = ids.get("ACME-11");
    if (id === undefined) throw new Error("no ACME-11");
    recordRunQuestions(db, id, [
      { id: toQuestionId("q-1"), body: "계속할까요?", options: [], askedAt: minutes(50) },
    ]);
    const terms = new Map<string, string>([
      ["queued", "Queued"],
      ["running", "Running"],
      ["waiting-for-input", "Waiting for Input"],
      ["disconnected", "Disconnected"],
      ["succeeded", "Succeeded"],
      ["failed", "Failed"],
      ["canceled", "Canceled"],
      ["question", "Question"],
      ["permission", "Permission"],
    ]);
    const extra = addExtraEnded(db);
    const pills = [...ids.values(), ...extra.values()].flatMap((runId) =>
      pillsOf(render(page(db, runId))),
    );
    expect(pills.length).toBeGreaterThan(ids.size);
    expect(pills.some((p) => p.status === "question")).toBe(true);
    for (const pill of pills) expect(pill.label).toBe(terms.get(pill.status));
  });

  it("질문 카드 머리는 Question 알약과 「답을 기다려요 · 시간」이다(GAN-123 C4)", () => {
    const { db, ids } = seedDatabase();
    const id = ids.get("ACME-11");
    if (id === undefined) throw new Error("no ACME-11");
    recordRunQuestions(db, id, [
      { id: toQuestionId("q-1"), body: "계속할까요?", options: [], askedAt: minutes(50) },
    ]);
    expect(text(render(page(db, id)))).toContain("Question 답을 기다려요 · 1시간 10분");
    recordRunQuestions(db, id, [
      { id: toQuestionId("q-2"), body: "나중 질문", options: [], askedAt: minutes(100) },
    ]);
    const body = text(render(page(db, id)));
    expect(body).toContain("Question 답을 기다려요 · 1시간 10분 계속할까요?");
    expect(body).not.toContain("답을 기다려요 · 20분");
  });

  it("타임라인은 같은 날이면 시각만, 다른 날이면 날짜를 붙인다", () => {
    const { db, ids } = seedDatabase();
    const run = found(db, ids.get("ACME-10"));
    const body = text(
      render({
        kind: "found",
        run: {
          ...run,
          now: "2026-11-18T03:00:00.000Z",
          timeline: [
            { kind: "assigned", side: "axis", at: "2026-11-17T23:10:00.000Z" },
            { kind: "started", side: "axis", at: "2026-11-18T01:45:00.000Z" },
          ],
        },
      }),
    );
    expect(body).toContain("11월 17일 23:10");
    expect(body).toMatch(/ 01:45 /);
  });

  it("MCP로 한 런 요청은 상태 기록 사이에 MCP · 이름과 도구로 보이고, Operator라고 보내도 MCP가 붙는다", () => {
    const { db, ids } = seedDatabase();
    const id = ids.get("ACME-10");
    if (id === undefined) throw new Error("no ACME-10");
    const runId = toRunId(id);
    const assignedAt = found(db, id).assignedAt;
    recordMcpAction(db, {
      at: new Date(Date.parse(assignedAt) + 1),
      client: "Operator",
      tool: "request_run_log",
      target: "ACME-10",
      runId,
      outcome: "done",
      reason: null,
    });
    recordMcpAction(db, {
      at: new Date(Date.parse(assignedAt) + 2),
      client: "hermes",
      tool: "cancel_run",
      target: "ACME-10",
      runId,
      outcome: "rejected",
      reason: "already-ended",
    });
    const run = found(db, id);
    expect(run.timeline.map((e) => e.kind)).toContain("mcp");
    const body = text(render({ kind: "found", run }));
    const lane = laneOf(render({ kind: "found", run }));
    const operatorCards = lane
      .split('data-lane-card="operator"')
      .slice(1)
      .map((card) => text(card));
    expect(operatorCards[0]).toContain("MCP · Operator");
    expect(operatorCards[0]).toContain("로그 요청");
    expect(operatorCards[1]).toContain("MCP · hermes");
    expect(operatorCards[1]).toContain("런 취소 · 하지 못했어요: 이미 끝난 런이에요");
    expect(body.indexOf("할당")).toBeLessThan(body.indexOf("MCP · Operator"));
  });

  it("없는 런이면 찾을 수 없다고 보인다", () => {
    expect(text(render({ kind: "not-found" }))).toContain(runJson.notFound.title);
  });

  it("문구는 메시지 파일에서 온다", () => {
    const { db, ids } = seedDatabase();
    for (const key of ["ACME-2", "ACME-10", "ACME-12", "ACME-13"]) {
      expect(render(page(db, ids.get(key)))).not.toMatch(/\b(run|domain)\.[a-zA-Z]/);
    }
  });
});

describe("이어서 맡기기(0149)", () => {
  function keptRun(db: Database, key = "ACME-40") {
    const id = assign(db, key, 500);
    walk(db, id, 500, [
      startedOn(key),
      { to: "ended", agentResult: "reported-success", prState: "none", reportBody: "push 남음" },
    ]);
    updateRunRecords(db, id, { worktreeKept: "unpushed-commits" });
    recordAgentCheck(db, id, "gone", { stopHandled: true });
    return id;
  }

  function found(db: Database, id: string): RunDetail {
    const loaded = loadRunDetail(db, id, minutes(600));
    if (loaded.kind !== "found") throw new Error("run not found");
    return loaded.run;
  }

  it("워크트리가 남은 끝난 런에만 이어서 맡기기를 보이고 새 런 번호를 함께 둔다", () => {
    const { db, ids } = seedDatabase();
    const id = keptRun(db);
    expect(labels(render({ kind: "found", run: found(db, id) }))).toContain(
      runJson.continue.trigger,
    );
    expect(found(db, id).continueOffer).toEqual({
      sourceNumber: 1,
      nextNumber: 2,
      runnerName: "runner-a",
      place: "same-worktree",
      hasReport: true,
      hasWorkspaceBrief: false,
      agent: "gone",
      agentStopRequested: false,
    });
    saveWorkspaceBrief(db, {
      id: toWorkspaceId(found(db, id).workspace.id),
      brief: { before: "먼저 규칙을 읽어요.", after: "" },
    });
    expect(found(db, id).continueOffer?.hasWorkspaceBrief).toBe(true);
    const running = ids.get("ACME-10");
    if (running === undefined) throw new Error("no ACME-10");
    expect(found(db, running).continueOffer).toBeNull();
  });

  it("지운 워크트리는 같은 브랜치로 새 워크트리를 만든다고 알린다", () => {
    const { db } = seedDatabase();
    const id = keptRun(db);
    updateRunRecords(db, id, { worktreeRemovedAt: minutes(550) });
    expect(found(db, id).continueOffer?.place).toBe("recreated");
  });

  it("워크트리가 없어서 끝난 런은 같은 브랜치로 새 워크트리를 만든다고 알린다", () => {
    const { db } = seedDatabase();
    const id = assign(db, "ACME-41", 500);
    walk(db, id, 500, [
      startedOn("ACME-41"),
      { to: "ended", agentResult: "worktree-missing", prState: "none" },
    ]);
    expect(found(db, id).continueOffer?.place).toBe("recreated");
  });

  it.each(["alive", "unknown"] as const)(
    "이전 에이전트가 %s이면 이어서 맡기기를 쓸 수 없게 하고 이유를 보인다",
    (check) => {
      const { db } = seedDatabase();
      const id = keptRun(db);
      recordAgentCheck(db, id, check, { stopHandled: true });

      const html = render({ kind: "found", run: found(db, id) });
      expect(html).toContain('aria-disabled="true"');
      expect(text(html)).toContain(runJson.continue.blocked[check]);
      expect(labels(html).includes(runJson.continue.stop)).toBe(check === "alive");
    },
  );

  it("멈추기를 요청하면 멈추는 중을 보이고 버튼을 뺀다", () => {
    const { db } = seedDatabase();
    const id = keptRun(db);
    recordAgentCheck(db, id, "alive", { stopHandled: true });
    expect(requestPreviousAgentStop(db, id, minutes(570))).toEqual({ ok: true });

    const html = render({ kind: "found", run: found(db, id) });
    expect(text(html)).toContain(runJson.continue.stopPending);
    expect(labels(html)).not.toContain(runJson.continue.stop);
  });

  it("열린 PR은 다음 런으로 넘겼다고 보이고, 머지된 PR은 이전 런에 남긴다", () => {
    const { db } = seedDatabase();
    const withPr = (key: string, prState: "open" | "merged"): RunId => {
      const id = assign(db, key, 500);
      walk(db, id, 500, [
        startedOn(key),
        { to: "ended", agentResult: "reported-failure", prState },
      ]);
      updateRunRecords(db, id, {
        worktreeKept: "unpushed-commits",
        pullRequest: {
          id: toPullRequestId("7"),
          displayId: "#7",
          url: "https://code.example.com/acme/pull/7",
          ci: "success",
          checkedAt: minutes(520),
        },
      });
      recordAgentCheck(db, id, "gone", { stopHandled: true });
      const result = continueRunRequest(db, id, "이어 주세요", minutes(560));
      if (!result.ok) throw new Error(result.reason);
      queuedNext = { source: id, next: result.runId };
      return id;
    };
    let queuedNext: { source: RunId; next: RunId } | null = null;
    const handedOver = runJson.prHandedOver.replace("{pr}", "#7");

    const open = withPr("ACME-42", "open");
    expect(text(render({ kind: "found", run: found(db, open) }))).not.toContain(handedOver);
    if (queuedNext === null) throw new Error("no continued run");
    const { next } = queuedNext as { source: RunId; next: RunId };
    walk(db, next, 560, [startedOn("ACME-42-2")]);
    expect(text(render({ kind: "found", run: found(db, open) }))).toContain(handedOver);

    expect(
      text(render({ kind: "found", run: found(db, withPr("ACME-43", "merged")) })),
    ).not.toContain(handedOver);
  });

  it("Queued 동안에는 기록한 곳이 있어도 아직 확인 중이라고 보인다", () => {
    const { db } = seedDatabase();
    const id = keptRun(db);
    const result = continueRunRequest(db, id, "이어 주세요", minutes(560));
    if (!result.ok) throw new Error(result.reason);
    recordContinuePlace(db, result.runId, "recreated");

    const body = text(render({ kind: "found", run: found(db, result.runId) }));
    expect(body).toContain(runJson.continuation.place.pending);
    expect(body).not.toContain(runJson.continuation.place.recreated);
  });

  it("이어 받은 런이 시작하기 전에 끝나면 이어 받은 곳 대신 그 사실을 보인다", () => {
    const { db } = seedDatabase();
    const id = keptRun(db);
    const result = continueRunRequest(db, id, "이어 주세요", minutes(560));
    if (!result.ok) throw new Error(result.reason);
    recordContinuePlace(db, result.runId, "same-worktree");
    walk(db, result.runId, 560, [{ to: "ended", agentResult: "canceled", prState: "none" }]);

    const body = text(render({ kind: "found", run: found(db, result.runId) }));
    expect(body).toContain(runJson.continuation.place.notStarted);
    expect(body).not.toContain(runJson.continuation.place["same-worktree"]);
  });

  it("두 런을 잇고 양쪽 Run 상세의 주고받은 말에 런 구분선과 런 번호를 보인다", () => {
    const { db } = seedDatabase();
    const id = keptRun(db);
    const result = continueRunRequest(db, id, "push 해 주세요", minutes(560));
    if (!result.ok) throw new Error(result.reason);
    const dividers = (html: string) =>
      [...laneOf(html).matchAll(/data-lane-divider[^>]*>([^]*?)<\/div>/g)].map((match) =>
        text(match[1] ?? "").trim(),
      );
    const expected = [
      runJson.lane.run.replace("{number}", "1"),
      runJson.lane.continuedRun.replace("{number}", "2"),
    ];

    const next = found(db, result.runId);
    expect(next.continuedFrom).toEqual({ id, number: 1 });
    const nextHtml = render({ kind: "found", run: next });
    expect(dividers(nextHtml)).toEqual(expected);
    expect(text(nextHtml)).toContain(runJson.continuation.place.pending);
    expect(text(nextHtml)).not.toContain("런 #1을 이어서");

    const source = found(db, id);
    expect(source.continuedBy).toEqual({ id: result.runId, number: 2 });
    expect(source.continueOffer).toBeNull();
    const html = render({ kind: "found", run: source });
    expect(dividers(html)).toEqual(expected);
    expect(labels(html)).not.toContain(runJson.removeWorktree.trigger);
    expect(text(html)).not.toContain("런 #2에 이어서 맡겼어요");
    expect(text(html)).not.toContain(runJson.keptWorktree["unpushed-commits"]);
    expect(text(laneOf(html))).toContain(runJson.lane.continued);
    expect(text(laneOf(html))).toContain("push 해 주세요");
  });

  it("답 없는 Human Check로 멈춘 런을 이어서 맡긴 말은 그 질문 바로 뒤 운영자 쪽에 이어서 맡기며 답한 카드로 보인다", () => {
    const { db } = seedDatabase();
    const key = "ACME-44";
    const id = assign(db, key, 500);
    walk(db, id, 500, [
      startedOn(key),
      { to: "waiting-for-input" },
      { to: "ended", agentResult: "stopped-waiting-for-input", prState: "none" },
    ]);
    recordRunQuestions(db, id, [
      {
        id: toQuestionId("hc-44"),
        kind: "human-check",
        body: "PR을 머지해도 될까요?",
        options: [],
        askedAt: minutes(502),
      },
    ]);
    updateRunRecords(db, id, { worktreeKept: "unpushed-commits" });
    recordAgentCheck(db, id, "gone", { stopHandled: true });
    const result = continueRunRequest(db, id, "확인했어요. 머지해 주세요.", minutes(560));
    if (!result.ok) throw new Error(result.reason);

    const lane = laneOf(render({ kind: "found", run: found(db, result.runId) }));
    const cards = lane
      .split("data-lane-card=")
      .slice(1)
      .map((chunk) => ({ side: chunk.slice(1, chunk.indexOf('"', 1)), text: text(chunk) }));
    const question = cards.findIndex((card) => card.text.includes("PR을 머지해도 될까요?"));
    expect(question).toBeGreaterThanOrEqual(0);
    const answer = cards[question + 1];
    expect(answer?.side).toBe("operator");
    expect(answer?.text).toContain(runJson.lane.continuedHumanCheck);
    expect(answer?.text).toContain(runJson.lane.after.replace("{duration}", "58분"));
    expect(answer?.text).toContain("확인했어요. 머지해 주세요.");
  });

  it.each(["same-worktree", "recreated", "from-scratch"] as const)(
    "어디서 이어 받았는지(%s) Run 상세에 보인다",
    (place) => {
      const { db } = seedDatabase();
      const id = keptRun(db);
      const result = continueRunRequest(db, id, "이어 주세요", minutes(560));
      if (!result.ok) throw new Error(result.reason);
      recordContinuePlace(db, toRunId(result.runId), place);
      walk(db, result.runId, 560, [startedOn("ACME-40-2")]);

      const body = text(render({ kind: "found", run: found(db, result.runId) }));
      expect(body).toContain(runJson.continuation.place[place]);
    },
  );
});

describe("타임라인 줄 열쇠(0153)", () => {
  const at = "2026-01-01T00:00:00.000Z";
  const later = "2026-01-01T00:01:00.000Z";

  it("앞에 줄이 끼어들어도 이미 있던 줄의 열쇠는 그대로다", () => {
    const before = timelineRows([{ kind: "paused", side: "axis", at: later }]);
    const after = timelineRows([
      { kind: "unpaused", side: "axis", at },
      { kind: "paused", side: "axis", at: later },
    ]);
    expect(after[1]?.key).toBe(before[0]?.key);
  });

  it("종류와 시각이 같은 줄도 열쇠가 겹치지 않는다", () => {
    const rows = timelineRows([
      { kind: "paused", side: "axis", at },
      { kind: "paused", side: "axis", at },
    ]);
    expect(new Set(rows.map((row) => row.key)).size).toBe(2);
  });
});

describe("주고받은 말 레인(GAN-46)", () => {
  const base = (): RunDetail => {
    const { db, ids } = seedDatabase();
    return found(db, ids.get("ACME-10"));
  };
  const at = (minute: number) => minutes(minute).toISOString();
  const withTimeline = (timeline: RunDetail["timeline"]) =>
    render({ kind: "found", run: { ...base(), timeline } });
  const laneItems = (html: string) =>
    [...laneOf(html).matchAll(/<(?:li|div) data-lane-(side|gap|slot)(?:="([^"]*)")?/g)].map(
      (match) =>
        match[1] === "gap"
          ? "gap"
          : match[1] === "slot"
            ? `slot:${match[2] ?? ""}`
            : (match[2] ?? ""),
    );

  it("에이전트 말은 왼쪽 카드, 운영자 말은 오른쪽 카드, 상태 변화와 PR 은 가운데 축에 시각 순서로 둔다", () => {
    const html = withTimeline([
      { kind: "started", side: "axis", at: at(10) },
      {
        kind: "question",
        side: "agent",
        body: "돌릴까요?",
        fullBody: "돌릴까요?",
        choices: ["돌려 주세요", "멈춰 주세요"],
        chosen: "멈춰 주세요",
        at: at(11),
      },
      { kind: "answer", side: "operator", body: "멈춰 주세요", askedAt: at(11), at: at(14) },
      { kind: "pr-opened", side: "axis", displayId: "#7", at: at(15) },
      { kind: "report", side: "agent", body: "멈췄어요", at: at(16) },
      { kind: "ended", side: "axis", agentResult: "reported-success", at: at(16) },
    ]);
    expect(laneItems(html)).toEqual(["axis", "agent", "operator", "axis", "agent", "axis"]);
    const lane = laneOf(html);
    expect(lane.match(/data-lane-card="agent"/g)).toHaveLength(2);
    expect(lane.match(/data-lane-card="operator"/g)).toHaveLength(1);
    expect(text(lane)).toContain(runJson.lane.after.replace("{duration}", "3분"));
    const chosen = /<li data-lane-chosen[^>]*>([^]*?)<\/li>/.exec(lane)?.[1] ?? "";
    expect(text(chosen)).toContain("멈춰 주세요");
    expect(text(chosen)).toContain(runJson.lane.chosen);
    expect(html).toContain(`aria-label="${runJson.lane.label}"`);
  });

  it("본문에 선택지 목록이 든 질문은 카드 글에서 목록을 빼고 고를 수 있던 답에만 한 번 보인다", () => {
    const html = withTimeline([
      {
        kind: "question",
        side: "agent",
        body: "어느 쪽으로 할까요?\n(A) 고치기\n(B) 그대로 두기",
        fullBody: "어느 쪽으로 할까요?\n(A) 고치기\n(B) 그대로 두기",
        choices: ["고치기", "그대로 두기"],
        chosen: null,
        at: at(1),
      },
    ]);
    const card = text(laneOf(html));
    expect(card).toContain("어느 쪽으로 할까요?");
    expect(card.split("그대로 두기")).toHaveLength(2);
  });

  it("구조가 있는 Human Check 카드는 제목을 먼저 보이고 전체 보기로 확인할 것까지 펼친다", () => {
    const body =
      "PR #46 화면을 확인해 주세요\n\nCheck: 저장 버튼 위치, 빈 상태 문구\n\nRisk: 되돌리기 쉬워요";
    const html = withTimeline([{ kind: "human-check", side: "agent", body, at: at(1) }]);
    const card = laneOf(html);
    expect(text(card)).toContain("PR #46 화면을 확인해 주세요");
    expect(card).toMatch(/aria-expanded="false"[^>]*>전체 보기/);
    expect(card).not.toContain("저장 버튼 위치");
  });

  it("선택지 목록 뒤에 글이 있는 질문은 전체 보기로 그 글을 펼친다", () => {
    const body = "어느 DB를 쓸까요?\n(A) SQLite\n(B) Redis\n저는 (A)를 권해요. 재시작해도 남아요.";
    const html = withTimeline([
      {
        kind: "question",
        side: "agent",
        body,
        fullBody: body,
        choices: ["SQLite", "Redis"],
        chosen: null,
        at: at(1),
      },
    ]);
    const card = laneOf(html);
    expect(text(card)).toContain("어느 DB를 쓸까요?");
    expect(card).toMatch(/aria-expanded="false"[^>]*>전체 보기/);
  });

  it("바로 앞 사건과 30분 넘게 떨어진 사건 앞에만 축에 공백 길이를 둔다", () => {
    const gapsFor = (minute: number) =>
      laneItems(
        withTimeline([
          { kind: "started", side: "axis", at: at(0) },
          { kind: "permission", side: "agent", body: "Bash: ls", at: at(minute) },
        ]),
      );
    expect(gapsFor(29)).toEqual(["axis", "agent"]);
    expect(gapsFor(30)).toEqual(["axis", "agent"]);
    expect(gapsFor(31)).toEqual(["axis", "gap", "agent"]);
    const html = withTimeline([
      { kind: "started", side: "axis", at: at(0) },
      { kind: "permission", side: "agent", body: "Bash: ls", at: at(31) },
    ]);
    const gap = /<div data-lane-gap[^>]*>([^]*?)<\/div>/.exec(html)?.[1] ?? "";
    expect(text(gap).trim()).toBe("31분");
  });

  it("카드는 3줄만 보이고 긴 글에는 그 자리에서 펼치는 전체 보기를 단다", () => {
    const long = ["첫 줄", "둘째 줄", "셋째 줄", "넷째 줄"].join("\n");
    const html = withTimeline([
      { kind: "human-check", side: "agent", body: long, at: at(1) },
      { kind: "denied", side: "operator", body: "짧은 이유", at: at(2) },
    ]);
    const [agent = "", operator = ""] = laneOf(html).split('data-lane-card="operator"');
    expect(agent).toContain('data-clamped-lines="3"');
    expect(agent).toMatch(/aria-expanded="false"[^>]*>전체 보기/);
    expect(runJson.lane.expand).toBe("전체 보기");
    expect(operator).toContain('data-clamped-lines="3"');
    expect(operator).not.toContain(runJson.lane.expand);
  });

  it("지금 기다리는 입력 폼은 레인 맨 아래 질문 카드 밑 운영자 쪽에 있고, 에이전트에게 보내기는 그 아래에 있다", () => {
    const { db, ids } = seedDatabase();
    const id = ids.get("ACME-11");
    if (id === undefined) throw new Error("no ACME-11");
    recordRunQuestions(db, id, [
      {
        id: toQuestionId("q-46"),
        body: "재시도 간격을 바꿀까요?",
        options: ["지수 백오프", "30초 고정"],
        askedAt: minutes(50),
      },
    ]);
    const html = render(page(db, id));
    const items = laneItems(html);
    expect(items.at(-1)).toBe("slot:operator");
    expect(items.at(-2)).toBe("agent");
    const lane = laneOf(html);
    const slot = lane.slice(lane.indexOf('data-lane-slot="operator"'));
    expect(slot).toContain('id="answer"');
    expect(slot).toContain(questionJson.send);
    const laneEnd = html.indexOf("</ol>", html.indexOf("data-exchange-lane"));
    const messageAt = html.indexOf(`>${runJson.agentMessage.title}<`);
    expect(messageAt).toBeGreaterThan(laneEnd);
    expect(messageAt).toBeLessThan(html.indexOf('-panel-brief"'));
  });

  it("입력을 기다리다 멈춘 런은 끝남 축 사건에 마지막 출력 한 줄만 붙인다", () => {
    const html = withTimeline([
      {
        kind: "ended",
        side: "axis",
        agentResult: "stopped-waiting-for-input",
        lastLine: "답을 기다릴게요",
        at: at(5),
      },
    ]);
    const lane = laneOf(html);
    expect(laneItems(html)).toEqual(["axis"]);
    expect(text(lane)).toContain(domain.agentResult["stopped-waiting-for-input"]);
    expect(lane).toMatch(/<blockquote[^>]*>답을 기다릴게요<\/blockquote>/);
  });
});

describe("Run 상세 머리와 버튼 자리(GAN-123)", () => {
  function waitingQuestion(): { db: Database; id: string } {
    const { db, ids } = seedDatabase();
    const id = ids.get("ACME-11");
    if (id === undefined) throw new Error("no ACME-11");
    recordRunQuestions(db, id, [
      { id: toQuestionId("q-1"), body: "계속할까요?", options: [], askedAt: minutes(50) },
    ]);
    return { db, id };
  }

  function headerOf(html: string): string {
    return html.slice(html.indexOf("<header"), html.indexOf("</header>"));
  }

  it("처리할 일 종류가 있으면 머리 알약 옆에 덧말로 보인다(C8)", () => {
    const { db, id } = waitingQuestion();
    expect(text(headerOf(render(page(db, id))))).toContain("Waiting for Input · Question");
    submitAnswer(
      db,
      answerInput.parse({ runId: id, questionId: "q-1", answer: "네" }),
      minutes(51),
    );
    expect(text(headerOf(render(page(db, id))))).not.toContain("· Question");
  });

  it("처리할 일이 아닌 런은 알약 옆에 덧말이 없다(C8)", () => {
    const { db, ids } = seedDatabase();
    const running = text(headerOf(render(page(db, ids.get("ACME-10")))));
    expect(running).toContain("Running");
    expect(running).not.toMatch(/Running · /);
    const unknownInput = text(headerOf(render(page(db, ids.get("ACME-11")))));
    expect(unknownInput).toContain("Waiting for Input");
    expect(unknownInput).not.toMatch(/Waiting for Input · /);
  });

  it("이어 맡긴 런 상태 줄의 경과 시간에는 일한 시간 툴팁과 숨긴 라벨이 있다(C4)", () => {
    const { db, id } = waitingQuestion();
    const run = found(db, id);
    const html = render({
      kind: "found",
      run: {
        ...run,
        chain: {
          ...run.chain,
          runs: [
            ...run.chain.runs,
            ...run.chain.runs.map((r) => ({ ...r, id: toRunId(`${r.id}-2`) })),
          ],
        },
      },
    });
    expect(html).toMatch(
      new RegExp(
        `<span title="${runJson.when.workedLabel}"><span[^>]*>${runJson.when.workedLabel} </span>(<!-- -->)?1시간 50분</span>`,
      ),
    );
  });

  it("런 취소는 상태 줄이 아니라 화면 머리 행동 자리에 있다(C5)", () => {
    const { db, id } = waitingQuestion();
    const html = render(page(db, id));
    expect(labels(headerOf(html))).toContain(runJson.cancel.trigger);
    expect(labels(html.slice(html.indexOf("</header>")))).not.toContain(runJson.cancel.trigger);
  });

  it("멈추기·거절·새로 받기는 바쁜 동안 글을 busy 로 바꾼다(C9)", () => {
    const { db, ids } = seedDatabase();
    const running = render(page(db, ids.get("ACME-10")));
    const pause = /<button[^>]*aria-busy="false"[^>]*>(?:(?!<\/button>).)*<\/button>/gs;
    const busyButtons = [...running.matchAll(pause)].map((m) => text(m[0]).trim());
    expect(busyButtons).toContainEqual(`${runJson.control.pause} ${runJson.control.pausePending}`);
    expect(busyButtons).toContainEqual(`${runJson.log.refresh} ${runJson.log.refreshing}`);

    const { db: permissionDb, ids: permissionIds } = seedDatabase();
    const permissionId = permissionIds.get("ACME-11");
    if (permissionId === undefined) throw new Error("no ACME-11");
    recordPermissionWaits(permissionDb, permissionId, [
      { id: toPermissionRequestId("perm-1"), detail: "Bash: ls", requestedAt: minutes(50) },
    ]);
    const denying = [...render(page(permissionDb, permissionId)).matchAll(pause)].map((m) =>
      text(m[0]).trim(),
    );
    expect(denying).toContainEqual(
      `${runJson.permission.denyWithoutReason} ${runJson.permission.denying}`,
    );
  });
});

describe("Run 상세 띠와 상태 줄(GAN-138)", () => {
  function permissionRun(): { db: Database; id: string } {
    const { db, ids } = seedDatabase();
    const id = ids.get("ACME-11");
    if (id === undefined) throw new Error("no ACME-11");
    recordPermissionWaits(db, id, [
      { id: toPermissionRequestId("perm-1"), detail: "Bash: ls", requestedAt: minutes(50) },
    ]);
    return { db, id };
  }

  it("Permission 띠는 상태만 말하고 허용할 곳은 폼 한 곳에서 러너의 터미널이라고 말한다(J1)", () => {
    const { db, id } = permissionRun();
    const body = text(render(page(db, id)));
    expect(body).toContain(domain.runNextStep.body.permission);
    const runner = found(db, id).runner?.name;
    if (runner === undefined) throw new Error("no runner");
    const allow = runJson.permission.body.replace("{runner}", runner);
    expect(body.split(allow)).toHaveLength(2);
    expect(body).not.toContain("러너 화면");
    expect(sentencesOf(domain.runNextStep).filter((s) => s.includes("러너 화면"))).toEqual([]);
    expect(sentencesOf(runJson).filter((s) => s.includes("러너 화면"))).toEqual([]);
  });

  it("Permission 거절 버튼은 이유 칸이 비면 이유 없이 거절하기다(J4)", () => {
    const { db, id } = permissionRun();
    const labels = buttonsOf(render(page(db, id))).map((b) => b.label);
    expect(labels).toContain(runJson.permission.denyWithoutReason);
    expect(labels).not.toContain(runJson.permission.deny);
    expect(runJson.permission.denyWithoutReason).toBe(homeJson.permission.sendWithoutReason);
    expect(runJson.permission.deny).toBe(homeJson.permission.send);
    expect(runJson.permission.deny).toBe("거절하기");
  });

  it.each(extraEndedCases.filter((c) => c.summary === "failed").map((c) => [c.agentResult, c.key]))(
    "Failed 띠 첫 줄은 원인 낱말(%s)로 시작하고, 원인은 상태 줄·띠·지나온 일을 합쳐 두 번을 넘지 않는다(J3, GAN-144 Q6)",
    (result, key) => {
      const { db } = seedDatabase();
      const extra = addExtraEnded(db);
      const html = render(page(db, extra.get(key)));
      const cause = domain.agentResult[result];
      const title = runJson.failedBand.title.replace("{cause}", cause);
      expect(title.startsWith(cause)).toBe(true);
      const blocks = problemCalloutBlocks(html, title);
      const body = blocks.map(text).join(" ");
      expect(Object.values(runJson.failedBand.next).some((next) => body.includes(next))).toBe(true);
      expect(body).not.toContain(runJson.reason.failedBy[result]);
      const shown = text(html.replace(panelOf(html, "info"), ""));
      expect(shown.split(cause).length - 1).toBeLessThanOrEqual(2);
      expect(shown).not.toContain("보고했거나");
    },
  );

  async function readyRetry(): Promise<RetryOption> {
    const tickets = await loadTicketsPage(setupTickets().context, undefined, ticketsNow);
    const failed = tickets.tickets.find((ticket) => ticket.key === "ACME-2");
    if (failed === undefined) throw new Error("no ACME-2");
    const retry = retryOptionOf(tickets, failed.id);
    if (retry.kind !== "ready") throw new Error("ACME-2 cannot be assigned again");
    return retry;
  }

  function failedWithOffer(db: Database, id: string | undefined, agent: "gone" | "alive") {
    if (id === undefined) throw new Error("no run id");
    const run = found(db, id);
    return {
      kind: "found" as const,
      run: {
        ...run,
        continueOffer: {
          sourceNumber: 1,
          nextNumber: 2,
          runnerName: "runner-a",
          place: "same-worktree" as const,
          hasReport: false,
          hasWorkspaceBrief: false,
          agent,
          agentStopRequested: false,
        },
      },
    };
  }

  function failedBandOf(html: string, run: RunDetail): string {
    if (run.status.state !== "ended") throw new Error("not ended");
    const title = runJson.failedBand.title.replace(
      "{cause}",
      domain.agentResult[run.status.agentResult],
    );
    return problemCalloutBlocks(html, title).join("");
  }

  it("이어 받을 수 있는 Failed 런은 이어서 맡기기가 주, 처음부터 다시 맡기기가 보조다(GAN-144 Q1, Q2)", async () => {
    const { db } = seedDatabase();
    const extra = addExtraEnded(db);
    const failed = failedWithOffer(db, extra.get("ACME-20"), "gone");
    const html = render(failed, undefined, undefined, await readyRetry());
    const band = buttonsOf(failedBandOf(html, failed.run));
    expect(band).toEqual([
      { label: runJson.failedRun.retry, variant: "secondary" },
      { label: runJson.continue.trigger, variant: "primary" },
    ]);
    expect(buttonsOf(html).filter((b) => b.variant === "primary")).toHaveLength(1);
    expect(labels(html).filter((label) => label === runJson.continue.trigger)).toHaveLength(1);
    expect(text(failedBandOf(html, failed.run))).toContain(runJson.failedBand.next.continue);
    expect(html).not.toMatch(/>\s*다시 맡기기\s*</);
    expect(html).not.toContain('href="/tickets');
  });

  it("이어 받을 수 없는 Failed 런은 처음부터 다시 맡기기가 주 버튼 하나다(GAN-144 Q2)", async () => {
    const { db } = seedDatabase();
    const extra = addExtraEnded(db);
    const id = extra.get("ACME-20");
    if (id === undefined) throw new Error("no ACME-20");
    const run = { ...found(db, id), continueOffer: null };
    const html = render({ kind: "found", run }, undefined, undefined, await readyRetry());
    expect(buttonsOf(failedBandOf(html, run))).toEqual([
      { label: runJson.failedRun.retry, variant: "primary" },
    ]);
    expect(buttonsOf(html).filter((b) => b.variant === "primary")).toHaveLength(1);
    expect(text(failedBandOf(html, run))).toContain(runJson.failedBand.next.retry);
  });

  it("이전 에이전트가 떠 있으면 이어서 맡기기는 막힌 보조, 처음부터 다시 맡기기가 주다(GAN-144 Q2)", async () => {
    const { db } = seedDatabase();
    const extra = addExtraEnded(db);
    const failed = failedWithOffer(db, extra.get("ACME-20"), "alive");
    const html = render(failed, undefined, undefined, await readyRetry());
    const band = failedBandOf(html, failed.run);
    expect(buttonsOf(band)).toEqual([
      { label: runJson.continue.trigger, variant: "secondary" },
      { label: runJson.failedRun.retry, variant: "primary" },
    ]);
    expect(band).toContain('aria-disabled="true"');
    expect(text(html)).toContain(runJson.continue.blocked.alive);
  });

  it.each(["parent-issue", "no-mapping", "active-run", "not-found"] as const)(
    "다시 맡길 수 없는 티켓(%s)이면 처음부터 다시 맡기기 대신 이유 한 줄을 보이고 Tickets로 옮기지 않는다(GAN-144 Q5)",
    (reason) => {
      const { db } = seedDatabase();
      const extra = addExtraEnded(db);
      const failed = failedWithOffer(db, extra.get("ACME-20"), "gone");
      const html = render(failed, undefined, undefined, { kind: "blocked", reason });
      const band = failedBandOf(html, failed.run);
      expect(labels(band)).toEqual([runJson.continue.trigger]);
      expect(buttonsOf(band)[0]?.variant).toBe("primary");
      expect(text(band)).toContain(runJson.failedRun.blocked[reason]);
      expect(text(band)).toContain(runJson.failedBand.next.continueOnly);
      expect(html).not.toContain('href="/tickets');

      const plain = { ...failed.run, continueOffer: null };
      const none = failedBandOf(
        render({ kind: "found", run: plain }, undefined, undefined, { kind: "blocked", reason }),
        plain,
      );
      expect(labels(none)).toEqual([]);
      expect(text(none)).toContain(runJson.failedRun.blocked[reason]);
      expect(text(none)).toContain(runJson.failedBand.next.none);
    },
  );

  it("머리 줄에 일한 시간이 있으면 상태 줄에 같은 시간을 다시 보이지 않는다(J5)", () => {
    const { db, ids } = seedDatabase();
    const run = found(db, ids.get("ACME-10"));
    const html = render({ kind: "found", run });
    expect(run.executionMs).not.toBeNull();
    expect(html).not.toContain(`title="${runJson.when.workedLabel}"`);
    const chained = render({
      kind: "found",
      run: {
        ...run,
        chain: {
          ...run.chain,
          runs: [
            ...run.chain.runs,
            ...run.chain.runs.map((r) => ({ ...r, id: toRunId(`${r.id}-2`) })),
          ],
        },
      },
    });
    expect(chained).toContain(`title="${runJson.when.workedLabel}"`);
  });
});

function sentencesOf(messages: unknown): string[] {
  if (typeof messages === "string") return [messages];
  if (typeof messages !== "object" || messages === null) return [];
  return Object.values(messages).flatMap(sentencesOf);
}
