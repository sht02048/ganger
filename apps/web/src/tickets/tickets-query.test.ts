import { describe, expect, it } from "vitest";
import type { TrackerTicketsData } from "@ganger/app/tickets/model";
import { DB_STALE_TIME_MS, createQueryClient } from "../query/query-client";
import {
  TRACKER_REFRESH_POLL_MS,
  TRACKER_STALE_TIME_MS,
  finishedTicketsQuery,
  pollWhileRefreshing,
  shareTrackerLabels,
  trackerLabelsKey,
  trackerStaleTime,
} from "./tickets-query";

function trackerData(errors: TrackerTicketsData["errors"], refreshing = false): TrackerTicketsData {
  return {
    workspace: { kind: "none" },
    tickets: [],
    childProgress: {},
    labels: [],
    errors,
    truncated: [],
    readAt: "2026-12-24T03:00:00.000Z",
    refreshing,
  };
}

describe("트래커 티켓 query 의 staleTime(0127, C3)", () => {
  it("읽은 결과는 5분 동안 신선하다", () => {
    expect(trackerStaleTime(trackerData([]))).toBe(TRACKER_STALE_TIME_MS);
    expect(trackerStaleTime(undefined)).toBe(TRACKER_STALE_TIME_MS);
  });

  it("읽지 못한 트래커 프로젝트가 있으면 DB 데이터처럼 30초 뒤 낡아, 그 뒤 다시 열면 다시 읽고 창 포커스마다 트래커를 두드리지 않는다", () => {
    expect(trackerStaleTime(trackerData([{ trackerProject: "Web", reason: "rate-limited" }]))).toBe(
      DB_STALE_TIME_MS,
    );
  });
});

describe("지난 트래커 목록을 뒤에서 새로 읽는 동안(GAN-171)", () => {
  it("새로 읽는 중일 때만 짧은 간격으로 다시 묻는다", () => {
    const poll = (data: TrackerTicketsData | undefined) => pollWhileRefreshing({ state: { data } });
    expect(poll(trackerData([], true))).toBe(TRACKER_REFRESH_POLL_MS);
    expect(poll(trackerData([]))).toBe(false);
    expect(poll(undefined)).toBe(false);
  });

  it("지난 라벨로 Settings 와 함께 쓰는 라벨을 덮지 않는다", () => {
    const queryClient = createQueryClient();
    const key = trackerLabelsKey("conn-acme", "tp-web");
    const withLabel = (name: string, past: boolean): TrackerTicketsData => ({
      ...trackerData([]),
      labels: [
        {
          connection: "conn-acme",
          projectId: "tp-web",
          labels: { ok: true, items: [{ id: name, name }] },
          past,
        },
      ],
    });
    shareTrackerLabels(queryClient, withLabel("new", false));
    shareTrackerLabels(queryClient, withLabel("past", true));
    expect(queryClient.getQueryData(key)).toEqual({
      ok: true,
      items: [{ id: "new", name: "new" }],
    });
  });
});

it("트래커 프로젝트가 바뀌면 더 읽은 오래된 티켓을 새로 시작한다(GAN-172)", () => {
  const docs = { connection: "linear", projectId: "docs" };
  const web = { connection: "linear", projectId: "web" };
  const key = (projects: (typeof docs)[]) => finishedTicketsQuery("ws", projects).queryKey;
  expect(key([docs, web])).toEqual(key([web, docs]));
  expect(key([docs])).not.toEqual(key([docs, web]));
});
