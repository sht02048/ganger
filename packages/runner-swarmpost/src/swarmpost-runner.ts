import {
  AdapterError,
  githubRepoOfRunnerProject,
  toAgentRef,
  toTeamRunnerKind,
  toWorktreeRef,
} from "@ganger/core";
import type {
  RunnerErrorDetail,
  RunnerProjectId,
  StartTeamInput,
  StartedTeam,
  SwarmLimits,
  TeamBoard,
  TeamName,
  TeamRunner,
  TeamRunnerCheck,
  TeamRunnerFactory,
  TeamState,
  TeamStatus,
} from "@ganger/core";
import { log } from "@ganger/log";
import { logRunnerCall, sshExec } from "@ganger/runner-orca";
import type { RemoteExec, RemoteResult } from "@ganger/runner-orca";
import type { z } from "zod";
import { parseSwarmpostConfig } from "./config.js";
import type { SwarmpostConfig } from "./config.js";
import {
  SWARMPOST_PROTOCOL,
  chatOutputSchema,
  listOutputSchema,
  protocolSchema,
  statusOutputSchema,
  teamOutputSchema,
  versionOutputSchema,
} from "./contract.js";
import {
  CHECK_SCRIPT,
  NODE_MISSING,
  READ_DEFAULT_BRANCH_SCRIPT,
  RUN_SCRIPT,
  RUN_WITH_SPEC_SCRIPT,
  readMissingMark,
  remoteScript,
} from "./remote-script.js";
import { supervisorEventOf } from "./supervisor-post.js";

export const SWARMPOST_KIND = toTeamRunnerKind("swarmpost");

const SSH_FAILED = 255;
const NOT_FOUND = 127;
const MINIMUM_NODE_MAJOR = 24;
const NODE_VERSION = /^v(\d+)\./u;
const WRITE_COMMANDS: ReadonlySet<string> = new Set(["start", "stop"]);
const DEFAULT_BRANCH_LINE = /^ref: refs\/heads\/(\S+)\tHEAD$/mu;

interface CallOptions {
  spec?: string;
  timeoutMs?: number;
}

class SwarmpostError extends AdapterError<RunnerErrorDetail> {}

class SwarmpostMissingError extends SwarmpostError {
  readonly homebrew: boolean;

  constructor(path: string, homebrew: boolean) {
    super({ kind: "not-installed", detail: `swarmpost not found at ${path}` });
    this.homebrew = homebrew;
  }
}

export class SwarmpostTeamRunner implements TeamRunner {
  readonly kind = SWARMPOST_KIND;
  private readonly config: SwarmpostConfig;
  private readonly exec: RemoteExec;

  constructor(config: SwarmpostConfig, exec: RemoteExec = sshExec(config)) {
    this.config = config;
    this.exec = exec;
  }

  async check(): Promise<TeamRunnerCheck> {
    try {
      const result = await this.call(CHECK_SCRIPT, ["--version", "--json"]);
      const [path = "", node = "", ...output] = result.stdout.split("\n");
      if (path === "") throw malformed(result);
      if (isNodeTooOld(node)) {
        return {
          kind: "needs-node",
          minimumMajor: MINIMUM_NODE_MAJOR,
          found: node === NODE_MISSING ? null : node,
          path,
        };
      }
      const { version } = readOutput({ ...result, stdout: output.join("\n") }, versionOutputSchema);
      return { kind: "ready", version, path };
    } catch (error) {
      if (error instanceof SwarmpostMissingError) {
        return { kind: "not-installed", homebrew: error.homebrew };
      }
      const detail = runnerErrorOf(error);
      if (detail === null || detail.kind === "unreachable") throw error;
      return { kind: "unusable", detail: describe(detail) };
    }
  }

  async startTeam(input: StartTeamInput): Promise<StartedTeam> {
    const existing = await beforeStart(() => this.findTeam(input.team));
    if (existing !== null && existing.startedAt !== null) return startedTeam(input.team);
    if (existing === null) {
      const source = await beforeStart(() => this.readRepo(input.project));
      await this.start(
        [
          "start",
          input.team,
          "--ref",
          input.ticketKey,
          "--repo",
          source.repo,
          "--base",
          input.baseBranch ?? source.defaultBranch,
          ...limitArgs(input.limits),
          "--json",
        ],
        input.spec,
      );
    } else {
      await this.start(["start", input.team, "--json"]);
    }
    return startedTeam(input.team);
  }

  async findStartedTeam(team: TeamName): Promise<StartedTeam | null> {
    const found = await this.findTeam(team);
    return found === null || found.startedAt === null ? null : startedTeam(team);
  }

