import { toPermissionRequestId, toQuestionId } from "@ganger/core";
import type { RunId } from "@ganger/core";
import {
  answerRunQuestion,
  denyPermissionWait,
  listRuns,
  listRunsWithRecords,
  recordPermissionWaits,
  recordRunQuestions,
  requestRunCancel,
} from "@ganger/db";
import type * as DbModule from "@ganger/db";
import type { Database } from "@ganger/db";
import { beforeEach, describe, expect, it, vi } from "vitest";
import domainJson from "../../messages/ko/domain.json" with { type: "json" };
import runJson from "../../messages/ko/run.json" with { type: "json" };
import runsJson from "../../messages/ko/runs.json" with { type: "json" };
import { loadRunDetail } from "@ganger/app/run-detail/load";
import type { RunDetail } from "@ganger/app/run-detail/model";
import { runnerRunsWorkspace } from "@ganger/app/runners/model";
import { runWord } from "@ganger/app/runs/board";
import type { BoardRun, RunsBoardPage } from "@ganger/app/runs/board";
import { loadBoardRun, loadRunsBoard } from "@ganger/app/runs/board-load";
import { renderWithMessages } from "../testing/render";
import { runMessages } from "../run-detail/messages";
import { RunDetailScreen } from "../run-detail/run-detail-screen";
import {
  commerce,
  endedCases,
  minutes,
  now,
  offlineQueuedKey,
  seedDatabase,
} from "../testing/seed";
import { runDetailRunnerHref } from "./hrefs";
import { runsMessages } from "./messages";
import { RunPanelBody } from "./run-panel";
import { RunsScreen } from "./runs-screen";

vi.mock("@ganger/db", async (importOriginal) => {
  const actual = await importOriginal<typeof DbModule>();
  return {
    ...actual,
    listRuns: vi.fn<typeof actual.listRuns>(actual.listRuns),
    listRunsWithRecords: vi.fn<typeof actual.listRunsWithRecords>(actual.listRunsWithRecords),
  };
});

const noop = () => {};
const textOf = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();

function screen(page: RunsBoardPage) {
  return renderWithMessages(
    <RunsScreen
      page={page}
      selectedId={undefined}
      onSelect={noop}
      onOpen={noop}
      runHref={(id) => `/runs/${id}`}
    />,
    runsMessages,
  );
}

function panel(run: BoardRun) {
  return textOf(
    renderWithMessages(
      <RunPanelBody run={run} detailHref={`/runs/${run.id}`} onOpenDetail={noop} />,
      runsMessages,
    ),
  );
}

function openRun(db: Database, key: string): Exclude<BoardRun, { state: "ended" }> {
  const run = boardRun(db, key);
  if (run.state === "ended") throw new Error(`${key} ended`);
  return run;
}

function boardRun(db: Database, key: string): BoardRun {
  const page = loadRunsBoard(db, commerce, now);
  const run = page.groups.flatMap((g) => g.runs).find((r) => r.ticketKey === key);
  if (run === undefined) throw new Error(`${key} not on board`);
  return run;
}

function askQuestion(db: Database, id: RunId) {
  const questionId = toQuestionId("q-1");
  recordRunQuestions(db, id, [
    { id: questionId, body: "어느 쪽일까요?", options: [], askedAt: minutes(100) },
  ]);
  return questionId;
}

function must(id: RunId | undefined): RunId {
  if (id === undefined) throw new Error("run not seeded");
  return id;
}

beforeEach(() => {
  vi.mocked(listRuns).mockClear();
  vi.mocked(listRunsWithRecords).mockClear();
});

