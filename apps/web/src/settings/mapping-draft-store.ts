import type { BoundProject } from "@ganger/app/settings/model";
import {
  isCompleteDraft,
  mappingDraftKey,
  mappingDraftOf,
  type MappingDraft,
} from "./mapping-draft";

const keptDrafts = new Map<string, MappingDraft>();
const justAdded = new Set<string>();

export function projectDraftKey(connectionId: string, projectId: string): string {
  return JSON.stringify([connectionId, projectId]);
}

export function keptDraftOf(bound: BoundProject): MappingDraft {
  const saved = mappingDraftOf(bound);
  if (bound.mapping !== null) return saved;
  return keptDrafts.get(projectDraftKey(bound.connection.id, bound.project.id)) ?? saved;
}

export function keepDraft(bound: BoundProject, draft: MappingDraft): void {
  const key = projectDraftKey(bound.connection.id, bound.project.id);
  const unchanged = mappingDraftKey(draft) === mappingDraftKey(mappingDraftOf(bound));
  if (bound.mapping !== null || isCompleteDraft(draft) || unchanged) keptDrafts.delete(key);
  else keptDrafts.set(key, draft);
}

export function isUnsavedDraft(bound: BoundProject, draft: MappingDraft): boolean {
  if (bound.mapping === null || isCompleteDraft(draft)) return false;
  return mappingDraftKey(draft) !== mappingDraftKey(mappingDraftOf(bound));
}

export function holdsUnsavedRepos(bound: BoundProject, draft: MappingDraft): boolean {
  if (isCompleteDraft(draft) || draft.repos.length === 0) return false;
  return mappingDraftKey(draft) !== mappingDraftKey(mappingDraftOf(bound));
}

export function markJustAdded(connectionId: string, projectId: string): void {
  justAdded.add(projectDraftKey(connectionId, projectId));
}

export function isJustAdded(connectionId: string, projectId: string): boolean {
  return justAdded.has(projectDraftKey(connectionId, projectId));
}

export function forgetJustAdded(connectionId: string, projectId: string): void {
  justAdded.delete(projectDraftKey(connectionId, projectId));
}

export function forgetKeptDraft(connectionId: string, projectId: string): void {
  keptDrafts.delete(projectDraftKey(connectionId, projectId));
}

export function forgetKeptDrafts(): void {
  keptDrafts.clear();
  justAdded.clear();
}

export interface MappingProgress {
  agent: boolean;
  repo: boolean;
}

export function mappingProgressOf(draft: MappingDraft): MappingProgress {
  return { agent: draft.agent !== null, repo: draft.repos.some((repo) => repo.isDefault) };
}

export function missingOf(progress: MappingProgress): "repo" | "agent" | "both" | null {
  if (progress.agent && progress.repo) return null;
  if (progress.agent) return "repo";
  if (progress.repo) return "agent";
  return "both";
}
