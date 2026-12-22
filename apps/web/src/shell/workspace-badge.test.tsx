import { describe, expect, it } from "vitest";
import { toWorkspaceId } from "@ganger/db";
import { NO_TODO } from "@ganger/app/shell/model";
import type { ShellData, WorkspaceChoice } from "@ganger/app/shell/model";
import { appMessages } from "../i18n";
import { renderWithMessages } from "../testing/render";
import { WorkspaceSwitcher } from "./app-shell";

const acme = { id: toWorkspaceId("ws-acme"), name: "Acme" };
const shell: ShellData = { workspaces: [acme], runnerIssues: 0, todo: NO_TODO };

function badgeOf(workspace: WorkspaceChoice): string {
  const html = renderWithMessages(
    <WorkspaceSwitcher
      shell={shell}
      workspace={workspace}
      onWorkspaceChange={() => {}}
      onCreateWorkspace={() => {}}
    />,
  );
  const start = html.indexOf('<span aria-hidden="true"');
  return html.slice(start, html.indexOf("</span>", start) + "</span>".length);
}

describe("Workspace 배지(GAN-125 E12)", () => {
  it("전체 보기 배지는 글자 '전'이 아니라 아이콘이다", () => {
    const badge = badgeOf({ kind: "all" });
    expect(badge).toContain("<svg");
    expect(badge).toContain("lucide-layers");
    expect(badge).not.toContain(`>${appMessages.shell.workspace.all.slice(0, 1)}<`);
  });

  it("한 Workspace 배지는 이름 첫 글자다", () => {
    const badge = badgeOf({ kind: "one", workspace: acme });
    expect(badge).toContain(">A<");
    expect(badge).not.toContain("<svg");
  });
});