describe("런 하나 읽기(0178)", () => {
  it("목록 경로와 단일 경로가 모든 런에서 같은 값을 낸다", () => {
    const { db } = seedDatabase();
    const page = loadRunsBoard(db, commerce, now);
    for (const listed of page.groups.flatMap((g) => g.runs)) {
      const single = loadBoardRun(db, commerce, listed.id, now);
      expect(single).toEqual({ ...listed, canContinue: single?.canContinue });
    }
  });

  it("단일 경로는 그 티켓의 런만 읽고, Queued 가 아니면 큐를 읽지 않는다", () => {
    const { db, ids } = seedDatabase();
    const run = must(ids.get("ACME-10"));
    loadBoardRun(db, commerce, run, now);
    const filters = vi.mocked(listRuns).mock.calls.map(([, filter]) => filter);
    expect(filters).toHaveLength(1);
    expect(filters[0]?.ticket?.key).toBe("ACME-10");
    expect(vi.mocked(listRunsWithRecords)).not.toHaveBeenCalled();
  });

  it("Queued 런은 자리 계산에 필요한 큐를 읽는다", () => {
    const { db, ids } = seedDatabase();
    const single = loadBoardRun(db, commerce, must(ids.get("ACME-13")), now);
    expect(single?.state).toBe("queued");
    expect(vi.mocked(listRunsWithRecords)).toHaveBeenCalledWith(db, { states: ["queued"] });
  });
});

describe("답을 남긴 런(0178)", () => {
  it("전하기 전의 답은 답을 보냈어요이고 맨 위에서 빠진다", () => {
    const { db, ids } = seedDatabase();
    const id = must(ids.get("ACME-11"));
    const questionId = askQuestion(db, id);
    expect(runWord(openRun(db, "ACME-11"))).toBe("question");
    answerRunQuestion(db, { runId: id, questionId, answer: "왼쪽" }, minutes(110));
    const run = openRun(db, "ACME-11");
    expect(runWord(run)).toBe("answer-sent");
    expect(panel(run)).toContain(runsJson.panel.reason.answerSent);
    expect(panel(run)).not.toContain(runsJson.panel.reason["waiting-for-input"]);
  });

  it("권한 거절은 거절했어요이고 패널도 같은 사실을 말한다", () => {
    const { db, ids } = seedDatabase();
    const id = must(ids.get("ACME-11"));
    const permissionId = toPermissionRequestId("perm-1");
    recordPermissionWaits(db, id, [{ id: permissionId, detail: "rm", requestedAt: minutes(100) }]);
    denyPermissionWait(db, { runId: id, permissionId, reason: "안 돼요" }, minutes(110));
    const run = openRun(db, "ACME-11");
    expect(runWord(run)).toBe("permission-denied");
    expect(panel(run)).toContain(runsJson.panel.reason.permissionDenied);
  });
});

describe("기다리는 런 이유(0178)", () => {
  it("기다리는 중 묶음의 결과 자리에 짧은 이유를 보인다", () => {
    const { db } = seedDatabase();
    const text = textOf(screen(loadRunsBoard(db, commerce, now)));
    expect(text).toContain(runsJson.groups.queued);
    expect(text).toContain(runsJson.queueReason["runner-offline"]);
    expect(boardRun(db, offlineQueuedKey).state).toBe("queued");
  });
});

describe("취소 중(0178)", () => {
  it("취소 중인 런은 결과 자리에 취소 중이라 쓴다", () => {
    const { db, ids } = seedDatabase();
    requestRunCancel(db, must(ids.get("ACME-11")), minutes(110));
    const cancelling = openRun(db, "ACME-11");
    expect(runWord(cancelling)).toBe("cancelling");
    expect(textOf(screen(loadRunsBoard(db, commerce, now)))).toContain(runsJson.word.cancelling);
  });

  it("기다리는 중 묶음에서 취소 중이 맨 아래다", () => {
    const { db, ids } = seedDatabase();
    const id = must(ids.get("ACME-13"));
    requestRunCancel(db, id, minutes(110));
    const queued = loadRunsBoard(db, commerce, now).groups.find((g) => g.kind === "queued");
    expect(queued?.runs.at(-1)?.id).toBe(id);
  });

  it("끊긴 런이라도 취소 중이면 패널이 취소 안내를 먼저 말한다", () => {
    const { db, ids } = seedDatabase();
    requestRunCancel(db, must(ids.get("ACME-12")), minutes(110));
    const run = boardRun(db, "ACME-12");
    expect(run.nextStep).toBe("none");
    expect(panel(run)).toContain(runsJson.panel.cancellingReason);
  });
});

