import { toPullRequestId, toRepoRef } from "@ganger/core";
import type { PullRequestId, RepoRef, RunnerProjectId } from "@ganger/core";

const PROJECT = /^github:([A-Za-z0-9][A-Za-z0-9-]*)\/([A-Za-z0-9._-]+)$/;
const REPO = /^([a-z0-9][a-z0-9-]*)\/([a-z0-9._-]+)$/;

export function normalizeRepo(nameWithOwner: string): RepoRef {
  return toRepoRef(nameWithOwner.toLowerCase());
}

export function repoOfProject(project: RunnerProjectId): RepoRef | null {
  const match = PROJECT.exec(project);
  if (match === null) return null;
  const [, owner, name] = match;
  if (owner === undefined || name === undefined) return null;
  return normalizeRepo(`${owner}/${name}`);
}

const PULL_REQUEST_URL =
  /^https:\/\/github\.com\/([a-z0-9][a-z0-9-]*\/[a-z0-9._-]+)\/pull\/([1-9]\d*)(?:[/?#].*)?$/i;

export function pullRequestOfUrl(url: string): { repo: RepoRef; id: PullRequestId } | null {
  const [, nameWithOwner, number] = PULL_REQUEST_URL.exec(url.trim()) ?? [];
  if (nameWithOwner === undefined || number === undefined) return null;
  return { repo: normalizeRepo(nameWithOwner), id: toPullRequestId(number) };
}

export function splitRepo(repo: RepoRef): { owner: string; name: string } | null {
  const match = REPO.exec(repo);
  if (match === null) return null;
  const [, owner, name] = match;
  if (owner === undefined || name === undefined) return null;
  return { owner, name };
}
