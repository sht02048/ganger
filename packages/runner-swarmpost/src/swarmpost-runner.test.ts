import { readdirSync } from "node:fs";
import {
  AdapterError,
  DEFAULT_SWARM_LIMITS,
  toRunnerProjectId,
  toTeamName,
  toTicketKey,
} from "@ganger/core";
import type { StartTeamInput } from "@ganger/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { parseSwarmpostConfig } from "./config.js";
import { SwarmpostTeamRunner } from "./swarmpost-runner.js";
import { FakeMachine } from "./test-support.js";

const team = toTeamName("eng-12-0a1b2c3d");
const SSH_REPO = "git@github.com:acme/app.git";
const HTTPS_REPO = "https://github.com/acme/app.git";
const HEAD = "ref: refs/heads/develop\tHEAD\n0123456789abcdef\tHEAD\n";

const input: StartTeamInput = {
  team,
  project: toRunnerProjectId("github:acme/app"),
  ticketKey: toTicketKey("ENG-12"),
  spec: "Read the rules.\n\nFix 'it' \"now\" $HOME\n",
  limits: DEFAULT_SWARM_LIMITS,
};

const json = (value: object, protocol = 1) => ({
  stdout: `${JSON.stringify({ protocol, ...value })}\n`,
});
const teams = (...found: Array<{ name: string; startedAt: string | null }>) =>
  json({ teams: found.map((item) => ({ ref: "ENG-12", state: "starting", ...item })) });
const started = json({ team: { name: team, state: "working" } });

let machine: FakeMachine;
beforeEach(() => {
  machine = new FakeMachine();
});
afterEach(() => machine.remove());

function runner(config: { swarmpostPath?: string } = {}): SwarmpostTeamRunner {
  return new SwarmpostTeamRunner(
    parseSwarmpostConfig({ sshTarget: "runner.example.com", ...config }),
    machine,
  );
}

async function errorOf(work: Promise<unknown>): Promise<unknown> {
  try {
    await work;
  } catch (error) {
    if (error instanceof AdapterError) {
      const detail: unknown = error.detail;
      return detail;
    }
    throw error;
  }
  throw new Error("expected a failure");
}

