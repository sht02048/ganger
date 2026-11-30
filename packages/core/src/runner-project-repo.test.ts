import { describe, expect, it } from "vitest";
import { githubRepoOfRunnerProject } from "./runner-project-repo.js";

describe("러너 저장소 id 에서 GitHub 계정과 저장소 읽기(0239)", () => {
  it("github:owner/repo 모양이면 계정과 저장소를 돌려준다", () => {
    expect(githubRepoOfRunnerProject("github:acme/web")).toEqual({ owner: "acme", name: "web" });
    expect(githubRepoOfRunnerProject("github:Acme-Labs/deep.work_2")).toEqual({
      owner: "Acme-Labs",
      name: "deep.work_2",
    });
  });

  it("다른 모양이면 null 이다", () => {
    for (const id of [
      "acme/web",
      "fake:acme/web",
      "github:acme",
      "github:acme/web/extra",
      "github:/web",
      "github:acme/",
      "gitlab:acme/web",
      "GITHUB:acme/web",
      "",
    ])
      expect(githubRepoOfRunnerProject(id)).toBeNull();
  });
});
