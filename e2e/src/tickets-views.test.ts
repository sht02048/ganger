import { toTicketKey, toTrackerStateId } from "@ganger/core";
import { assignRun, listRuns } from "@ganger/db";
import { describe, expect, it } from "vitest";
import shellJson from "../../apps/web/messages/ko/shell.json" with { type: "json" };
import tickets from "../../apps/web/messages/ko/tickets.json" with { type: "json" };
import { connection, workspaceId } from "./browser/fixtures.js";
import {
  runnerId,
  agent,
  opsWorkspace,
  opsProject,
  opsRepo,
  db,
  page,
  tracker,
  endCanceled,
  fill,
  focused,
  hydrated,
  setUpTickets,
} from "./tickets-world.js";

setUpTickets();

describe("Tickets 상위 이슈 보기(브라우저, 0171)", () => {
  const parentKey = "ACME-500";
  const childKeys = ["ACME-501", "ACME-502"].map((key) => toTicketKey(key));

  async function reread(): Promise<void> {
    await page.getByRole("button", { name: tickets.reread.action }).click();
    await page.getByRole("button", { name: tickets.reread.action }).waitFor();
    await page.waitForLoadState("networkidle");
  }

  function setParent(hasParent: boolean): void {
    for (const key of childKeys) {
      const child = tracker.tickets.get(key);
      if (child === undefined) throw new Error(`no ${key}`);
      const { ancestors: _previous, ...plain } = child;
      tracker.tickets.set(
        key,
        hasParent
          ? {
              ...plain,
              ancestors: [
                {
                  id: "issue-500",
                  key: toTicketKey(parentKey),
                  title: "Ticket number 500",
                  url: "https://tracker.example.com/ACME-500",
                  state: { name: "Todo", category: "unstarted" },
                },
              ],
            }
          : plain,
      );
    }
  }

  it("보기를 바꿔도 거르기와 찾는 말이 남고, 펼치기 버튼과 좁은 화면의 런 줄이 동작한다", async () => {
    setParent(true);
    try {
      await page.goto(`/tickets?ws=${workspaceId}&f=assignable`);
      await hydrated(page);
      await reread();
      const list = page.getByRole("list", { name: tickets.listLabel });
      const child = list.getByRole("button", { name: "ACME-501 Ticket number 501" });
      await child.waitFor();

      const scroller = page.locator("[data-more-below]");
      await scroller.evaluate((el) => el.scrollTo({ top: 52 * 54 }));
      await list.getByRole("button", { name: "ACME-55 Ticket number 55", exact: true }).click();
      await scroller.evaluate((el) => el.scrollTo({ top: 0 }));
      await expect.poll(() => scroller.evaluate((el) => el.scrollTop)).toBe(0);
      await list
        .getByRole("button", { name: fill(tickets.group.collapse, { key: parentKey }) })
        .click();
      await child.waitFor({ state: "detached" });
      expect(await scroller.evaluate((el) => el.scrollTop)).toBe(0);
      await list
        .getByRole("button", { name: fill(tickets.group.expand, { key: parentKey }) })
        .click();
      await child.waitFor();

      await child.click();
      await list
        .getByRole("button", { name: fill(tickets.group.collapse, { key: parentKey }) })
        .click();
      await child.waitFor({ state: "detached" });
      await list.getByRole("button", { name: "ACME-1 Ticket number 1", exact: true }).focus();
      await page.keyboard.press("ArrowDown");
      await expect.poll(focused).toBe("Ticket number 2");
      await list
        .getByRole("button", { name: fill(tickets.group.expand, { key: parentKey }) })
        .click();
      await child.waitFor();

      const search = page.getByRole("searchbox", { name: tickets.search.label });
      await search.fill("number 501");
      await child.waitFor();
      await list
        .getByRole("button", { name: fill(tickets.group.collapse, { key: parentKey }) })
        .click();
      await child.waitFor({ state: "detached" });
      await list
        .getByRole("button", { name: fill(tickets.group.expand, { key: parentKey }) })
        .click();
      await child.waitFor();
      await page.getByRole("button", { name: tickets.view.flat }).click();
      await expect.poll(() => new URL(page.url()).searchParams.get("view")).toBe("flat");
      expect(new URL(page.url()).searchParams.get("f")).toBe("assignable");
      expect(await search.inputValue()).toBe("number 501");
      await list.getByText(`↳ ${parentKey} Ticket number 500`).first().waitFor();

      await page.getByRole("button", { name: tickets.view.grouped }).click();
      await expect.poll(() => new URL(page.url()).searchParams.has("view")).toBe(false);
      expect(await search.inputValue()).toBe("number 501");

      const row = list.getByRole("listitem").filter({ hasText: "ACME-501" });
      await expect.poll(() => row.locator("[data-run-cell]").isVisible()).toBe(true);
      await page.setViewportSize({ width: 420, height: 720 });
      await expect.poll(() => row.locator("[data-run-cell]").isVisible()).toBe(false);
      await expect.poll(() => row.locator("[data-run-below]").isVisible()).toBe(true);
      await page.setViewportSize({ width: 1280, height: 720 });
    } finally {
      setParent(false);
      await reread();
    }
  });

  it("펼치고 접으면 움직이고, 도중에 다시 누르면 되돌아가며 선택 줄을 지킨다(0175)", async () => {
    setParent(true);
    try {
      await page.goto(`/tickets?ws=${workspaceId}&f=assignable`);
      await hydrated(page);
      await reread();
      const list = page.getByRole("list", { name: tickets.listLabel });
      const child = list.getByRole("button", { name: "ACME-501 Ticket number 501" });
      await child.waitFor();
      const moving = page.locator("[data-issue-group-moving]");
      expect(await moving.count()).toBe(0);

      await child.click();
      await expect.poll(() => child.getAttribute("aria-current")).toBe("true");
      const toggle = list
        .getByRole("listitem")
        .filter({ hasText: parentKey })
        .locator("button[aria-expanded]");
      expect(await toggle.getAttribute("aria-expanded")).toBe("true");

      const seen = await toggle.evaluate(async (button) => {
        const body = () => document.querySelector("[data-issue-group-moving]");
        const heightTransitions = (element: Element | null) =>
          element
            ?.getAnimations()
            .filter(
              (animation) =>
                animation instanceof CSSTransition &&
                animation.transitionProperty === "grid-template-rows",
            ) ?? [];
        const clipHeight = (element: Element | null) =>
          element?.firstElementChild?.getBoundingClientRect().height ?? 0;
        if (!(button instanceof HTMLElement)) throw new Error("no button");
        const fullHeight = clipHeight(document.querySelector("[data-issue-group-body]"));
        button.click();
        await Promise.resolve();
        const closingBody = body();
        const closingTransitions = heightTransitions(closingBody);
        const closing = {
          phase: closingBody?.getAttribute("data-issue-group-moving"),
          expanded: button.getAttribute("aria-expanded"),
          transitions: closingTransitions.length,
        };
        for (const transition of closingTransitions) {
          transition.pause();
          transition.currentTime = 40;
        }
        const heightAtTurn = clipHeight(closingBody);
        button.click();
        await Promise.resolve();
        const openingBody = body();
        const openingTransitions = heightTransitions(openingBody);
        const heightAfterTurn = clipHeight(openingBody);
        return {
          closing,
          opening: {
            phase: openingBody?.getAttribute("data-issue-group-moving"),
            expanded: button.getAttribute("aria-expanded"),
            transitions: openingTransitions.length,
            sameBody: openingBody === closingBody,
          },
          turnedInPlace:
            heightAtTurn > 0 &&
            heightAtTurn < fullHeight &&
            Math.abs(heightAfterTurn - heightAtTurn) < 1,
        };
      });
      expect(seen.closing).toEqual({ phase: "closing", expanded: "false", transitions: 1 });
      expect(seen.opening).toEqual({
        phase: "opening",
        expanded: "true",
        transitions: 1,
        sameBody: true,
      });
      expect(seen.turnedInPlace).toBe(true);
      await expect.poll(() => moving.count()).toBe(0);
      await child.waitFor();
      expect(await child.getAttribute("aria-current")).toBe("true");

      await toggle.press("Enter");
      await expect.poll(() => toggle.getAttribute("aria-expanded")).toBe("false");
      await child.waitFor({ state: "detached" });
      await expect.poll(() => moving.count()).toBe(0);
      await toggle.press("Enter");
      await child.waitFor();
      await expect.poll(() => moving.count()).toBe(0);
      expect(await child.getAttribute("aria-current")).toBe("true");
      await expect.poll(() => child.isVisible()).toBe(true);

      await page.getByRole("searchbox", { name: tickets.search.label }).fill("number 501");
      await child.waitFor();
      expect(await moving.count()).toBe(0);
      await page.getByRole("searchbox", { name: tickets.search.label }).fill("");
      await child.waitFor();
      await expect.poll(() => toggle.getAttribute("aria-expanded")).toBe("true");

      const narrowedMidMotion = await toggle.evaluate(async (button) => {
        const search = document.querySelector('input[type="search"]');
        if (!(button instanceof HTMLElement) || !(search instanceof HTMLInputElement))
          throw new Error("no controls");
        const movingCount = () => document.querySelectorAll("[data-issue-group-moving]").length;
        button.click();
        await Promise.resolve();
        const beforeNarrowing = movingCount();
        Reflect.set(HTMLInputElement.prototype, "value", "number 501", search);
        search.dispatchEvent(new Event("input", { bubbles: true }));
        await Promise.resolve();
        const afterNarrowing = movingCount();
        await new Promise((resolve) => setTimeout(resolve, 500));
        return { beforeNarrowing, afterNarrowing, afterTimers: movingCount() };
      });
      expect(narrowedMidMotion).toEqual({ beforeNarrowing: 1, afterNarrowing: 0, afterTimers: 0 });
      await child.waitFor();
      await page.getByRole("searchbox", { name: tickets.search.label }).fill("");
      await child.waitFor();
      await expect.poll(() => toggle.getAttribute("aria-expanded")).toBe("true");

      await page.emulateMedia({ reducedMotion: "reduce" });
      const reduced = await toggle.evaluate(async (button) => {
        if (!(button instanceof HTMLElement)) throw new Error("no button");
        button.click();
        await Promise.resolve();
        return {
          moving: document.querySelectorAll("[data-issue-group-moving]").length,
          expanded: button.getAttribute("aria-expanded"),
        };
      });
      expect(reduced).toEqual({ moving: 0, expanded: "false" });
      await child.waitFor({ state: "detached" });
    } finally {
      await page.emulateMedia({ reducedMotion: "no-preference" });
      setParent(false);
      await reread();
    }
  });

  it("선행 티켓이 취소된 하위 티켓은 체크되지 않은 채 남아 할당되지 않는다(0176)", async () => {
    const blockedKey = toTicketKey("ACME-801");
    const freeKey = toTicketKey("ACME-802");
    const originals = [blockedKey, freeKey].map((key) => {
      const original = tracker.tickets.get(key);
      if (original === undefined) throw new Error(`no ${key}`);
      tracker.tickets.set(key, {
        ...original,
        ancestors: [
          {
            id: "issue-800",
            key: toTicketKey("ACME-800"),
            title: "Ticket number 800",
            url: "https://tracker.example.com/ACME-800",
            state: { name: "Todo", category: "unstarted" },
          },
        ],
      });
      return { key, original };
    });
    tracker.relations.set(blockedKey, {
      priority: "none",
      blockers: [
        {
          key: toTicketKey("ACME-700"),
          title: "Ticket number 700",
          state: { id: toTrackerStateId("canceled"), name: "Canceled", category: "canceled" },
        },
      ],
    });
    try {
      await page.goto(`/tickets?ws=${workspaceId}`);
      await hydrated(page);
      await reread();
      const list = page.getByRole("list", { name: tickets.listLabel });
      await list.getByRole("button", { name: "하위 2개 할당, ACME-800" }).click();

      const dialog = page.getByRole("dialog", { name: tickets.bulkAssign.title });
      await dialog.getByText("ACME-700 · Canceled").waitFor();
      const choices = dialog.getByRole("group", { name: tickets.bulkAssign.listLabel });
      await expect.poll(() => choices.getByRole("checkbox", { checked: true }).count()).toBe(1);
      await dialog.getByRole("button", { name: "1개 할당하기" }).click();

      await dialog.waitFor({ state: "hidden" });
      expect(listRuns(db, { ticket: { connection, key: blockedKey } })).toEqual([]);
      expect(
        listRuns(db, { ticket: { connection, key: freeKey } }).map((run) => run.state),
      ).toEqual(["queued"]);
    } finally {
      tracker.relations.delete(blockedKey);
      for (const run of listRuns(db, { ticket: { connection, key: freeKey } })) {
        if (run.state !== "ended") endCanceled(run.id, new Date());
      }
      for (const { key, original } of originals) tracker.tickets.set(key, original);
      await page.goto(`/tickets?ws=${workspaceId}`);
      await hydrated(page);
      await reread();
    }
  });

  it("관계도에서 앞 티켓 체크를 풀면 뒤 티켓 상자가 빨간 테두리가 된다(0182)", async () => {
    const firstKey = toTicketKey("ACME-811");
    const nextKey = toTicketKey("ACME-812");
    const originals = [firstKey, nextKey].map((key) => {
      const original = tracker.tickets.get(key);
      if (original === undefined) throw new Error(`no ${key}`);
      tracker.tickets.set(key, {
        ...original,
        ancestors: [
          {
            id: "issue-810",
            key: toTicketKey("ACME-810"),
            title: "Ticket number 810",
            url: "https://tracker.example.com/ACME-810",
            state: { name: "Todo", category: "unstarted" },
          },
        ],
      });
      return { key, original };
    });
    tracker.relations.set(nextKey, {
      priority: "none",
      blockers: [
        {
          key: firstKey,
          title: "Ticket number 811",
          state: { id: toTrackerStateId("todo"), name: "Todo", category: "unstarted" },
        },
      ],
    });
    try {
      await page.goto(`/tickets?ws=${workspaceId}`);
      await hydrated(page);
      await reread();
      const list = page.getByRole("list", { name: tickets.listLabel });
      await list.getByRole("button", { name: "하위 2개 할당, ACME-810" }).click();

      const dialog = page.getByRole("dialog", { name: tickets.bulkAssign.title });
      const choices = dialog.getByRole("group", { name: tickets.bulkAssign.listLabel });
      const nextNode = choices.locator("[data-graph-node]").filter({ hasText: "ACME-812" });
      await nextNode.waitFor();
      expect(await nextNode.getAttribute("data-tone")).toBe("default");

      await choices.getByRole("checkbox", { name: /ACME-811/ }).click();

      await expect.poll(() => nextNode.getAttribute("data-tone")).toBe("problem");
      expect(await nextNode.getByRole("checkbox").getAttribute("aria-checked")).toBe("true");
      await dialog.getByText(tickets.bulkAssign.legend).waitFor();
      await dialog.getByRole("button", { name: tickets.bulkAssign.close }).click();
      await dialog.waitFor({ state: "hidden" });
    } finally {
      tracker.relations.delete(nextKey);
      for (const { key, original } of originals) tracker.tickets.set(key, original);
      await page.goto(`/tickets?ws=${workspaceId}`);
      await hydrated(page);
      await reread();
    }
  });
});