  async readStatus(team: TeamName): Promise<TeamStatus> {
    const { team: found, agents } = await this.swarmpost(
      ["status", team, "--json"],
      statusOutputSchema,
    );
    return {
      state: found.state,
      failure: found.failure,
      supervisor: found.supervisor,
      startedAt: found.startedAt,
      endedAt: found.endedAt,
      limits: found.limits,
      runningAgents: found.runningAgents,
      totalAgents: found.totalAgents,
      lastSeq: found.lastSeq ?? 0,
      openPullRequestUrls: found.openPrs ?? [],
      report:
        found.report === undefined
          ? null
          : {
              summary: found.report.summary,
              items: found.report.items.map(({ spec, status, note }) => ({
                spec,
                status,
                note: note ?? null,
              })),
              deviations: found.report.deviations,
              pullRequestUrls: found.report.prs,
            },
      agents: agents.map(({ soulFirstLine, ...agent }) => ({ ...agent, role: soulFirstLine })),
    };
  }

  async readBoard(team: TeamName, after: number): Promise<TeamBoard> {
    const { posts, rooms } = await this.swarmpost(
      ["chat", team, "--after", String(after), "--json"],
      chatOutputSchema,
    );
    return {
      posts: posts.map(({ reply_to: replyTo, ...post }) => ({
        ...post,
        replyTo,
        event: supervisorEventOf(post),
      })),
      rooms,
    };
  }

  async stopTeam(team: TeamName): Promise<TeamState> {
    const output = await this.swarmpost(["stop", team, "--json"], teamOutputSchema, {
      timeoutMs: this.config.startTimeoutMs,
    });
    return output.team.state;
  }

  private async findTeam(team: TeamName): Promise<{ startedAt: Date | null } | null> {
    const { teams } = await this.swarmpost(["list", "--json"], listOutputSchema);
    return teams.find((found) => found.name === team) ?? null;
  }

  private async start(args: ReadonlyArray<string>, spec?: string): Promise<void> {
    try {
      await this.swarmpost(args, teamOutputSchema, {
        timeoutMs: this.config.startTimeoutMs,
        ...(spec === undefined ? {} : { spec }),
      });
    } catch (error) {
      const detail = runnerErrorOf(error);
      if (detail?.kind !== "unreachable" && detail?.kind !== "malformed-output") throw error;
      throw new SwarmpostError(
        { kind: "start-outcome-unknown", detail: describe(detail) },
        { cause: error },
      );
    }
  }

  private async readRepo(
    project: RunnerProjectId,
  ): Promise<{ repo: string; defaultBranch: string }> {
    const github = githubRepoOfRunnerProject(project);
    if (github === null) {
      throw runnerError("unsupported_project", `${project} is not a GitHub repository`);
    }
    const path = `${github.owner}/${github.name}.git`;
    const result = await this.run(
      "git ls-remote",
      remoteScript(READ_DEFAULT_BRANCH_SCRIPT, [
        `git@github.com:${path}`,
        `https://github.com/${path}`,
      ]),
    );
    if (result.exitCode !== 0) {
      throw runnerError("repo_unreadable", result.stderr.trim() || `could not read ${path}`);
    }
    const repo = result.stdout.split("\n", 1)[0]?.trim() ?? "";
    const defaultBranch = DEFAULT_BRANCH_LINE.exec(result.stdout)?.[1];
    if (repo === "" || defaultBranch === undefined) throw malformed(result);
    return { repo, defaultBranch };
  }

  private async swarmpost<T>(
    args: ReadonlyArray<string>,
    schema: z.ZodType<T>,
    options: CallOptions = {},
  ): Promise<T> {
    const script = options.spec === undefined ? RUN_SCRIPT : RUN_WITH_SPEC_SCRIPT;
    return readOutput(await this.call(script, args, options), schema);
  }

  private async call(
    script: string,
    args: ReadonlyArray<string>,
    options: CallOptions = {},
  ): Promise<RemoteResult> {
    const result = await this.run(
      `swarmpost ${args[0] ?? ""}`,
      remoteScript(script, [this.config.swarmpostPath, ...args]),
      { ...options, write: WRITE_COMMANDS.has(args[0] ?? "") },
    );
    const missing = result.exitCode === NOT_FOUND ? readMissingMark(result.stderr) : null;
    if (missing !== null) {
      throw new SwarmpostMissingError(this.config.swarmpostPath, missing.homebrew);
    }
    return result;
  }

