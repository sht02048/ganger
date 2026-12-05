import { ALL_WORKSPACES } from "../dashboard/model";
import type { ChangeNotice } from "./change-stream";

export type ReadPart = "dashboard" | "workspaces" | "runners" | "device" | "notifications";

export type ReadScope = ReadonlySet<ReadPart>;

export const EVERYTHING: ReadScope = new Set<ReadPart>([
  "dashboard",
  "workspaces",
  "runners",
  "device",
  "notifications",
]);
export const NOTHING: ReadScope = new Set<ReadPart>();
export const SERVER_DATA: ReadScope = new Set<ReadPart>([
  "dashboard",
  "workspaces",
  "runners",
  "notifications",
]);
const RUNNERS: ReadScope = new Set<ReadPart>(["runners", "notifications"]);
const RUNNERS_AND_DASHBOARD: ReadScope = new Set<ReadPart>([
  "runners",
  "dashboard",
  "notifications",
]);
const WORKSPACE_LIST: ReadScope = new Set<ReadPart>(["workspaces", "notifications"]);
const WORKSPACE_AND_DASHBOARD: ReadScope = new Set<ReadPart>([
  "workspaces",
  "dashboard",
  "notifications",
]);

export interface ReadView {
  workspaceId: string;
  hasQueuedRuns: boolean;
}

function concernsView(notice: ChangeNotice, view: ReadView): boolean {
  return (
    view.workspaceId === ALL_WORKSPACES ||
    notice.workspaceId === null ||
    notice.workspaceId === view.workspaceId
  );
}

export function readScopeOf(notice: ChangeNotice | null, view: ReadView): ReadScope {
  if (notice === null) return EVERYTHING;
  switch (notice.kind) {
    case "run":
    case "assignment":
      if (notice.part === "log") return NOTHING;
      return concernsView(notice, view) || view.hasQueuedRuns ? RUNNERS_AND_DASHBOARD : RUNNERS;
    case "runner":
      return RUNNERS_AND_DASHBOARD;
    case "workspace":
      return concernsView(notice, view) ? WORKSPACE_AND_DASHBOARD : WORKSPACE_LIST;
    case "settings":
      return SERVER_DATA;
    case "tracker":
      return NOTHING;
    default:
      return EVERYTHING;
  }
}
