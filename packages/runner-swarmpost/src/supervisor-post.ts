import type { TeamEvent, TeamPost } from "@ganger/core";

const SUPERVISOR = "supervisor";
const JOINED = /^joined: (\S+)(?: — ([\s\S]*))?$/u;
const LEFT = /^left: (\S+) \(([a-z_-]+)(?:: ([\s\S]*))?\)$/u;

export function supervisorEventOf(post: Pick<TeamPost, "author" | "body">): TeamEvent | null {
  if (post.author !== SUPERVISOR) return null;
  const body = post.body.trim();
  const joined = JOINED.exec(body);
  if (joined?.[1] !== undefined) {
    return { kind: "joined", agent: joined[1], detail: joined[2]?.trim() ?? "" };
  }
  const left = LEFT.exec(body);
  if (left?.[1] !== undefined && left[2] !== undefined) {
    return { kind: "left", agent: left[1], how: left[2], detail: left[3]?.trim() ?? "" };
  }
  return { kind: "note" };
}
