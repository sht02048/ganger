import { useEffect } from "react";
import { ALL_WORKSPACES, allViewWorkspace } from "@ganger/app/shell/model";
import type { WorkspaceSummary } from "@ganger/app/shell/model";

export type AllViewScreen = "tickets" | "runs" | "stats";

export interface AllViewSearch {
  ws?: string | undefined;
  in?: string | undefined;
}

function storageKey(screen: AllViewScreen): string {
  return `ganger.allView.${screen}`;
}

export function rememberedWorkspace(screen: AllViewScreen): string | undefined {
  try {
    return globalThis.localStorage?.getItem(storageKey(screen)) ?? undefined;
  } catch {
    return undefined;
  }
}

function rememberWorkspace(screen: AllViewScreen, workspaceId: string): void {
  try {
    globalThis.localStorage?.setItem(storageKey(screen), workspaceId);
  } catch {
    return;
  }
}

export function isAllView(search: AllViewSearch): boolean {
  return search.ws === ALL_WORKSPACES;
}

export function shownWorkspaceId(
  workspaces: ReadonlyArray<WorkspaceSummary>,
  search: AllViewSearch,
): string | undefined {
  if (!isAllView(search)) return search.ws;
  return allViewWorkspace(workspaces, search.in)?.id ?? search.ws;
}

export function workspaceSearch(search: AllViewSearch, workspaceId?: string): AllViewSearch {
  if (!isAllView(search)) return { ws: workspaceId ?? search.ws };
  const shown = workspaceId ?? search.in;
  return shown === undefined ? { ws: ALL_WORKSPACES } : { ws: ALL_WORKSPACES, in: shown };
}

export function workspaceQuery(search: AllViewSearch): string {
  const params = new URLSearchParams();
  if (search.ws !== undefined) params.set("ws", search.ws);
  if (search.in !== undefined) params.set("in", search.in);
  const query = params.toString();
  return query === "" ? "" : `?${query}`;
}

export function allViewRedirect(
  screen: AllViewScreen,
  search: AllViewSearch,
  workspaces: ReadonlyArray<WorkspaceSummary> | undefined,
): string | null {
  if (!isAllView(search) || typeof window === "undefined") return null;
  const remembered = rememberedWorkspace(screen);
  if (workspaces === undefined) {
    return search.in === undefined && remembered !== undefined ? remembered : null;
  }
  const target = allViewWorkspace(workspaces, search.in, remembered);
  return target === undefined || target.id === search.in ? null : target.id;
}

export function useAllViewWorkspace(
  screen: AllViewScreen,
  search: AllViewSearch,
  workspaces: ReadonlyArray<WorkspaceSummary>,
  replaceIn: (workspaceId: string) => void,
): void {
  const target = allViewRedirect(screen, search, workspaces);
  const shown =
    isAllView(search) && search.in !== undefined
      ? workspaces.find((w) => w.id === search.in)?.id
      : undefined;
  useEffect(() => {
    if (target !== null) {
      replaceIn(target);
      return;
    }
    if (shown !== undefined) rememberWorkspace(screen, shown);
  }, [target, shown, screen, replaceIn]);
}
