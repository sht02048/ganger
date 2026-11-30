import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";
import { OWN_ERRORS_META, followRead } from "./subscription";

function harness() {
  const calls: string[] = [];
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.getQueryCache().subscribe((event) =>
    followRead(
      {
        readSucceeded: () => calls.push("succeeded"),
        readFailed: () => calls.push("failed"),
      },
      event,
    ),
  );
  return { client, calls };
}

describe("query 읽기를 변경 기록 채널에 알리기(GAN-6 A5·A6)", () => {
  it("보이는 query 의 읽기는 어느 길로 시작했든 성공·실패를 알린다", async () => {
    const { client, calls } = harness();
    let fail = false;
    const observer = new QueryObserver(client, {
      queryKey: ["dashboard"],
      queryFn: () => (fail ? Promise.reject(new Error("500")) : Promise.resolve(1)),
    });
    const stop = observer.subscribe(() => {});
    await observer.refetch();
    fail = true;
    await client.invalidateQueries({ queryKey: ["dashboard"] });

    expect(calls).toEqual(["succeeded", "failed"]);
    stop();
  });

  it("보이지 않는 query 의 실패와 손으로 넣은 캐시 값은 읽기로 치지 않는다", async () => {
    const { client, calls } = harness();
    await client
      .fetchQuery({ queryKey: ["hidden"], queryFn: () => Promise.reject(new Error("500")) })
      .catch(() => undefined);
    client.setQueryData(["tickets"], 1);

    expect(calls).toEqual([]);
  });

  it("스스로 오류를 알리는 query(트래커 읽기 등)의 실패는 띠로 올리지 않는다", async () => {
    const { client, calls } = harness();
    const observer = new QueryObserver(client, {
      queryKey: ["tracker-projects-fresh", "conn-1"],
      queryFn: () => Promise.reject(new Error("tracker unreadable")),
      meta: OWN_ERRORS_META,
    });
    const stop = observer.subscribe(() => {});
    await observer.refetch();

    expect(calls).toEqual([]);
    stop();
  });
});
