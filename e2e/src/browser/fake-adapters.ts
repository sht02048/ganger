import { AdapterRegistry } from "@ganger/core";
import type { TeamBoard, TeamName, TeamPost } from "@ganger/core";
import { FakeTeamRunner, FakeTracker, fakeTeamSituation } from "@ganger/core/testing";
import { SecretBox, parseBootConfig } from "@ganger/db";
import type { RunnerEnrollments } from "@ganger/app/runner-setup/enrollment";
import type { GangerSsh } from "@ganger/app/runner-setup/ganger-ssh";
import type { ThisMac } from "@ganger/app/runner-setup/model";
import { fakeEnrollmentWorld } from "./fake-enrollment.js";
import {
  EXTRA_TEAM_POSTS,
  EXTRA_TRACKER_TICKETS,
  extraTrackerTickets,
  fakeKind,
  fakeTeamKind,
  trackerProject,
  trackerTickets,
} from "./fixtures.js";
import { fakeThisMac } from "./fake-this-mac.js";

class WorkingTeamRunner extends FakeTeamRunner {
  override readBoard(_team: TeamName, after: number): Promise<TeamBoard> {
    const now = new Date();
    const { board } = fakeTeamSituation("working", now);
    const posts = [...board.posts, ...extraTeamPosts(board.posts.length, now)];
    return Promise.resolve({ ...board, posts: posts.filter((post) => post.seq > after) });
  }
}

function extraTeamPosts(from: number, createdAt: Date): TeamPost[] {
  const count = Number(process.env[EXTRA_TEAM_POSTS] ?? 0);
  return Array.from({ length: count }, (_, index) => ({
    seq: from + index + 1,
    room: "#general",
    author: index % 2 === 0 ? "reader" : "web",
    to: ["lead"],
    body: `Progress ${index + 1}. ${"The notes for this lesson are checked against the source. ".repeat(4)}`,
    replyTo: null,
    attachments: [],
    event: null,
    createdAt,
  }));
}

let registry: AdapterRegistry | undefined;
let secretBox: SecretBox | undefined;

export function getAdapterRegistry(): AdapterRegistry {
  if (registry === undefined) {
    const tracker = new FakeTracker(fakeKind);
    for (const ticket of trackerTickets) tracker.addTicket(ticket);
    for (const ticket of extraTrackerTickets(process.env[EXTRA_TRACKER_TICKETS])) {
      tracker.addTicket(ticket);
    }
    tracker.projects.push({
      id: trackerProject,
      name: "Web",
      url: "https://tracker.example.com/projects/web",
    });
    registry = new AdapterRegistry()
      .registerTracker({ kind: fakeKind, create: () => tracker })
      .registerTeamRunner({
        kind: fakeTeamKind,
        create: () => new WorkingTeamRunner(fakeTeamKind),
      });
  }
  return registry;
}

export function getSecretBox(): SecretBox {
  secretBox ??= new SecretBox(parseBootConfig(process.env).encryptionKey);
  return secretBox;
}

export function getThisMac(): ThisMac {
  return fakeThisMac();
}

export function getGangerSsh(): GangerSsh | null {
  return fakeEnrollmentWorld().ssh;
}

export function getRunnerEnrollments(): RunnerEnrollments {
  return fakeEnrollmentWorld().enrollments;
}

export { getGitHubAuth } from "./fake-gh.js";
