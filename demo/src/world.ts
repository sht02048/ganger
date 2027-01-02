import {
  AdapterError,
  AdapterRegistry,
  toCodeHostKind,
  toRepoRef,
  toRunnerKind,
  toTrackerKind,
} from "@ganger/core";
import type { RepoRef, RunnerProjectId, TicketKey, TrackerProject } from "@ganger/core";
import { FakeCodeHost, FakeRunner, FakeTeamRunner, FakeTracker } from "@ganger/core/testing";
import type { FakeTeamSituation } from "@ganger/core/testing";
import { ASK_GUIDE } from "@ganger/runner-orca/agent-brief";
import { SWARMPOST_KIND } from "@ganger/runner-swarmpost";
import {
  RUNNER_PROJECTS,
  demoRelations,
  providerUsageFor,
  ghAccountsFor,
  runnerLoadFor,
  trackerCatalog,
  trackerSpecFor,
} from "./fixtures.js";
import {
  DEMO_SWARMPOST_PATH,
  DEMO_SWARMPOST_VERSION,
  FAIL_AUTH,
  FAIL_NO_ORCA,
  FAIL_NO_SWARMPOST,
  FAIL_OFFLINE,
  FAIL_PUSH_AUTH,
  SLOW_CHECK,
  SLOW_CHECK_MS,
} from "./values.js";

export const TRACKER_KIND = toTrackerKind("linear");
export const RUNNER_KIND = toRunnerKind("orca");
export const CODE_HOST_KIND = toCodeHostKind("github");

const UNREACHABLE_TRACKER_NAME = "Initech";

class UnreachableProjectsTracker extends FakeTracker {
  override listProjects(): Promise<ReadonlyArray<TrackerProject>> {
    return Promise.reject(new AdapterError({ kind: "network" }));
  }
}

export class DemoWorld {
  readonly trackers = new Map<string, FakeTracker>();
  readonly runners = new Map<string, FakeRunner>();
  readonly teamRunners = new Map<string, FakeTeamRunner>();
  readonly codeHost = new FakeCodeHost(CODE_HOST_KIND, "");
  private readonly badCodeHost = new FakeCodeHost(CODE_HOST_KIND, "");
  private readonly now: () => Date;

  constructor(now: () => Date = () => new Date()) {
    this.now = now;
    this.badCodeHost.connection = { ok: false, error: { kind: "unauthorized" } };
  }

  tracker(apiKey: string): FakeTracker {
    const found = this.trackers.get(apiKey);
    if (found !== undefined) return found;
    if (apiKey.toLowerCase().includes(FAIL_OFFLINE)) {
      const unreachable = new UnreachableProjectsTracker(TRACKER_KIND);
      unreachable.connection = { ok: true, organizationName: UNREACHABLE_TRACKER_NAME };
      this.trackers.set(apiKey, unreachable);
      return unreachable;
    }
    const tracker = new FakeTracker(TRACKER_KIND);
    if (apiKey.toLowerCase().includes(FAIL_AUTH)) {
      tracker.connection = { ok: false, error: { kind: "unauthorized" } };
    } else {
      const spec = trackerSpecFor(apiKey);
      tracker.connection = { ok: true, organizationName: spec.name, userName: "Demo" };
      const catalog = trackerCatalog(spec, this.now());
      tracker.projects.push(...catalog.projects);
      for (const project of catalog.projects) {
        tracker.states.set(project.id, catalog.states);
        tracker.labels.set(project.id, catalog.labels);
      }
      for (const ticket of catalog.tickets) tracker.addTicket(ticket);
      for (const [key, relations] of demoRelations(catalog)) tracker.relations.set(key, relations);
    }
    this.trackers.set(apiKey, tracker);
    return tracker;
  }

