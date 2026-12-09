import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  toAgentId,
  toAgentRef,
  toCodeHostKind,
  toLabelId,
  toQuestionId,
  toRunnerId,
  toRunnerKind,
  toRunnerProjectId,
  toTicketKey,
  toTrackerStateId,
  toWorktreeRef,
} from "@ganger/core";
import type { RunId } from "@ganger/core";
import {
  SecretBox,
  assignRun,
  changeRunState,
  listRunQuestions,
  migrate,
  openDatabase,
  recordRunQuestions,
  recordRunnerCheck,
  saveAutoAssignLabel,
  saveCodeHostConnection,
  saveMapping,
  saveRunner,
  saveTrackerConnection,
  saveWorkspace,
  saveWorkspaceTrackerProject,
  toCodeHostConnectionId,
} from "@ganger/db";
import type { Database } from "@ganger/db";
import { chromium } from "playwright-core";
import type { Browser, Page } from "playwright-core";
import type { Plugin, ViteDevServer } from "vite";
import { afterAll, beforeAll, beforeEach, describe, expect, it, onTestFailed } from "vitest";
import home from "../../apps/web/messages/ko/home.json" with { type: "json" };
import question from "../../apps/web/messages/ko/question.json" with { type: "json" };
import run from "../../apps/web/messages/ko/run.json" with { type: "json" };
import { connection, fakeKind, trackerProject, workspaceId } from "./browser/fixtures.js";
import { startWebServer } from "./web-server.js";

const webRoot = fileURLToPath(new URL("../../apps/web", import.meta.url));
const adaptersModule = join(webRoot, "src/server/adapters.ts");
const fakeAdaptersModule = fileURLToPath(new URL("./browser/fake-adapters.ts", import.meta.url));
const resultsDir = fileURLToPath(new URL("../test-results", import.meta.url));

const runnerProject = toRunnerProjectId("fake:acme/web");
const runnerId = toRunnerId("runner-a");
const agent = toAgentId("claude");
const encryptionKey = new Uint8Array(32).fill(7);
const CHECK_BODY = "PR #7 머지를 확인해 주세요\n\nhttps://github.com/acme/widgets/pull/7";
const LABELLED_BODY = [
  "PR #984 화면을 확인해 주세요",
  "판정 통과 · 필수 CI 통과",
  "",
  "미리보기: https://preview.example.com/wiki",
  "",
  "Check: SoT 머리줄, 검색 결과, 새 커밋·덮어쓰지 않음 안내·동기화 실패, 문서·탭 이동 로딩",
  "",
  "Risk: 되돌리기 쉬워요 · 위키 화면만 · PR revert",
  "",
  "Refs: https://github.com/acme/widgets/pull/984",
].join("\n");
const FIELDS_BODY = [
  "PR #12 머지 확인",
  "설정 화면과 알림 연결 이전",
  "",
  "Status: 판정 통과, 필수 CI 5개 통과, head 1a2b3c4",
  "",
  "Check:",
  "- 설정 화면 캡처 (PR 본문)",
  "",
  "Effect: 앱이 시작할 때 옛 알림 연결 기록을 새 자리로 옮겨요",
  "",
  "Undo: revert 뒤 설정 › 알림에서 다시 연결",
  "",
  "Refs: https://github.com/acme/widgets/pull/12, docs/guide/settings-guide.md",
].join("\n");

let dir: string;
let db: Database;
let web: ViteDevServer;
let baseUrl: string;
let browser: Browser;
let page: Page;
let detailRun: RunId;
let sheetRun: RunId;
let labelledRun: RunId;
let fieldsRun: RunId;

const fakeAdapters: Plugin = {
  name: "e2e-fake-adapters",
  enforce: "pre",
  async resolveId(source, importer, options) {
    if (importer === undefined || !source.endsWith("/adapters")) return null;
    const resolved = await this.resolve(source, importer, { ...options, skipSelf: true });
    return resolved?.id === adaptersModule ? fakeAdaptersModule : null;
  },
};

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "ganger-human-check-"));
  const dbPath = join(dir, "ganger.db");
  db = openDatabase(dbPath);
  migrate(db);
  seed(db);
  process.env["DATABASE_PATH"] = dbPath;
  process.env["ENCRYPTION_KEY"] = Buffer.from(encryptionKey).toString("base64");
  ({ server: web, baseUrl } = await startWebServer({
    plugins: [fakeAdapters],
    cacheDir: join(dir, "vite-cache"),
  }));
  browser = await chromium.launch({ channel: "chrome" });
}, 120_000);

afterAll(async () => {
  await browser?.close();
  await web?.close();
  db?.$client.close();
  delete process.env["DATABASE_PATH"];
  delete process.env["ENCRYPTION_KEY"];
  if (dir !== undefined) rmSync(dir, { recursive: true, force: true });
});

