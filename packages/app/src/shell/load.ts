import { summarizeRunOutcome } from "@ganger/core";
import { listRunners, listRunsWithRecords, listWorkspaces } from "@ganger/db";
import type { Database, RunRecords, StoredRun } from "@ganger/db";
import { pendingInput } from "../home/load.js";
import { ticketTodos, todoTicketOf } from "../home/model.js";
import { todoClearedOf } from "../todo-cleared.js";
import type { TodoCandidate } from "../home/model.js";
import type { ShellData, TodoCounts } from "./model.js";
import { runnerIssueCause } from "./model.js";

export function loadShell(db: Database): ShellData {
  const workspaces = listWorkspaces(db).map((w) => ({ id: w.id, name: w.name }));
  return {
    workspaces,
    runnerIssues: listRunners(db).filter((runner) => runnerIssueCause(runner) !== null).length,
    todo: countTodos(
      db,
      listRunsWithRecords(db),
      workspaces.map((w) => w.id),
    ),
  };
}

function countTodos(
  db: Database,
  runs: ReadonlyArray<{ run: StoredRun; records: RunRecords }>,
  workspaceIds: ReadonlyArray<string>,
): TodoCounts {
  const candidates = runs.map(({ run, records }) => ({
    ticket: todoTicketOf(run.ticket),
    run: todoCandidateOf(db, run, records),
  }));
  const byWorkspace = new Map<string, typeof candidates>(workspaceIds.map((id) => [id, []]));
  runs.forEach(({ run }, index) => {
    const candidate = candidates[index];
    if (candidate !== undefined) byWorkspace.get(run.workspaceId)?.push(candidate);
  });
  return {
    all: ticketTodos(candidates).length,
    byWorkspace: Object.fromEntries(
      [...byWorkspace].map(([id, workspaceRuns]) => [id, ticketTodos(workspaceRuns).length]),
    ),
  };
}

function todoCandidateOf(db: Database, run: StoredRun, records: RunRecords): TodoCandidate {
  switch (run.state) {
    case "ended":
      return {
        id: run.id,
        state: run.state,
        summary: summarizeRunOutcome(run).outcome,
        todoCleared: todoClearedOf(run, records),
      };
    case "waiting-for-input":
      return { id: run.id, state: run.state, input: pendingInput(db, run.id) };
    case "queued":
    case "running":
    case "paused":
    case "disconnected":
      return { id: run.id, state: run.state };
  }
}
