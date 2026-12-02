import { describe, expect, it } from "vitest";
import { allViewWorkspace } from "./model.js";

const workspaces = [
  { id: "ws-a", name: "A" },
  { id: "ws-b", name: "B" },
  { id: "ws-c", name: "C" },
];

describe("전체 보기에서 읽을 Workspace(GAN-30)", () => {
  it("주소의 in 을 먼저 쓴다", () => {
    expect(allViewWorkspace(workspaces, "ws-c", "ws-b")?.id).toBe("ws-c");
  });

  it("in 이 없거나 지워진 Workspace 면 기억한 Workspace 를 쓴다", () => {
    expect(allViewWorkspace(workspaces, undefined, "ws-b")?.id).toBe("ws-b");
    expect(allViewWorkspace(workspaces, "ws-gone", "ws-b")?.id).toBe("ws-b");
  });

  it("둘 다 쓸 수 없으면 Workspace 목록 첫 번째를 쓴다", () => {
    expect(allViewWorkspace(workspaces, "ws-gone", "ws-old")?.id).toBe("ws-a");
    expect(allViewWorkspace(workspaces, undefined, undefined)?.id).toBe("ws-a");
  });

  it("Workspace 가 없으면 없다", () => {
    expect(allViewWorkspace([], "ws-a", "ws-b")).toBeUndefined();
  });
});