  runner(sshTarget: string): FakeRunner {
    const found = this.runners.get(sshTarget);
    if (found !== undefined) return found;
    const runner = new FakeRunner(RUNNER_KIND);
    runner.agentProtocol = ASK_GUIDE;
    const target = sshTarget.toLowerCase();
    runner.setProjects(RUNNER_PROJECTS);
    runner.online = !target.includes(FAIL_OFFLINE);
    runner.load = runnerLoadFor(sshTarget);
    runner.ghAccounts = ghAccountsFor(sshTarget);
    const readProviderUsage = runner.readProviderUsage.bind(runner);
    runner.readProviderUsage = () => {
      runner.providerUsage = providerUsageFor(sshTarget, this.now());
      return readProviderUsage();
    };
    runner.prerequisites = [
      {
        id: "orca-service",
        name: "Orca background service",
        satisfied: !target.includes(FAIL_NO_ORCA),
        hint: "orca serve service install --bind 127.0.0.1 --command orca",
        blocksAssignment: false,
      },
      ...RUNNER_PROJECTS.map((project, index) => {
        const denied = target.includes(FAIL_PUSH_AUTH) && index === RUNNER_PROJECTS.length - 1;
        return {
          id: `github-push:${project.id}`,
          name: `GitHub push access: ${project.displayName}`,
          satisfied: !denied,
          hint: "Run `gh auth login --insecure-storage` and `gh auth setup-git` on the runner.",
          blocksAssignment: false,
          project: project.id,
          ...(denied
            ? {
                failure: {
                  kind: "auth" as const,
                  reason: `Permission to ${project.displayName}.git denied to demo-bot.`,
                },
              }
            : {}),
        };
      }),
    ];
    if (target.includes(SLOW_CHECK)) {
      const checkHealth = runner.checkHealth.bind(runner);
      runner.checkHealth = async () => {
        await new Promise((resolve) => setTimeout(resolve, SLOW_CHECK_MS));
        return checkHealth();
      };
    }
    this.runners.set(sshTarget, runner);
    return runner;
  }

  teamRunner(sshTarget: string): FakeTeamRunner {
    const found = this.teamRunners.get(sshTarget);
    if (found !== undefined) return found;
    const target = sshTarget.toLowerCase();
    const teamRunner = new FakeTeamRunner(SWARMPOST_KIND);
    teamRunner.now = this.now;
    teamRunner.situationOf = ({ ticketKey }) => demoTeamSituation(ticketKey);
    teamRunner.checkResult = target.includes(FAIL_NO_SWARMPOST)
      ? { kind: "not-installed", homebrew: true }
      : { kind: "ready", version: DEMO_SWARMPOST_VERSION, path: DEMO_SWARMPOST_PATH };
    if (target.includes(FAIL_OFFLINE)) {
      teamRunner.checkError = { kind: "unreachable", detail: "demo runner is offline" };
    }
    this.teamRunners.set(sshTarget, teamRunner);
    return teamRunner;
  }

  repoOf(project: RunnerProjectId): RepoRef {
    return toRepoRef(project);
  }

  registry(): AdapterRegistry {
    return new AdapterRegistry()
      .registerTracker({
        kind: TRACKER_KIND,
        create: (config) => this.tracker(stringAt(config, "secrets", "apiKey")),
      })
      .registerRunner({
        kind: RUNNER_KIND,
        create: (config) => this.runner(stringAt(config, "sshTarget")),
      })
      .registerTeamRunner({
        kind: SWARMPOST_KIND,
        create: (config) => this.teamRunner(stringAt(config, "sshTarget")),
      })
      .registerCodeHost({
        kind: CODE_HOST_KIND,
        create: (config) =>
          stringAt(config, "secrets", "token").toLowerCase().includes(FAIL_AUTH)
            ? this.badCodeHost
            : this.codeHost,
      });
  }
}

export function stringAt(value: unknown, ...path: string[]): string {
  let current: unknown = value;
  for (const key of path) {
    if (typeof current !== "object" || current === null || !(key in current)) return "";
    current = Object.getOwnPropertyDescriptor(current, key)?.value;
  }
  return typeof current === "string" ? current : "";
}

declare global {
  var __gangerDemoWorld: DemoWorld | undefined;
}

export function demoWorld(): DemoWorld {
  globalThis.__gangerDemoWorld ??= new DemoWorld();
  return globalThis.__gangerDemoWorld;
}

const STARTED_TEAM_SITUATIONS = ["working", "idle", "dead"] as const;

export function demoTeamSituation(key: TicketKey): FakeTeamSituation {
  const number = Number(/\d+$/u.exec(key)?.[0] ?? 0);
  return STARTED_TEAM_SITUATIONS[number % STARTED_TEAM_SITUATIONS.length] ?? "working";
}