beforeEach(async (context) => {
  page = await browser.newPage({ baseURL: baseUrl, locale: "ko-KR" });
  page.setDefaultTimeout(30_000);
  const current = page;
  onTestFailed(async () => {
    mkdirSync(resultsDir, { recursive: true });
    const name = context.task.name.replace(/[^\p{L}\p{N}_-]+/gu, "-");
    await current.screenshot({ path: join(resultsDir, `${name}.png`), fullPage: true });
  });
});

describe("Human Check 답하기(브라우저, 0148)", () => {
  it("400px Run 상세에서 넘치지 않고, 고쳐 주세요와 함께 보낼 말을 보내면 결과에 포커스가 간다", async () => {
    await page.setViewportSize({ width: 400, height: 844 });
    await page.goto(`/runs/${detailRun}?ws=${workspaceId}`);
    await hydrated(page);
    const card = page.getByRole("region", { name: run.humanCheck.title });
    await card.getByRole("link", { name: "https://github.com/acme/widgets/pull/7" }).waitFor();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      ),
    ).toBe(0);

    await card.getByLabel(question.humanCheck.noteLabel).fill("시험을 더해 주세요");
    await card.getByRole("button", { name: question.humanCheck.requestChanges }).click();

    await card.getByRole("status").getByText(run.humanCheck.sent).waitFor();
    await expect
      .poll(() => page.evaluate(() => document.activeElement?.getAttribute("role")))
      .toBe("status");
    expect(listRunQuestions(db, detailRun)[0]?.answer?.text).toBe(
      "고쳐 주세요\n\n시험을 더해 주세요",
    );
  });

  it("Dashboard 의 확인해 주세요 묶음에서 패널을 열어 확인했어요로 답한다", async () => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`/?ws=${workspaceId}`);
    await hydrated(page);
    const group = page.locator('[data-todo-group="check"]');
    await group.getByText(home.board.humanCheck, { exact: true }).waitFor();
    await group
      .locator("li[data-run]")
      .filter({ hasText: "ACME-72" })
      .getByRole("button", { name: home.card.check })
      .click();

    const sheet = page.getByRole("dialog");
    await sheet.getByRole("button", { name: question.humanCheck.confirm }).click();
    await sheet.waitFor({ state: "hidden" });
    expect(listRunQuestions(db, sheetRun)[0]?.answer?.text).toBe("확인했어요");
  });

  it("라벨로 나눈 Human Check는 질문 탭에 제목·확인할 것·회색 박스 속 옛 위험·근거 칩으로 보이고 답하기는 그대로다", async () => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`/?ws=${workspaceId}&run=${labelledRun}`);
    await hydrated(page);
    const sheet = page.getByRole("dialog");
    await sheet.getByRole("tab", { name: new RegExp(home.sheet.tabs.question) }).click();
    const panel = sheet.getByRole("tabpanel");

    await panel.getByText("PR #984 화면을 확인해 주세요", { exact: true }).waitFor();
    await panel.getByText("판정 통과 · 필수 CI 통과", { exact: true }).waitFor();
    const checks = panel.getByRole("region", { name: question.humanCheck.checks });
    expect(await checks.getByRole("listitem").allInnerTexts()).toEqual([
      expect.stringContaining("SoT 머리줄"),
      expect.stringContaining("검색 결과"),
      expect.stringContaining("새 커밋·덮어쓰지 않음 안내·동기화 실패"),
      expect.stringContaining("문서·탭 이동 로딩"),
    ]);
    await panel
      .locator("[data-human-check-effect]")
      .getByText("되돌리기 쉬워요 · 위키 화면만 · PR revert")
      .waitFor();
    const refs = panel.getByRole("list", { name: question.structure.refs });
    const chip = refs.getByRole("link", { name: "PR #984" });
    expect(await chip.getAttribute("href")).toBe("https://github.com/acme/widgets/pull/984");
    expect(await panel.getByText("Check:").count()).toBe(0);
    await panel.getByRole("link", { name: "https://preview.example.com/wiki" }).waitFor();

    await panel.getByLabel(question.humanCheck.noteLabel).fill("검색 결과가 달라요");
    await panel.getByRole("button", { name: question.humanCheck.requestChanges }).click();
    await sheet.waitFor({ state: "hidden" });
    expect(listRunQuestions(db, labelledRun)[0]?.answer?.text).toBe(
      "고쳐 주세요\n\n검색 결과가 달라요",
    );
  });

  it("새 칸 본문은 Dashboard 답하기 화면에 Status ✓ 줄과 머지하면 박스로 보인다(GAN-55)", async () => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`/?ws=${workspaceId}&run=${fieldsRun}`);
    await hydrated(page);
    const sheet = page.getByRole("dialog");
    await sheet.getByRole("tab", { name: new RegExp(home.sheet.tabs.question) }).click();
    const panel = sheet.getByRole("tabpanel");

    await panel.getByText("PR #12 머지 확인", { exact: true }).waitFor();
    const status = panel.locator("[data-human-check-status] li");
    expect(await status.allInnerTexts()).toEqual([
      expect.stringMatching(/✓\s*판정 통과/),
      expect.stringMatching(/✓\s*필수 CI 5개 통과/),
      expect.stringContaining("head 1a2b3c4"),
    ]);
    expect(await status.nth(2).innerText()).not.toContain("✓");
    const box = panel.locator("[data-human-check-effect]");
    await box.getByText(question.humanCheck.effect, { exact: true }).waitFor();
    await box.getByText("앱이 시작할 때 옛 알림 연결 기록을 새 자리로 옮겨요").waitFor();
    await box.getByText(question.humanCheck.undo, { exact: true }).waitFor();
    const checks = panel.getByRole("region", { name: question.humanCheck.checks });
    await checks.getByText("설정 화면 캡처", { exact: true }).waitFor();
    await checks.getByText("PR 본문", { exact: true }).waitFor();
    const refs = panel.getByRole("list", { name: question.structure.refs });
    await refs.getByText("settings-guide.md", { exact: true }).waitFor();
    for (const label of ["Status:", "Effect:", "Undo:", "Check:"])
      expect(await panel.getByText(label).count()).toBe(0);
    await panel.getByRole("button", { name: question.humanCheck.confirm }).waitFor();
    await panel.getByRole("button", { name: question.humanCheck.requestChanges }).waitFor();
  });
});