describe("팀 시작", () => {
  it("한도·티켓 키·저장소·기본 브랜치를 넘기고, 스펙은 임시 파일로 넘긴 뒤 지운다", async () => {
    machine
      .install("git", { "*": { stdout: HEAD } })
      .install("swarmpost", { "list*": teams(), "start*": started });

    expect(await runner().startTeam(input)).toEqual({
      worktree: team,
      branch: `swarm/${team}`,
      agentRef: team,
    });

    const args = machine.calls("swarmpost")[1] ?? [];
    const spec = args.at(-1);
    expect(args).toEqual([
      "start",
      team,
      "--ref",
      "ENG-12",
      "--repo",
      SSH_REPO,
      "--base",
      "develop",
      "--max-agents",
      "4",
      "--max-total",
      "8",
      "--hours",
      "4",
      "--idle-minutes",
      "30",
      "--json",
      "--spec",
      spec,
    ]);
    expect(machine.spec).toBe(input.spec);
    expect(readdirSync(machine.temporaryDir)).toEqual([]);
    expect(machine.commands.join("\n")).not.toContain("Read the rules.");
  });

  it("시간 한도가 비어 있으면 --hours를 넘기지 않는다", async () => {
    machine
      .install("git", { "*": { stdout: HEAD } })
      .install("swarmpost", { "list*": teams(), "start*": started });

    await runner().startTeam({ ...input, limits: { ...DEFAULT_SWARM_LIMITS, hours: null } });

    expect(machine.calls("swarmpost")[1]).not.toContain("--hours");
  });

  it("정한 기본 브랜치가 있으면 그것을 쓰고, ssh로 읽지 못하는 저장소는 https로 넘긴다", async () => {
    machine
      .install("git", {
        "*git@github.com*": { stderr: "denied", exitCode: 128 },
        "*": { stdout: HEAD },
      })
      .install("swarmpost", { "list*": teams(), "start*": started });

    await runner().startTeam({ ...input, baseBranch: "release" });

    const args = machine.calls("swarmpost")[1] ?? [];
    expect(args.slice(4, 8)).toEqual(["--repo", HTTPS_REPO, "--base", "release"]);
  });

  it("저장소를 읽지 못하면 팀을 만들지 않고 실패한다", async () => {
    machine
      .install("git", { "*": { stderr: "denied", exitCode: 128 } })
      .install("swarmpost", { "list*": teams(), "start*": started });

    expect(await errorOf(runner().startTeam(input))).toMatchObject({
      kind: "runner-error",
      code: "repo_unreadable",
    });
    expect(machine.calls("swarmpost")).toHaveLength(1);
  });

  it("이미 시작한 팀은 다시 시작하지 않고, 만들기만 한 팀은 이름으로 시작한다", async () => {
    machine.install("swarmpost", {
      "list*": teams({ name: team, startedAt: "2026-12-01T00:00:00.000Z" }),
    });
    await runner().startTeam(input);
    expect(machine.calls("swarmpost")).toEqual([["list", "--json"]]);

    machine.install("swarmpost", {
      "list*": teams({ name: team, startedAt: null }),
      "start*": started,
    });
    await runner().startTeam(input);
    expect(machine.calls("swarmpost").at(-1)).toEqual(["start", team, "--json"]);
  });

  it("swarmpost가 실패하면 그 이유를 넘긴다", async () => {
    machine.install("git", { "*": { stdout: HEAD } }).install("swarmpost", {
      "list*": teams(),
      "start*": { stderr: "Claude Code is not logged in.\n", exitCode: 1 },
    });
    expect(await errorOf(runner().startTeam(input))).toEqual({
      kind: "runner-error",
      code: "swarmpost_failed",
      message: "Claude Code is not logged in.",
    });
  });

  it("시작 출력을 읽지 못하면 시작했는지 모른다고 한다", async () => {
    machine
      .install("git", { "*": { stdout: HEAD } })
      .install("swarmpost", { "list*": teams(), "start*": { stdout: "Started\n" } });
    expect(await errorOf(runner().startTeam(input))).toMatchObject({
      kind: "start-outcome-unknown",
    });
  });

  it("시작하기 전에 읽은 출력이 이상하면 시작하지 않은 것이 분명한 실패로 알린다", async () => {
    machine.install("swarmpost", { "list*": { stdout: "No teams\n" } });
    expect(await errorOf(runner().startTeam(input))).toMatchObject({
      kind: "runner-error",
      code: "malformed_output",
    });
  });

  it("protocol 번호가 다르면 실패한다", async () => {
    machine.install("swarmpost", { "list*": json({ teams: [] }, 2) });
    expect(await errorOf(runner().startTeam(input))).toMatchObject({
      kind: "runner-error",
      code: "protocol_mismatch",
    });
  });
});

describe("시작한 팀 찾기", () => {
  it("시작한 팀만 찾는다", async () => {
    machine.install("swarmpost", {
      "list*": teams(
        { name: team, startedAt: "2026-12-01T00:00:00.000Z" },
        { name: "eng-13-ffffffff", startedAt: null },
      ),
    });
    expect(await runner().findStartedTeam(team)).toMatchObject({ agentRef: team });
    expect(await runner().findStartedTeam(toTeamName("eng-13-ffffffff"))).toBeNull();
    expect(await runner().findStartedTeam(toTeamName("eng-14-00000000"))).toBeNull();
  });
});

