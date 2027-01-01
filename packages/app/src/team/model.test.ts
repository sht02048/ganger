import { fakeTeamSituation } from "@ganger/core/testing";
import { describe, expect, it } from "vitest";
import { postsIn, recipientsOf, teamBoardReadOf, teamLinksOf, teamMomentsOf } from "./model.js";
import type { BoardPostView, TeamBoardView } from "./model.js";

const now = new Date("2026-12-01T03:00:00.000Z");
const at = (minutesAgo: number) => new Date(now.getTime() - minutesAgo * 60_000).toISOString();

function post(seq: number, over: Partial<BoardPostView> = {}): BoardPostView {
  return {
    seq,
    room: "#general",
    author: "lead",
    to: [],
    body: "",
    replyTo: null,
    attachments: [],
    event: null,
    createdAt: at(60 - seq),
    ...over,
  };
}

const board = (posts: BoardPostView[]): TeamBoardView => ({
  posts,
  rooms: [
    { name: "#general", kind: "channel", members: ["lead", "reader", "web"] },
    { name: "dm:lead+reader", kind: "dm", members: ["lead", "reader"] },
  ],
  lastSeq: posts.at(-1)?.seq ?? 0,
  readAt: now.toISOString(),
});
const agents = [{ name: "lead" }, { name: "reader" }, { name: "web" }];

describe("게시판 글 고르기(MIN-264)", () => {
  it("DM과 그룹은 방 사람 모두가 받고, 채널은 부른 사람만 받는다", () => {
    const { rooms } = board([]);
    expect(recipientsOf(post(1, { room: "dm:lead+reader" }), rooms)).toEqual(["reader"]);
    expect(recipientsOf(post(1, { to: ["web", "lead"] }), rooms)).toEqual(["web"]);
    expect(recipientsOf(post(1), rooms)).toEqual([]);
    expect(recipientsOf(post(1, { room: "#unknown", to: ["web"] }), rooms)).toEqual(["web"]);
  });

  it("에이전트로 고르면 쓴 글과 받은 글만, 방으로 고르면 그 방의 글만 남는다", () => {
    const shown = board([
      post(1),
      post(2, { room: "dm:lead+reader" }),
      post(3, { author: "web", to: ["lead"] }),
      post(4, { author: "reader" }),
    ]);
    const seqs = (filter: Parameters<typeof postsIn>[1]) =>
      postsIn(shown, filter).map(({ seq }) => seq);
    expect(seqs({ kind: "all" })).toEqual([1, 2, 3, 4]);
    expect(seqs({ kind: "agent", agent: "reader" })).toEqual([2, 4]);
    expect(seqs({ kind: "room", room: "#general" })).toEqual([1, 3, 4]);
  });
});

describe("스웜 지도(MIN-264)", () => {
  it("방향과 상관없이 두 에이전트가 주고받은 글을 세고 최근 10분을 가린다", () => {
    const links = teamLinksOf(
      board([
        post(1, { to: ["reader"] }),
        post(2, { author: "reader", to: ["lead"] }),
        post(3, { author: "web", to: ["lead"], createdAt: at(5) }),
        post(4, { author: "supervisor", to: ["lead"] }),
        post(5, { to: ["left-long-ago"] }),
      ]),
      agents,
    );
    expect(links).toEqual([
      { between: ["lead", "reader"], count: 2, recent: false },
      { between: ["lead", "web"], count: 1, recent: true },
    ]);
  });
});

describe("지나온 일(MIN-264)", () => {
  it("잇달아 들어온 에이전트는 한 줄로 모으고 나간 까닭을 남긴다", () => {
    const moments = teamMomentsOf([
      post(1, { event: { kind: "joined", agent: "reader", detail: "" } }),
      post(2),
      post(3, { event: { kind: "joined", agent: "web", detail: "" } }),
      post(4, { event: { kind: "left", agent: "web", how: "dead", detail: "exit code 1" } }),
      post(5, { room: "#review", event: { kind: "joined", agent: "lead", detail: "" } }),
      post(40, { event: { kind: "joined", agent: "writer", detail: "" } }),
    ]);
    expect(
      moments.map(({ seq, kind, agents: who, how, detail }) => [seq, kind, who, how, detail]),
    ).toEqual([
      [1, "joined", ["reader", "web"], "", ""],
      [4, "left", ["web"], "dead", "exit code 1"],
      [40, "joined", ["writer"], "", ""],
    ]);
  });

  it("가짜 팀의 죽음도 지나온 일에 나온다", () => {
    const read = teamBoardReadOf(fakeTeamSituation("dead", now).board, now);
    if (read.kind !== "read") throw new Error("not read");
    expect(teamMomentsOf(read.posts).at(-1)).toMatchObject({ kind: "left", agents: ["web"] });
  });
});