describe("런 상세의 취소 안내(0178)", () => {
  function detailText(db: Database, id: RunId, change: Partial<RunDetail> = {}) {
    const page = loadRunDetail(db, id, now);
    if (page.kind !== "found") throw new Error("detail not found");
    const resolved = () => Promise.resolve();
    return textOf(
      renderWithMessages(
        <RunDetailScreen
          page={{ ...page, run: { ...page.run, ...change } }}
          runsHref="/runs"
          runHref={(run) => `/runs/${run}`}
          runnerHref={(runner) => `/runs?runner=${runner}`}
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
      ),
    );
  }

  it("취소 중인 끊긴 런은 패널과 같은 취소 안내를 보이고 끊김 안내를 빼요", () => {
    const { db, ids } = seedDatabase();
    const id = must(ids.get("ACME-12"));
    requestRunCancel(db, id, minutes(110));
    const body = detailText(db, id);
    expect(runJson.reason.cancelling).toBe(runsJson.panel.cancellingReason);
    expect(body).toContain(runJson.reason.cancelling);
    expect(body).not.toContain(domainJson.runNextStep.body.disconnected);
  });

  it("처리할 일 띠가 있는 런은 취소 표시가 있어도 띠의 안내가 그대로예요", () => {
    const { db, ids } = seedDatabase();
    const failed = endedCases.find((c) => c.summary === "failed");
    const id = must(failed === undefined ? undefined : ids.get(failed.key));
    expect(loadBoardRun(db, commerce, id, now)?.nextStep).toBe("failed");
    const body = detailText(db, id, { cancelPending: true });
    expect(body).toContain(domainJson.runNextStep.body.failed);
    expect(body).not.toContain(runJson.reason.cancelling);
  });
});

describe("러너 링크의 Workspace(0178)", () => {
  const at = (id: string) => ({ id, ticketKey: id, workspace: { id, name: id } });
  const occupying = (id: string) => ({
    ...at(id),
    ticketTitle: null,
    state: "running" as const,
    waitingFor: null,
    executionMs: 0,
  });

  it("런이 한 Workspace 면 그곳으로, 나뉘거나 없으면 지금 Workspace 로 간다", () => {
    const queued = (id: string) => ({ ...at(id), waitMs: 0 });
    expect(runnerRunsWorkspace({ occupying: [occupying("a")], queued: [] }, "now")).toBe("a");
    expect(runnerRunsWorkspace({ occupying: [occupying("a")], queued: [queued("b")] }, "now")).toBe(
      "now",
    );
    expect(runnerRunsWorkspace({ occupying: [], queued: [] }, "now")).toBe("now");
  });

  it("런 상세의 러너 링크는 URL 대신 그 런의 Workspace 를 쓴다", () => {
    const found = { kind: "found" as const, run: { workspace: { id: "ws-run" } } };
    expect(runDetailRunnerHref(found, "ws-url", "r")).toBe("/runs?ws=ws-run&runner=r");
    expect(runDetailRunnerHref({ kind: "not-found" }, "ws-url", "r")).toBe(
      "/runs?ws=ws-url&runner=r",
    );
  });

  it("전체 보기에서는 ws=all 을 지키고 런의 Workspace 를 탭(in)으로 연다(GAN-31)", () => {
    const found = { kind: "found" as const, run: { workspace: { id: "ws-run" } } };
    expect(runDetailRunnerHref(found, { ws: "all", in: "ws-url" }, "r")).toBe(
      "/runs?ws=all&in=ws-run&runner=r",
    );
    expect(runDetailRunnerHref({ kind: "not-found" }, { ws: "all", in: "ws-url" }, "r")).toBe(
      "/runs?ws=all&in=ws-url&runner=r",
    );
    expect(runDetailRunnerHref(found, { ws: "ws-url", in: "ws-x" }, "r")).toBe(
      "/runs?ws=ws-run&runner=r",
    );
  });
});
