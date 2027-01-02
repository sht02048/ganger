import { describe, expect, it } from "vitest";
import type {
  ConnectionProjects,
  TrackerProjectChoice,
  TrackerTeamChoice,
  WorkspaceSettings,
} from "@ganger/app/settings/model";
import { toWorkspaceId } from "@ganger/db";
import settingsJson from "../../messages/ko/settings.json" with { type: "json" };
import { renderWithMessages } from "../testing/render";
import { ProjectCandidates, type AddProjectActions } from "./project-candidates";
import { matchesQuery, teamGroupsOf, teamsFold } from "./project-candidates-model";
import { settingsMessages } from "./messages";

const web = { id: "t-web", name: "Web Platform", key: "WEB" };
const growth = { id: "t-gro", name: "Growth", key: "GRO" };

function project(
  name: string,
  teams: TrackerTeamChoice[],
  owner: TrackerProjectChoice["owner"] = { kind: "free" },
): TrackerProjectChoice {
  return { id: `p-${name}`, name, teams, owner, mappings: 0, queuedRuns: 0 };
}

const acme: ConnectionProjects = {
  connection: { id: "c-acme", name: "Acme" },
  error: null,
  projects: [
    project("Docs", [web]),
    project("Billing", [web, growth]),
    project("Web", [web], { kind: "this" }),
    project("Mobile", [growth], { kind: "other", workspace: { id: "ws-2", name: "Globex" } }),
    project("Loose", []),
  ],
};

describe("넣기 목록 묶기(0239)", () => {
  it("첫 팀(이름순) 아래 이름순으로 묶고, 팀 없는 프로젝트는 맨 아래에 둔다", () => {
    const groups = teamGroupsOf(acme, "");
    expect(groups.map((group) => group.team?.name ?? null)).toEqual([
      "Growth",
      "Web Platform",
      null,
    ]);
    expect(groups[0]?.candidates.map((c) => [c.project.name, c.otherTeams])).toEqual([
      ["Billing", 1],
      ["Mobile", 0],
    ]);
    expect(groups[1]?.candidates.map((c) => c.project.name)).toEqual(["Docs", "Web"]);
  });

  it("찾기는 프로젝트 이름, 팀 이름, 팀 키를 대소문자 없이 본다", () => {
    const billing = project("Billing", [web, growth]);
    expect(matchesQuery(billing, "bill")).toBe(true);
    expect(matchesQuery(billing, "GROWTH")).toBe(true);
    expect(matchesQuery(billing, "gro")).toBe(true);
    expect(matchesQuery(billing, "docs")).toBe(false);
    expect(matchesQuery(billing, "  ")).toBe(true);
    expect(
      teamGroupsOf(acme, "growth").flatMap((g) => g.candidates.map((c) => c.project.name)),
    ).toEqual(["Billing", "Mobile"]);
  });

  it("팀이 넷 이상이면 접고, 찾는 동안은 펼친다", () => {
    const many: ConnectionProjects = {
      ...acme,
      projects: ["A", "B", "C", "D"].map((name) =>
        project(name, [{ id: `t-${name}`, name: `Team ${name}`, key: name }]),
      ),
    };
    expect(teamsFold(teamGroupsOf(many, ""), "")).toBe(true);
    expect(teamsFold(teamGroupsOf(many, "team"), "team")).toBe(false);
    expect(teamsFold(teamGroupsOf(acme, ""), "")).toBe(false);
  });
});

const noopActions: AddProjectActions = { addProject: () => Promise.resolve({ ok: true }) };

function workspaceWith(groups: ConnectionProjects[]): WorkspaceSettings {
  return {
    general: {
      id: toWorkspaceId("ws-1"),
      name: "Acme",
      maxRunMinutes: 60,
      brief: { before: "", after: "" },
      agentProtocol: "",
      swarmLimits: { maxAgents: 4, maxTotal: 8, hours: 4, idleMinutes: 30 },
    },
    trackerProjects: groups,
    bound: [],
    labels: [],
  };
}

function render(
  groups: ConnectionProjects[],
  reading: string[] = [],
  failed: string[] = [],
): string {
  return renderWithMessages(
    <ProjectCandidates
      workspace={workspaceWith(groups)}
      actions={noopActions}
      onAdded={() => {}}
      readOf={(id) =>
        reading.includes(id)
          ? { kind: "reading" }
          : failed.includes(id)
            ? { kind: "failed" }
            : { kind: "read" }
      }
    />,
    settingsMessages,
  );
}

const textOf = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
const p = settingsJson.projects;

describe("넣기 목록 화면(0239)", () => {
  it("실패한 연결은 그 자리에 어느 연결인지, 이유, 다시 시도한 수, 다시 읽기를 보이고 '넣을 프로젝트가 없어요'는 보이지 않는다", () => {
    const failed: ConnectionProjects = {
      connection: { id: "c-ini", name: "Initech" },
      error: "network",
      projects: [],
    };
    const text = textOf(render([acme, failed]));
    expect(text).toContain("Initech 연결에서 프로젝트를 읽지 못했어요");
    expect(text).toContain("Linear에 닿지 않았어요.");
    expect(text).not.toContain("다시 해 주세요");
    expect(text).toContain(p.reread);
    expect(text).not.toContain(p.noneToAdd);
    expect(text).toContain("Docs");
  });

  it("새로 읽기를 부르지 못하면 낡은 목록과 '방금 읽었어요' 대신 그 연결 자리에 실패와 다시 읽기를 보인다", () => {
    const text = textOf(render([acme], [], ["c-acme"]));
    expect(text).toContain("Acme 연결에서 프로젝트를 읽지 못했어요");
    expect(text).toContain(settingsJson.remoteError.unknown);
    expect(text).toContain(p.reread);
    expect(text).not.toContain(p.readNow);
    expect(text).not.toContain("Docs");
  });

  it("넣을 것이 없는 연결에는 그 연결 아래 안내를 보인다", () => {
    const full: ConnectionProjects = {
      ...acme,
      projects: [project("Web", [web], { kind: "this" })],
    };
    const text = textOf(render([full]));
    expect(text).toContain(p.noneToAdd);
    expect(text).toContain(p.createInTracker);
  });

  it("읽는 동안은 낡은 목록 대신 읽는 중이라고 보인다", () => {
    const text = textOf(render([acme], ["c-acme"]));
    expect(text).toContain(p.reading);
    expect(text).not.toContain("Docs");
  });

  it("흐린 항목은 이유를 적고 넣기 버튼이 없다", () => {
    const html = render([acme]);
    const row = (name: string) =>
      html.split("<li").find((chunk) => chunk.includes(`>${name}<`)) ?? "";
    expect(row("Web")).toContain(p.inThis);
    expect(row("Web")).not.toContain("<button");
    expect(row("Mobile")).toContain("Globex Workspace에 있어요");
    expect(row("Mobile")).not.toContain("<button");
    expect(row("Billing")).toContain("+1팀");
    expect(row("Billing")).toContain("<button");
  });

  it("후보 줄의 버튼은 더하기이고 접근성 이름에 프로젝트 이름이 붙는다(F9)", () => {
    const html = render([acme]);
    expect(html).toMatch(/<button[^>]*aria-label="Billing 더하기"[^>]*>(<span[^>]*>)*더하기</);
    expect(html).toMatch(/aria-label="Docs 더하기"/);
  });
});