describe("swarmpost 찾기", () => {
  const version = { "'--version --json'": json({ version: "0.3.1" }) };
  const NODE_SCRIPT = "#!/usr/bin/env node";
  let nvmBin: string;

  beforeEach(() => {
    nvmBin = `${machine.dir}/nvm/v25/bin`;
  });

  function installUnderNvm(nodeVersion = "v25.1.0"): void {
    machine
      .install("swarmpost", version, { bin: nvmBin, shebang: NODE_SCRIPT })
      .installNode(nvmBin, nodeVersion)
      .installNpm(nvmBin, `${machine.dir}/nvm/v25/`)
      .onLogin({ path: [nvmBin], greeting: "Welcome back\n" });
  }

  it("PATH, 고정 폴더, npm 전역 폴더 순서로 찾고 찾은 경로를 알린다", async () => {
    installUnderNvm();
    expect(await runner().check()).toEqual({
      kind: "ready",
      version: "0.3.1",
      path: `${nvmBin}/swarmpost`,
    });
    expect(machine.loginShellCount).toBe(1);

    machine.install("swarmpost", version, { bin: machine.homebrewBin });
    expect(await runner().check()).toMatchObject({ path: `${machine.homebrewBin}/swarmpost` });

    machine.install("swarmpost", version);
    expect(await runner().check()).toMatchObject({ path: `${machine.bin}/swarmpost` });
    expect(machine.loginShellCount).toBe(1);
  });

  it("로그인 셸이 줄바꿈 없이 인사하거나 뒤에서 도는 일을 남겨도 기다리지 않고 찾는다", async () => {
    installUnderNvm();
    machine.onLogin({ path: [nvmBin], greeting: "Welcome back", profile: "sleep 20 &" });
    expect(await runner().check()).toMatchObject({ kind: "ready" });
    expect(readdirSync(machine.temporaryDir)).toEqual([]);
  });

  it("로그인 셸이 끝나지 않으면 기다리기를 그만두고 없다고 한다", async () => {
    installUnderNvm();
    machine.onLogin({ path: [nvmBin], profile: "sleep 20" });
    machine.loginShellLimit = "login_limit_seconds=1";
    expect(await runner().check()).toMatchObject({ kind: "not-installed" });
    expect(readdirSync(machine.temporaryDir)).toEqual([]);
  });

  it("npm 전역 폴더에서 찾은 swarmpost는 팀을 시작할 때도 그 폴더의 node로 돈다", async () => {
    installUnderNvm();
    machine
      .installNode(machine.bin, "v18.0.0")
      .install("git", { "*": { stdout: HEAD } })
      .install(
        "swarmpost",
        { "list*": teams(), "start*": started },
        { bin: nvmBin, shebang: NODE_SCRIPT },
      );
    await runner().startTeam(input);
    expect(machine.nodeRuns).toEqual(["v25.1.0", "v25.1.0"]);
    expect(machine.spec).toBe(input.spec);
  });

  it("npm 전역 폴더에 node가 없으면 로그인 셸의 node로 돈다", async () => {
    const globalBin = `${machine.dir}/npm-global/bin`;
    machine
      .install("swarmpost", version, { bin: globalBin, shebang: NODE_SCRIPT })
      .installNode(machine.bin, "v18.0.0")
      .installNode(nvmBin, "v25.1.0")
      .installNpm(nvmBin, `${machine.dir}/npm-global`)
      .onLogin({ path: [nvmBin] });
    expect(await runner().check()).toMatchObject({
      kind: "ready",
      path: `${globalBin}/swarmpost`,
    });
    expect(machine.nodeRuns).toEqual(["v25.1.0"]);
  });

  it("PATH에서 찾은 swarmpost도 같은 폴더에 node가 있으면 그 node로 돈다", async () => {
    machine
      .installNode(machine.bin, "v18.0.0")
      .install("swarmpost", version, { bin: machine.homebrewBin, shebang: NODE_SCRIPT })
      .installNode(machine.homebrewBin, "v24.0.0");
    expect(await runner().check()).toMatchObject({ kind: "ready" });
    expect(machine.nodeRuns).toEqual(["v24.0.0"]);
  });

  it("정한 경로가 있으면 그것만 보고, 거기에 없으면 다른 곳을 찾지 않는다", async () => {
    installUnderNvm();
    machine.install("swarmpost", version);
    const path = `${machine.dir}/tools/swarmpost`;
    expect(await runner({ swarmpostPath: path }).check()).toEqual({
      kind: "not-installed",
      homebrew: false,
    });
    expect(machine.loginShellCount).toBe(0);

    machine.install("swarmpost", version, { bin: `${machine.dir}/tools` });
    expect(await runner({ swarmpostPath: path }).check()).toMatchObject({ kind: "ready", path });
  });

  it("npm이 없거나 npm 전역 폴더에도 없으면 없다고 한다", async () => {
    expect(await runner().check()).toEqual({ kind: "not-installed", homebrew: false });
    machine
      .installNpm(nvmBin, `${machine.dir}/nvm/v25`)
      .installNode(nvmBin, "v25.1.0")
      .onLogin({ path: [nvmBin] });
    expect(await runner().check()).toEqual({ kind: "not-installed", homebrew: false });
  });

  it("Homebrew가 있는 맥인지 함께 알린다", async () => {
    machine.install("brew", {}, { bin: machine.homebrewBin });
    expect(await runner().check()).toEqual({ kind: "not-installed", homebrew: false });
    machine.system("Darwin");
    expect(await runner().check()).toEqual({ kind: "not-installed", homebrew: true });
  });

  it("swarmpost가 쓸 node가 24보다 낮거나 없으면 Node가 필요하다고 한다", async () => {
    installUnderNvm("v23.11.0");
    const path = `${nvmBin}/swarmpost`;
    expect(await runner().check()).toEqual({
      kind: "needs-node",
      minimumMajor: 24,
      found: "v23.11.0",
      path,
    });

    machine.installNode(nvmBin, "v24.0.0");
    expect(await runner().check()).toMatchObject({ kind: "ready" });

    const missing = `${machine.dir}/no-such-node/node`;
    machine.install("swarmpost", version, { bin: nvmBin, shebang: `#!${missing}` });
    expect(await runner().check()).toMatchObject({ kind: "needs-node", found: null });
  });

  it("swarmpost가 정해 둔 node를 쓰면 PATH의 낮은 node를 탓하지 않는다", async () => {
    machine
      .installNode(machine.bin, "v18.0.0")
      .installNode(nvmBin, "v25.1.0")
      .install("swarmpost", version, { shebang: `#!${nvmBin}/node` });
    expect(await runner().check()).toMatchObject({ kind: "ready" });
  });
});

