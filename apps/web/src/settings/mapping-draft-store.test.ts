import { beforeEach, describe, expect, it } from "vitest";
import type { BoundProject } from "@ganger/app/settings/model";
import { withRepoAdded, type MappingDraft } from "./mapping-draft";
import {
  forgetJustAdded,
  forgetKeptDrafts,
  isJustAdded,
  isUnsavedDraft,
  keepDraft,
  keptDraftOf,
  mappingProgressOf,
  markJustAdded,
  missingOf,
} from "./mapping-draft-store";

const unmapped: BoundProject = {
  connection: { id: "c1", name: "Acme" },
  trackerKind: "linear",
  project: { id: "p1", name: "Web" },
  mapping: null,
  inProgressStateId: null,
  mergedStateId: null,
  states: { ok: true, items: [] },
  labels: { ok: true, items: [] },
};
const empty: MappingDraft = { agent: null, model: "", repos: [] };
const agentOnly: MappingDraft = { ...empty, agent: "claude" };

describe("다 고르지 않은 연결 초안 남기기(0239)", () => {
  beforeEach(forgetKeptDrafts);

  it("에이전트만 고른 초안은 편집기를 닫았다 다시 열어도 남는다", () => {
    keepDraft(unmapped, agentOnly);
    expect(keptDraftOf(unmapped)).toEqual(agentOnly);
    expect(keptDraftOf({ ...unmapped, project: { id: "p2", name: "Docs" } })).toEqual(empty);
  });

  it("저장소만 고른 초안도 남는다", () => {
    const repoOnly = withRepoAdded(empty, "web");
    keepDraft(unmapped, repoOnly);
    expect(keptDraftOf(unmapped)).toEqual(repoOnly);
  });

  it("다 골라 저장할 초안, 고친 것이 없는 초안은 남기지 않는다", () => {
    keepDraft(unmapped, agentOnly);
    keepDraft(unmapped, withRepoAdded(agentOnly, "web"));
    expect(keptDraftOf(unmapped)).toEqual(empty);
    keepDraft(unmapped, agentOnly);
    keepDraft(unmapped, empty);
    expect(keptDraftOf(unmapped)).toEqual(empty);
  });

  it("저장된 Mapping 이 있으면 남은 초안보다 저장된 값을 쓴다", () => {
    keepDraft(unmapped, agentOnly);
    const mapped: BoundProject = {
      ...unmapped,
      mapping: {
        agent: "codex",
        model: null,
        repos: [{ id: "web", isDefault: true, labelId: null }],
      },
    };
    expect(keptDraftOf(mapped)).toEqual({
      agent: "codex",
      model: "",
      repos: [{ id: "web", isDefault: true, labelId: null }],
    });
  });

  it("Mapping 이 없으면 다 고르지 않은 초안을 남기므로 저장하지 않은 변경이 아니고, 저장된 Mapping 을 덜 고른 상태로 바꾸면 그렇다", () => {
    expect(isUnsavedDraft(unmapped, agentOnly)).toBe(false);
    expect(isUnsavedDraft(unmapped, withRepoAdded(empty, "web"))).toBe(false);
    const mapped: BoundProject = {
      ...unmapped,
      mapping: {
        agent: "codex",
        model: null,
        repos: [{ id: "web", isDefault: true, labelId: null }],
      },
    };
    expect(isUnsavedDraft(mapped, { agent: "claude", model: "", repos: [] })).toBe(true);
    expect(
      isUnsavedDraft(mapped, {
        agent: "claude",
        model: "",
        repos: [{ id: "web", isDefault: true, labelId: null }],
      }),
    ).toBe(false);
  });

  it("넣은 뒤 처음 연 상세인지 기억하고, 잊으면 다시 아니다", () => {
    markJustAdded("c1", "p1");
    expect(isJustAdded("c1", "p1")).toBe(true);
    expect(isJustAdded("c1", "p2")).toBe(false);
    forgetJustAdded("c1", "p1");
    expect(isJustAdded("c1", "p1")).toBe(false);
  });

  it("진행 줄은 고른 것과 남은 것을 알려 준다", () => {
    expect(missingOf(mappingProgressOf(empty))).toBe("both");
    expect(missingOf(mappingProgressOf(agentOnly))).toBe("repo");
    expect(missingOf(mappingProgressOf(withRepoAdded(empty, "web")))).toBe("agent");
    expect(missingOf(mappingProgressOf(withRepoAdded(agentOnly, "web")))).toBeNull();
  });
});
