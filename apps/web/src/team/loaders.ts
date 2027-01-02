import { getRunTeam, getRunTeamBoard } from "../server/functions";
import type { TeamLoaders } from "./queries";

export const teamLoaders: TeamLoaders = {
  onLoadTeam: (runId) => getRunTeam({ data: { runId } }),
  onLoadBoard: (runId, after) => getRunTeamBoard({ data: { runId, after } }),
};
