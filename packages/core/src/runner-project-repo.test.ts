import { describe, expect, it } from "vitest";
import { githubRepoOfRunnerProject, repoNameOfRunnerProject } from "./runner-project-repo.js";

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

describe("러너 저장소 id 에서 카드에 쓸 레포 이름 만들기(GAN-73)", () => {
  it("github:owner/repo 모양이면 계정을 빼고 저장소 이름만 쓴다", () => {
    expect(repoNameOfRunnerProject("github:acme/acme-web", "Acme Web")).toBe("acme-web");
    expect(repoNameOfRunnerProject("github:acme/acme-web", null)).toBe("acme-web");
  });

  it("GitHub 모양이 아니면 표시 이름을 쓰고 표시 이름이 없으면 id 를 그대로 쓴다", () => {
    expect(repoNameOfRunnerProject("orca:repo-1", "acme-gateway")).toBe("acme-gateway");
    expect(repoNameOfRunnerProject("orca:repo-1", null)).toBe("orca:repo-1");
  });
});