async function hydrated(target: Page): Promise<void> {
  await target.waitForFunction(() => "__TSR_ROUTER__" in globalThis);
  await target.waitForLoadState("networkidle");
}

function waitingRun(key: string, questionId: string, body = CHECK_BODY): RunId {
  const assigned = assignRun(db, {
    ticket: { connection, key: toTicketKey(key) },
    trackerProject,
    runnerProject,
    agent,
    runnerId,
  });
  if (!assigned.ok) throw new Error(`assign ${key} failed: ${assigned.reason}`);
  const id = assigned.run.id;
  const started = changeRunState(db, id, {
    to: "running",
    started: {
      worktree: toWorktreeRef(`wt-${key}`),
      branch: `acme/wt-${key}`,
      agentRef: toAgentRef(`agent-${key}`),
    },
  });
  if (!started.ok) throw new Error("start failed");
  const waiting = changeRunState(db, id, { to: "waiting-for-input" });
  if (!waiting.ok) throw new Error("wait failed");
  recordRunQuestions(db, id, [
    {
      id: toQuestionId(questionId),
      kind: "human-check",
      body,
      options: [],
      askedAt: new Date(),
    },
  ]);
  return id;
}

function seed(target: Database): void {
  saveTrackerConnection(target, new SecretBox(encryptionKey), {
    id: connection,
    kind: fakeKind,
    name: "Acme",
    config: {},
    secrets: { apiKey: "secret" },
  });
  saveCodeHostConnection(target, new SecretBox(encryptionKey), {
    id: toCodeHostConnectionId("github"),
    kind: toCodeHostKind("github"),
    name: "github",
    config: {},
    secrets: { token: "github_pat_example" },
  });
  saveWorkspace(target, { id: workspaceId, name: "Acme" });
  saveWorkspaceTrackerProject(target, {
    workspaceId,
    connection,
    projectId: trackerProject,
    name: "Web",
    inProgressStateId: toTrackerStateId("in-progress"),
  });
  saveMapping(target, { connection, trackerProject, runnerProject, agent });
  saveAutoAssignLabel(target, { workspaceId, connection, labelId: toLabelId("factory") });
  saveRunner(target, {
    id: runnerId,
    kind: toRunnerKind("fake"),
    name: "runner-a",
    config: {},
    capacity: 8,
  });
  recordRunnerCheck(target, {
    runnerId,
    online: true,
    checkedAt: new Date(),
    error: null,
    projects: [{ id: runnerProject, displayName: "acme/web", setupState: "ready" }],
    assignmentBlocked: false,
  });
  detailRun = waitingRun("ACME-71", "msg-detail");
  sheetRun = waitingRun("ACME-72", "msg-sheet");
  labelledRun = waitingRun("ACME-73", "msg-labelled", LABELLED_BODY);
  fieldsRun = waitingRun("ACME-74", "msg-fields", FIELDS_BODY);
}
