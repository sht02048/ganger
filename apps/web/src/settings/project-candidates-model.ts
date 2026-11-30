import type {
  ConnectionProjects,
  TrackerProjectChoice,
  TrackerTeamChoice,
} from "@ganger/app/settings/model";

export const OPEN_TEAM_LIMIT = 3;

export interface CandidateView {
  project: TrackerProjectChoice;
  otherTeams: number;
}

export interface TeamGroup {
  team: TrackerTeamChoice | null;
  candidates: CandidateView[];
}

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);

export function firstTeamOf(project: TrackerProjectChoice): TrackerTeamChoice | null {
  return (project.teams ?? []).toSorted(byName)[0] ?? null;
}

export function matchesQuery(project: TrackerProjectChoice, query: string): boolean {
  const needle = query.trim().toLocaleLowerCase();
  if (needle === "") return true;
  const names = [project.name, ...(project.teams ?? []).flatMap((team) => [team.name, team.key])];
  return names.some((name) => name.toLocaleLowerCase().includes(needle));
}

export function teamGroupsOf(group: ConnectionProjects, query: string): TeamGroup[] {
  const groups = new Map<string, TeamGroup>();
  for (const project of group.projects.toSorted(byName)) {
    if (!matchesQuery(project, query)) continue;
    const team = firstTeamOf(project);
    const key = team?.id ?? "";
    const entry = groups.get(key) ?? { team, candidates: [] };
    entry.candidates.push({ project, otherTeams: Math.max(0, (project.teams ?? []).length - 1) });
    groups.set(key, entry);
  }
  return [...groups.values()].toSorted((a, b) => {
    if (a.team === null) return b.team === null ? 0 : 1;
    if (b.team === null) return -1;
    return byName(a.team, b.team);
  });
}

export function hasAddable(group: ConnectionProjects): boolean {
  return group.projects.some((project) => project.owner.kind === "free");
}

export function teamsFold(groups: ReadonlyArray<TeamGroup>, query: string): boolean {
  return (
    query.trim() === "" && groups.filter((group) => group.team !== null).length > OPEN_TEAM_LIMIT
  );
}
