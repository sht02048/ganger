export interface GitHubRepoName {
  owner: string;
  name: string;
}

const GITHUB_PROJECT_ID = /^github:([^/\s]+)\/([^/\s]+)$/u;

export function githubRepoOfRunnerProject(projectId: string): GitHubRepoName | null {
  const match = GITHUB_PROJECT_ID.exec(projectId);
  const owner = match?.[1];
  const name = match?.[2];
  return owner === undefined || name === undefined ? null : { owner, name };
}