describe("점검", () => {
  it("protocol 번호가 다르거나 출력을 읽지 못하면 쓸 수 없다고 한다", async () => {
    machine.install("swarmpost", { "*": json({ version: "9.0.0" }, 2) });
    expect(await runner().check()).toMatchObject({ kind: "unusable" });
    machine.install("swarmpost", { "*": { stdout: "0.0.1\n" } });
    expect(await runner().check()).toMatchObject({ kind: "unusable" });
  });

  it("러너에 닿지 못하면 없다고 하지 않고 실패한다", async () => {
    machine.lost = { exitCode: 255, stderr: "connection refused" };
    expect(await errorOf(runner().check())).toMatchObject({ kind: "unreachable" });
    machine.lost = { timedOut: true };
    expect(await errorOf(runner().check())).toMatchObject({ kind: "unreachable" });
    machine.lost = { exitCode: null };
    expect(await errorOf(runner().check())).toMatchObject({ kind: "unreachable" });
  });
});

describe("상태·게시판·중단 출력", () => {
  const status = {
    team: {
      name: team,
      ref: "ENG-12",
      state: "finished",
      failure: null,
      supervisor: "none",
      startedAt: "2026-12-01T00:00:00.000Z",
      endedAt: "2026-12-01T01:00:00.000Z",
      spec: "/teams/spec.md",
      claudeVersion: "2.1.0",
      limits: DEFAULT_SWARM_LIMITS,
      runningAgents: 0,
      totalAgents: 1,
      repo: SSH_REPO,
      baseBranch: "develop",
      teamBranch: `swarm/${team}`,
      lastSeq: 7,
      openPrs: ["https://github.com/acme/app/pull/1"],
      report: {
        summary: "Fixed it",
        items: [{ spec: "1. Fix it", status: "done" }],
        deviations: [],
        prs: ["https://github.com/acme/app/pull/1"],
      },
    },
    agents: [
      {
        name: "lead",
        soulFirstLine: "Who: the lead",
        tools: ["board", "github"],
        state: "gone",
        currentTool: null,
        lastActivityAt: "2026-12-01T00:59:00.000Z",
        costUsd: 1.5,
        tokens: { input: 1, output: 2, cacheRead: 3, cacheCreation: 4 },
      },
    ],
  };

  it("상태 출력을 읽는다", async () => {
    machine.install("swarmpost", { [`'status ${team} --json'`]: json(status) });
    expect(await runner().readStatus(team)).toMatchObject({
      state: "finished",
      startedAt: new Date("2026-12-01T00:00:00Z"),
      lastSeq: 7,
      limits: DEFAULT_SWARM_LIMITS,
      openPullRequestUrls: ["https://github.com/acme/app/pull/1"],
      report: { items: [{ spec: "1. Fix it", status: "done", note: null }] },
      agents: [{ name: "lead", role: "Who: the lead" }],
    });
  });

  it("없는 칸이 있으면 출력을 읽지 못했다고 한다", async () => {
    machine.install("swarmpost", { "*": json({ team: { name: team }, agents: [] }) });
    expect(await errorOf(runner().readStatus(team))).toMatchObject({ kind: "malformed-output" });
  });

  it("게시판을 정한 번호 다음부터 읽고, 팀을 멈춘다", async () => {
    const post = {
      seq: 8,
      room: "#general",
      author: "lead",
      to: [],
      body: "Done",
      reply_to: 7,
      attachments: [],
      createdAt: "2026-12-01T00:30:00.000Z",
    };
    machine.install("swarmpost", {
      "chat*": json({
        posts: [post],
        rooms: [{ name: "#general", kind: "channel", members: ["lead"] }],
      }),
      "stop*": json({ team: { name: team, state: "stopped" } }),
    });
    expect((await runner().readBoard(team, 7)).posts[0]).toMatchObject({ seq: 8, replyTo: 7 });
    expect(await runner().stopTeam(team)).toBe("stopped");
    expect(machine.calls("swarmpost")).toEqual([
      ["chat", team, "--after", "7", "--json"],
      ["stop", team, "--json"],
    ]);
  });

  it("supervisor 글만 들어옴·나감 사건으로 읽고, 모르는 supervisor 글은 알림으로 남긴다", async () => {
    const bodies: Array<[author: string, body: string]> = [
      ["supervisor", "joined: web — You build the site."],
      ["supervisor", "left: web (dead: exit code 1 (signal: none))"],
      ["supervisor", "left: reader (retired)"],
      ["supervisor", "deadline in 10 minutes"],
      ["lead", "left: web (dead: a quote, not an event)"],
    ];
    machine.install("swarmpost", {
      "chat*": json({
        posts: bodies.map(([author, body], index) => ({
          seq: index + 1,
          room: "#general",
          author,
          to: [],
          body,
          reply_to: null,
          attachments: [],
          createdAt: "2026-12-01T00:30:00.000Z",
        })),
        rooms: [],
      }),
    });
    expect((await runner().readBoard(team, 0)).posts.map(({ event }) => event)).toEqual([
      { kind: "joined", agent: "web", detail: "You build the site." },
      { kind: "left", agent: "web", how: "dead", detail: "exit code 1 (signal: none)" },
      { kind: "left", agent: "reader", how: "retired", detail: "" },
      { kind: "note" },
      null,
    ]);
  });

  it("멈추기가 닿지 않은 것과 닿았는지 모르는 것을 구별한다", async () => {
    const lostBy = async (lost: typeof machine.lost) => {
      machine.lost = lost;
      return errorOf(runner().stopTeam(team));
    };
    const refused = "ssh: connect to host runner.example.com port 22: Connection refused";
    expect(await lostBy({ exitCode: 255, stderr: refused })).toEqual({
      kind: "unreachable",
      detail: refused,
    });
    for (const lost of [
      { exitCode: 255, stderr: "client_loop: send disconnect: Broken pipe" },
      { timedOut: true },
      { exitCode: null },
    ]) {
      expect(await lostBy(lost)).toMatchObject({ kind: "unreachable", mayHaveRun: true });
    }
  });
});
