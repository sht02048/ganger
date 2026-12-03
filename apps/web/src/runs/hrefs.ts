import { workspaceSearch } from "../shell/all-view";
import type { AllViewSearch } from "../shell/all-view";

export function runnerRunsHref(ws: string | undefined | AllViewSearch, runnerId: string): string {
  const place = typeof ws === "object" ? ws : { ws };
  const search = new URLSearchParams();
  if (place.ws !== undefined) search.set("ws", place.ws);
  if (place.in !== undefined) search.set("in", place.in);
  search.set("runner", runnerId);
  return `/runs?${search.toString()}`;
}

export function runDetailRunnerHref(
  page: { kind: "found"; run: { workspace: { id: string } } } | { kind: string },
  ws: string | undefined | AllViewSearch,
  runnerId: string,
): string {
  const runWorkspace = "run" in page ? page.run.workspace.id : undefined;
  return runnerRunsHref(
    typeof ws === "object" ? workspaceSearch(ws, runWorkspace) : (runWorkspace ?? ws),
    runnerId,
  );
}