  private async run(
    verb: string,
    command: string,
    options: CallOptions & { write?: boolean } = {},
  ): Promise<RemoteResult> {
    const call = { verb, write: options.write ?? false };
    const startedAt = performance.now();
    let result: RemoteResult;
    try {
      result = await this.exec.run(command, {
        timeoutMs: options.timeoutMs ?? this.config.commandTimeoutMs,
        ...(options.spec === undefined ? {} : { stdin: options.spec }),
      });
    } catch (error) {
      logRunnerCall(log(), call, performance.now() - startedAt, { kind: "threw", error });
      throw new SwarmpostError(
        { kind: "unreachable", detail: `could not run ssh: ${String(error)}` },
        { cause: error },
      );
    }
    logRunnerCall(log(), call, performance.now() - startedAt, { kind: "result", result });
    if (result.timedOut) throw lostMidway(`timed out: ${verb}`);
    if (result.exitCode === null) throw lostMidway(`ssh was interrupted: ${verb}`);
    if (result.exitCode === SSH_FAILED) {
      const detail = result.stderr.trim() || "ssh exited with 255";
      throw NEVER_CONNECTED.test(detail) ? unreachable(detail) : lostMidway(detail);
    }
    return result;
  }
}

export const swarmpostTeamRunnerFactory: TeamRunnerFactory = {
  kind: SWARMPOST_KIND,
  create(config: unknown): TeamRunner {
    return new SwarmpostTeamRunner(parseSwarmpostConfig(config));
  },
};

function isNodeTooOld(node: string): boolean {
  if (node === NODE_MISSING) return true;
  const major = NODE_VERSION.exec(node)?.[1];
  return major !== undefined && Number(major) < MINIMUM_NODE_MAJOR;
}

function readOutput<T>(result: RemoteResult, schema: z.ZodType<T>): T {
  if (result.exitCode !== 0) {
    throw runnerError(
      "swarmpost_failed",
      result.stderr.trim() || `swarmpost exited with ${String(result.exitCode)}`,
    );
  }
  const output = parseJson(result.stdout);
  const protocol = protocolSchema.safeParse(output);
  if (protocol.success && protocol.data.protocol !== SWARMPOST_PROTOCOL) {
    throw runnerError(
      "protocol_mismatch",
      `swarmpost speaks protocol ${protocol.data.protocol}, Ganger needs ${SWARMPOST_PROTOCOL}`,
    );
  }
  const parsed = schema.safeParse(output);
  if (!protocol.success || !parsed.success) throw malformed(result);
  return parsed.data;
}

function startedTeam(team: TeamName): StartedTeam {
  return { worktree: toWorktreeRef(team), branch: `swarm/${team}`, agentRef: toAgentRef(team) };
}

function limitArgs(limits: SwarmLimits): string[] {
  return [
    "--max-agents",
    String(limits.maxAgents),
    "--max-total",
    String(limits.maxTotal),
    ...(limits.hours === null ? [] : ["--hours", String(limits.hours)]),
    "--idle-minutes",
    String(limits.idleMinutes),
  ];
}

function parseJson(text: string): unknown {
  try {
    const parsed: unknown = JSON.parse(text);
    return parsed;
  } catch {
    return undefined;
  }
}

async function beforeStart<T>(read: () => Promise<T>): Promise<T> {
  try {
    return await read();
  } catch (error) {
    const detail = runnerErrorOf(error);
    if (detail?.kind !== "malformed-output") throw error;
    throw new SwarmpostError(
      { kind: "runner-error", code: "malformed_output", message: detail.raw },
      { cause: error },
    );
  }
}

function runnerErrorOf(error: unknown): RunnerErrorDetail | null {
  return error instanceof SwarmpostError ? error.detail : null;
}

function describe(detail: RunnerErrorDetail): string {
  switch (detail.kind) {
    case "runner-error":
      return detail.message;
    case "malformed-output":
      return detail.raw;
    case "unreachable":
    case "not-installed":
    case "not-ready":
    case "mailbox-missing":
    case "start-outcome-unknown":
      return detail.detail;
  }
}

function runnerError(code: string, message: string): SwarmpostError {
  return new SwarmpostError({
    kind: "runner-error",
    code,
    message: message.slice(0, RAW_OUTPUT_LENGTH),
  });
}

function unreachable(detail: string): SwarmpostError {
  return new SwarmpostError({ kind: "unreachable", detail });
}

function lostMidway(detail: string): SwarmpostError {
  return new SwarmpostError({ kind: "unreachable", detail, mayHaveRun: true });
}

const NEVER_CONNECTED =
  /^(ssh: |kex_exchange_identification|Host key verification failed|.*Permission denied \()/m;

const RAW_OUTPUT_LENGTH = 2000;

function malformed(result: RemoteResult): SwarmpostError {
  const raw = `${result.stdout}${result.stderr === "" ? "" : `\n[stderr] ${result.stderr}`}`;
  return new SwarmpostError({ kind: "malformed-output", raw: raw.slice(0, RAW_OUTPUT_LENGTH) });
}
