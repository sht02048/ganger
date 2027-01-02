import { toRunId, toTeamRunnerKind } from "@ganger/core";
import type { AdapterRegistry, RunId } from "@ganger/core";
import { getRun, getRunWithRecords, listRunners } from "@ganger/db";
import type { Database } from "@ganger/db";
import { log } from "@ganger/log";
import { z } from "zod";
import { runTeamViewOf, teamBoardReadOf } from "./model.js";
import type { RunTeamView, TeamBoardRead } from "./model.js";

const runId = z.string().min(1).max(200).transform(toRunId);

export const runTeamInput = z.object({ runId });

export const teamBoardInput = z.object({ runId, after: z.int().nonnegative() });

export function loadRunTeam(db: Database, id: RunId, now: Date): RunTeamView | null {
  const found = getRunWithRecords(db, id);
  const status = found?.records.team?.status ?? null;
  if (found === null || status === null) return null;
  return runTeamViewOf(status, found.records.team?.report ?? null, now);
}

export async function readRunTeamBoard(
  { db, registry }: { db: Database; registry: AdapterRegistry },
  input: z.infer<typeof teamBoardInput>,
  now: () => Date,
): Promise<TeamBoardRead> {
  const run = getRun(db, input.runId);
  if (run === null || run.swarm === null || run.state === "queued" || run.startedAt === null) {
    return { kind: "none" };
  }
  const runner = listRunners(db).find(({ id }) => id === run.runnerId);
  if (runner === undefined) return { kind: "unreadable" };
  try {
    const teamRunner = registry.createTeamRunner(toTeamRunnerKind(run.agent), runner.config);
    const board = await teamRunner.readBoard(run.swarm.teamName, input.after);
    return teamBoardReadOf(board, now());
  } catch (error) {
    log().warn("run.team_board_failed", { runId: run.id, error });
    return { kind: "unreadable" };
  }
}
