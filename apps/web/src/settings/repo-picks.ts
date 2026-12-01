import type { RunnerProjectChoice } from "@ganger/app/settings/model";

export const MIN_SIMILAR_LENGTH = 3;

export interface RepoOwnerGroup {
  owner: string | null;
  repos: RunnerProjectChoice[];
}

export interface RepoPicks {
  similar: RunnerProjectChoice[];
  owners: RepoOwnerGroup[];
}

export function normalizedName(name: string): string {
  return name.toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
}

function namesAlike(a: string, b: string): boolean {
  const left = normalizedName(a);
  const right = normalizedName(b);
  if (Math.min(left.length, right.length) < MIN_SIMILAR_LENGTH) return false;
  return left.includes(right) || right.includes(left);
}

export function isSimilarRepo(trackerProject: string, repo: RunnerProjectChoice): boolean {
  const names = [repo.name, repo.github?.name].filter((name) => name !== undefined);
  return names.some((name) => namesAlike(trackerProject, name));
}

const byNameIgnoringCase = (a: string, b: string) =>
  a.localeCompare(b, undefined, { sensitivity: "base" });

export function repoPicksOf(
  trackerProject: string,
  repos: ReadonlyArray<RunnerProjectChoice>,
): RepoPicks {
  const sorted = repos.toSorted((a, b) => byNameIgnoringCase(a.name, b.name));
  const similar = sorted.filter((repo) => isSimilarRepo(trackerProject, repo));
  const groups = new Map<string, RepoOwnerGroup>();
  for (const repo of sorted) {
    if (similar.includes(repo)) continue;
    const owner = repo.github?.owner ?? null;
    const key = owner?.toLocaleLowerCase() ?? "";
    const group = groups.get(key) ?? { owner, repos: [] };
    group.repos.push(repo);
    groups.set(key, group);
  }
  const owners = [...groups.values()].toSorted((a, b) => {
    if (a.owner === null) return b.owner === null ? 0 : 1;
    if (b.owner === null) return -1;
    return byNameIgnoringCase(a.owner, b.owner);
  });
  return { similar, owners };
}

export function otherUsersOf(
  repo: RunnerProjectChoice,
  self: { connection: string; projectId: string },
): string[] {
  return repo.usedBy
    .filter((user) => user.connection !== self.connection || user.projectId !== self.projectId)
    .map((user) => user.name);
}