describe("Tickets 전체 보기의 Workspace 탭(브라우저, GAN-30)", () => {
  const tabs = () => page.getByRole("tablist", { name: shellJson.workspace.pick });
  const list = () => page.getByRole("list", { name: tickets.listLabel });
  const inParam = () => new URL(page.url()).searchParams.get("in");
  const switcherAll = () =>
    page.getByRole("button", {
      name: fill(shellJson.workspace.switch, { workspace: shellJson.workspace.all }),
    });
  const acmeRow = () => list().getByRole("button", { name: "ACME-1 Ticket number 1", exact: true });
  const opsRow = () => list().getByRole("button", { name: "OPS-1 Ops ticket 1", exact: true });

  async function openAll(path = "/tickets?ws=all"): Promise<void> {
    await page.goto(path);
    await hydrated(page);
  }

  it("기억 없이 열면 사이드바는 전체이고 첫 Workspace 탭과 그 티켓이 보인다", async () => {
    await openAll();
    await switcherAll().waitFor();
    const tab = tabs().getByRole("tab", { name: /^Acme/ });
    await expect.poll(() => tab.getAttribute("aria-selected")).toBe("true");
    expect(
      (await tabs().getByRole("tab").allInnerTexts()).map((tab) => tab.replace(/\d+$/, "").trim()),
    ).toEqual(["Acme", "Ops"]);
    await acmeRow().waitFor();
    expect(await opsRow().count()).toBe(0);
    await expect.poll(inParam).toBe(workspaceId);
  });

  it("둘째 탭을 누르면 주소에 남고, 새로고침해도 남고, 뒤로 가면 첫 탭이다", async () => {
    await openAll();
    await expect.poll(inParam).toBe(workspaceId);
    await tabs().getByRole("tab", { name: /^Ops/ }).click();
    await expect.poll(inParam).toBe(opsWorkspace);
    expect(new URL(page.url()).searchParams.get("ws")).toBe("all");
    await opsRow().waitFor();
    expect(await acmeRow().count()).toBe(0);
    await switcherAll().waitFor();

    await page.reload();
    await hydrated(page);
    await opsRow().waitFor();
    expect(await tabs().getByRole("tab", { name: /^Ops/ }).getAttribute("aria-selected")).toBe(
      "true",
    );

    await page.goBack();
    await expect.poll(inParam).toBe(workspaceId);
    await acmeRow().waitFor();
    await switcherAll().waitFor();
  });

  it("고른 탭을 기억해 in 없이 다시 와도 그 탭을 열고, 없는 in 은 무시한다", async () => {
    await openAll(`/tickets?ws=all&in=ws-gone`);
    await expect.poll(inParam).toBe(workspaceId);
    await acmeRow().waitFor();

    await tabs().getByRole("tab", { name: /^Ops/ }).click();
    await opsRow().waitFor();
    await page.goto("/?ws=all");
    await hydrated(page);
    await openAll();
    await expect.poll(inParam).toBe(opsWorkspace);
    await opsRow().waitFor();

    await openAll(`/tickets?ws=all&in=ws-gone`);
    await expect.poll(inParam).toBe(opsWorkspace);
    await opsRow().waitFor();
  });

  it("탭은 화살표로 옮겨 고르고, 바꾼 뒤에도 포커스가 탭에 남는다", async () => {
    await openAll(`/tickets?ws=all&in=${workspaceId}`);
    await acmeRow().waitFor();
    await tabs().getByRole("tab", { name: /^Acme/ }).focus();
    const focusedTab = () =>
      page.evaluate(() =>
        document.activeElement?.getAttribute("role") === "tab"
          ? (document.activeElement.textContent ?? "")
          : null,
      );
    await page.keyboard.press("ArrowRight");
    await expect.poll(inParam).toBe(opsWorkspace);
    await opsRow().waitFor();
    await expect.poll(focusedTab).toMatch(/^Ops/);
    await page.keyboard.press("ArrowLeft");
    await expect.poll(inParam).toBe(workspaceId);
    await acmeRow().waitFor();
    await expect.poll(focusedTab).toMatch(/^Acme/);
  });

  it("둘째 탭에서 할당하면 런이 둘째 Workspace 런으로 생긴다", async () => {
    await openAll(`/tickets?ws=all&in=${opsWorkspace}`);
    const key = "OPS-2";
    await list()
      .getByRole("button", { name: `${key} Ops ticket 2`, exact: true })
      .click();
    const panel = page.getByRole("region", { name: tickets.panel.label });
    await panel.getByRole("button", { name: tickets.panel.assign }).click();
    const dialog = page.getByRole("dialog", { name: fill(tickets.assign.title, { key }) });
    await dialog.getByRole("button", { name: tickets.assign.submit }).click();
    await dialog.waitFor({ state: "hidden" });
    await expect
      .poll(
        () =>
          listRuns(db, { workspaceId: opsWorkspace, ticket: { connection, key: toTicketKey(key) } })
            .length,
      )
      .toBe(1);
    expect(inParam()).toBe(opsWorkspace);
  });

  it("런 모두 보기는 고른 Workspace의 Runs로 간다", async () => {
    const key = toTicketKey("OPS-3");
    for (let i = 0; i < 6; i += 1) {
      const assigned = assignRun(db, {
        ticket: { connection, key },
        trackerProject: opsProject,
        runnerProject: opsRepo,
        agent,
        runnerId,
        now: new Date(Date.UTC(2026, 10, 17) + i * 60_000),
      });
      if (!assigned.ok) throw new Error(`assign ${key} failed: ${assigned.reason}`);
      endCanceled(assigned.run.id, new Date(Date.UTC(2026, 10, 17) + i * 60_000 + 30_000));
    }
    await openAll(`/tickets?ws=all&in=${opsWorkspace}`);
    await list()
      .getByRole("button", { name: /^OPS-3 Ops ticket 3/ })
      .click();
    const panel = page.getByRole("region", { name: tickets.panel.label });
    await panel.getByRole("button", { name: tickets.panel.runsAll }).click();
    await page.waitForURL((url) => url.pathname === "/runs");
    const url = new URL(page.url());
    expect(url.searchParams.get("ws")).toBe(opsWorkspace);
    expect(url.searchParams.get("project")).toContain(opsProject);
  });

  it("제목·탭 묶음·다시 읽기 버튼은 세로 가운데가 맞고, 제목과 탭 사이는 12px이다", async () => {
    await openAll();
    await acmeRow().waitFor();
    const heading = await page
      .getByRole("heading", { level: 1, name: tickets.title })
      .boundingBox();
    const tablist = await tabs().boundingBox();
    const reread = await page.getByRole("button", { name: tickets.reread.action }).boundingBox();
    if (heading === null || tablist === null || reread === null) throw new Error("no box");
    const middle = (box: { y: number; height: number }) => box.y + box.height / 2;
    expect(Math.abs(middle(heading) - middle(tablist))).toBeLessThanOrEqual(1);
    expect(Math.abs(middle(reread) - middle(tablist))).toBeLessThanOrEqual(1);
    expect(Math.abs(tablist.x - (heading.x + heading.width) - 12)).toBeLessThanOrEqual(1);
  });
});
