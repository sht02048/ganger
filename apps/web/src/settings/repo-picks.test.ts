import { describe, expect, it } from "vitest";
import type { RunnerProjectChoice } from "@ganger/app/settings/model";
import { isSimilarRepo, otherUsersOf, repoPicksOf } from "./repo-picks";

function repo(id: string, name: string, usedBy: RunnerProjectChoice["usedBy"] = []) {
  const match = /^github:([^/]+)\/(.+)$/u.exec(id);
  return {
    id,
    name,
    github:
      match?.[1] === undefined || match[2] === undefined
        ? null
        : { owner: match[1], name: match[2] },
    runners: ["runner-a"],
    usedBy,
  } satisfies RunnerProjectChoice;
}

const ganger = repo("github:acme-dev/ganger", "factory-orchestrator");
const deepwork = repo("github:Beta-Lab/Deepwork", "Deepwork");
const gateway = repo("github:beta-lab/deepwork-gateway", "deepwork-gateway");
const builder = repo("github:beta-lab/agent-builder", "agent-builder");
const local = repo("acme/local", "local-tools");

describe("저장소 고르기 묶음(0239)", () => {
  it("트래커 프로젝트 이름과 저장소 이름·repo 이름이 비슷하면 맨 위로 올린다", () => {
    expect(isSimilarRepo("Ganger", ganger)).toBe(true);
    expect(isSimilarRepo("Deep Work", deepwork)).toBe(true);
    expect(isSimilarRepo("Deepwork", gateway)).toBe(true);
    expect(isSimilarRepo("Ian 티켓 트래커", deepwork)).toBe(false);
    expect(isSimilarRepo("Go", repo("github:a/go-kit", "go-kit"))).toBe(false);
  });

  it("나머지는 계정·조직별로, 묶음과 묶음 안을 대소문자 없이 묶고 이름순으로, 계정을 모르는 저장소는 맨 아래에 둔다", () => {
    const picks = repoPicksOf("Ganger", [local, gateway, ganger, builder, deepwork]);
    expect(picks.similar.map((r) => r.name)).toEqual(["factory-orchestrator"]);
    expect(picks.owners.map((g) => [g.owner, g.repos.map((r) => r.name)])).toEqual([
      ["beta-lab", ["agent-builder", "Deepwork", "deepwork-gateway"]],
      [null, ["local-tools"]],
    ]);
  });

  it("이 트래커 프로젝트 말고 이 저장소를 쓰는 트래커 프로젝트를 알려 준다", () => {
    const used = repo("github:beta-lab/deepwork", "Deepwork", [
      { connection: "c1", projectId: "p1", name: "Ian 티켓 트래커" },
      { connection: "c1", projectId: "p2", name: "Self" },
    ]);
    expect(otherUsersOf(used, { connection: "c1", projectId: "p2" })).toEqual(["Ian 티켓 트래커"]);
  });
});
