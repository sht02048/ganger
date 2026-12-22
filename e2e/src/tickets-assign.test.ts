import { toTicketKey, toTrackerStateId, toPullRequestId } from "@ganger/core";
import { listRuns, recordProviderUsage, recordRunRelations, updateRunRecords } from "@ganger/db";
import type { Locator, Page } from "playwright-core";
import { describe, expect, it } from "vitest";
import tickets from "../../apps/web/messages/ko/tickets.json" with { type: "json" };
import { connection, trackerProject, workspaceId } from "./browser/fixtures.js";
import {
  runnerId,
  apiRepo,
  labeledTicket,
  db,
  page,
  tracker,
  ticketUrl,
  assignQueued,
  endCanceled,
  fill,
  focused,
  hydrated,
  setUpTickets,
} from "./tickets-world.js";

setUpTickets();

describe("Tickets 수동 할당(브라우저, 0054)", () => {
  it("저장소 라벨이 붙은 티켓은 그 저장소를 골라 둔 채 창이 열리고, 줄을 펼쳐 바꾼 뒤 할당하면 그 저장소로 런이 생긴다(0115, GAN-66)", async () => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`/tickets?ws=${workspaceId}`);
    await hydrated(page);
    const key = `ACME-${labeledTicket}`;
    await page
      .getByRole("list", { name: tickets.listLabel })
      .getByRole("button", { name: `${key} Ticket number ${labeledTicket}` })
      .click();
    const panel = page.getByRole("region", { name: tickets.panel.label });
    const open = async () => {
      await panel.getByRole("button", { name: tickets.panel.assign }).click();
      await settled(dialog);
    };
    const dialog = page.getByRole("dialog", { name: fill(tickets.assign.title, { key }) });
    const row = (label: string) => dialog.getByRole("button", { name: new RegExp(`^${label}`) });
    const repoRow = row(tickets.assign.project);
    const runnerRow = row(tickets.assign.runner);
    const agentRow = row(tickets.assign.agent);
    const repos = dialog.getByRole("radiogroup", { name: tickets.assign.project });
    await open();

    expect(await repoRow.textContent()).toContain("acme/api");
    expect(await repoRow.textContent()).toContain(fill(tickets.assign.repoLabel, { label: "api" }));
    for (const r of [repoRow, runnerRow, agentRow]) {
      expect(await r.getAttribute("aria-expanded")).toBe("false");
    }

    const before = await topOf(dialog);
    const tops = await dialog.evaluate(async (node) => {
      const head = [...node.querySelectorAll("button[aria-expanded]")][0];
      if (!(head instanceof HTMLElement)) return [];
      head.click();
      const seen: number[] = [];
      for (let frame = 0; frame < 20; frame += 1) {
        await new Promise(requestAnimationFrame);
        seen.push(node.getBoundingClientRect().top);
      }
      return seen;
    });
    expect(tops.length).toBeGreaterThan(0);
    expect(new Set(tops.map((top) => Math.round(top)))).toEqual(new Set([Math.round(before)]));
    expect(await repoRow.getAttribute("aria-expanded")).toBe("true");
    expect(
      await repos.getByRole("radio", { name: /^acme\/api/ }).getAttribute("aria-checked"),
    ).toBe("true");
    await settled(dialog);
    expect(await topOf(dialog)).toBe(before);

    await repos.getByRole("radio", { name: /^acme\/web/ }).click();
    expect(await repoRow.getAttribute("aria-expanded")).toBe("false");
    expect(await repoRow.textContent()).toContain("acme/web");

    await runnerRow.click();
    expect(await runnerRow.getAttribute("aria-expanded")).toBe("true");
    await agentRow.click();
    expect(await runnerRow.getAttribute("aria-expanded")).toBe("false");
    expect(await agentRow.getAttribute("aria-expanded")).toBe("true");
    await agentRow.click();
    expect(await agentRow.getAttribute("aria-expanded")).toBe("false");

    await runnerRow.click();
    await agentRow.focus();
    await page.keyboard.press("Escape");
    expect(await runnerRow.getAttribute("aria-expanded")).toBe("false");
    expect(await dialog.isVisible()).toBe(true);

    await repoRow.focus();
    await page.keyboard.press("Enter");
    await expect.poll(() => focusedRadio(page)).toEqual({ name: "acme/web", checked: "true" });
    await page.keyboard.press("ArrowDown");
    await expect.poll(() => focusedRadio(page)).toEqual({ name: "acme/api", checked: "false" });
    await page.keyboard.press("Enter");
    expect(await repoRow.getAttribute("aria-expanded")).toBe("false");
    expect(await repoRow.evaluate((node) => node === document.activeElement)).toBe(true);
    expect(await repoRow.textContent()).toContain("acme/api");

    await page.keyboard.press("Enter");
    expect(await repoRow.getAttribute("aria-expanded")).toBe("true");
    await page.keyboard.press("Escape");
    expect(await repoRow.getAttribute("aria-expanded")).toBe("false");
    expect(await repoRow.evaluate((node) => node === document.activeElement)).toBe(true);
    expect(await dialog.isVisible()).toBe(true);
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });

    await page.setViewportSize({ width: 320, height: 568 });
    await open();
    await repoRow.click();
    await settled(dialog);
    const submit = dialog.getByRole("button", { name: tickets.assign.submit });
    const box = await submit.boundingBox();
    const title = await dialog.getByRole("heading").first().boundingBox();
    expect(box !== null && box.y >= 0 && box.y + box.height <= 568).toBe(true);
    expect(title !== null && title.y >= 0).toBe(true);
    await submit.focus();
    await page.keyboard.press("Tab");
    const wrapped = await page.evaluate(() => {
      const rect = document.activeElement?.getBoundingClientRect();
      return rect === undefined ? null : { top: rect.top, bottom: rect.bottom };
    });
    expect(wrapped !== null && wrapped.top >= 0 && wrapped.bottom <= 568).toBe(true);

    await submit.click();
    await dialog.waitFor({ state: "hidden" });
    await expect
      .poll(() =>
        listRuns(db, { ticket: { connection, key: toTicketKey(key) } }).map((r) => r.runnerProject),
      )
      .toEqual([apiRepo]);
  });

  it("관계 행은 그 티켓을 고르고 제목으로 포커스를 옮기고, 런 행은 런 상세로, 모두 보기는 Runs로 간다(0164, 0181)", async () => {
    const waiter = toTicketKey("ACME-900");
    const blockerKey = toTicketKey("ACME-901");
    const manyRuns = toTicketKey("ACME-902");
    const waiting = assignQueued(waiter);
    recordRunRelations(
      db,
      waiting,
      {
        priority: "high",
        blockers: [
          {
            key: blockerKey,
            title: "Ticket number 901",
            state: { id: toTrackerStateId("todo"), name: "Todo", category: "unstarted" },
          },
        ],
        inCycle: new Set(),
      },
      new Date(),
    );
    const minuteOf = (minute: number) => new Date(Date.UTC(2026, 10, 17) + minute * 60_000);
    let newest = assignQueued(manyRuns, minuteOf(0));
    for (let i = 1; i < 6; i += 1) {
      endCanceled(newest, minuteOf(i));
      newest = assignQueued(manyRuns, minuteOf(i));
    }
    endCanceled(newest, minuteOf(6));

    const panel = page.getByRole("region", { name: tickets.panel.label });
    await page.goto(ticketUrl(waiter));
    await hydrated(page);
    await panel
      .getByRole("group", { name: tickets.panel.blockers })
      .getByRole("button", { name: /ACME-901/ })
      .click();
    await panel.getByRole("heading", { name: "Ticket number 901", exact: true }).waitFor();
    await expect.poll(focused).toBe("Ticket number 901");
    expect(new URL(page.url()).searchParams.get("sel")).toContain("ACME-901");
    await panel
      .getByRole("group", { name: tickets.panel.waiting })
      .getByRole("button", { name: /ACME-900.*Queued/ })
      .waitFor();

    await page.goto(ticketUrl(manyRuns));
    await hydrated(page);
    const runs = panel.getByRole("region", { name: tickets.panel.runs, exact: true });
    await expect.poll(() => runs.getByRole("listitem").count()).toBe(5);
    await runs
      .getByRole("button", { name: /Canceled/ })
      .first()
      .click();
    await page.waitForURL((url) => url.pathname === `/runs/${newest}`);
    expect(new URL(page.url()).searchParams.get("ws")).toBe(workspaceId);

    await page.goto(ticketUrl(manyRuns));
    await hydrated(page);
    await runs.getByRole("button", { name: tickets.panel.runsAll }).click();
    await page.waitForURL((url) => url.pathname === "/runs");
    expect(new URL(page.url()).searchParams.get("project")).toContain(trackerProject);
  });
});

describe("Tickets 할당 대화상자·하위 줄(브라우저, GAN-139)", () => {
  it("러너 고르기를 펼치고 닫거나 한도 경고가 생겨도 할당하기 버튼의 y 위치가 그대로다(K5)", async () => {
    const key = "ACME-62";
    const submitTop = async (): Promise<number> => {
      const dialog = page.getByRole("dialog", { name: fill(tickets.assign.title, { key }) });
      const submit = dialog.getByRole("button", { name: tickets.assign.submit });
      await settled(dialog);
      let last = Number.NaN;
      await expect
        .poll(async () => {
          const previous = last;
          await page.evaluate(() => new Promise(requestAnimationFrame));
          last = await topOf(submit);
          return last === previous;
        })
        .toBe(true);
      return last;
    };
    const open = async () => {
      await page.goto(ticketUrl(toTicketKey(key)));
      await hydrated(page);
      await page
        .getByRole("region", { name: tickets.panel.label })
        .getByRole("button", { name: tickets.panel.assign })
        .click();
      const dialog = page.getByRole("dialog", { name: fill(tickets.assign.title, { key }) });
      await dialog.waitFor();
      return dialog;
    };
    await page.setViewportSize({ width: 1280, height: 900 });
    const dialog = await open();
    const before = await submitTop();
    expect(await dialog.locator("[data-start-waits]").count()).toBe(0);
    expect(
      await dialog
        .getByRole("button", { name: new RegExp(`^${tickets.assign.runner}`) })
        .textContent(),
    ).toContain(fill(tickets.assign.runnerAutoPick, { runner: "runner-a" }));
    for (const label of [tickets.assign.runner, tickets.assign.project, tickets.assign.agent]) {
      const head = dialog.getByRole("button", { name: new RegExp(`^${label}`) });
      await head.click();
      expect(await head.getAttribute("aria-expanded")).toBe("true");
      await expect.poll(submitTop).toBe(before);
      await head.click();
      expect(await head.getAttribute("aria-expanded")).toBe("false");
      await expect.poll(submitTop).toBe(before);
    }
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });

    recordProviderUsage(db, {
      runnerId,
      readAt: new Date(),
      reading: {
        kind: "read",
        providers: [
          {
            provider: "claude",
            status: "ok",
            windows: [
              { kind: "session", usedPercent: 100, resetsAt: new Date(Date.now() + 60 * 60_000) },
            ],
          },
        ],
      },
    });
    try {
      const limited = await open();
      const runnerRow = limited.getByRole("button", {
        name: new RegExp(`^${tickets.assign.runner}`),
      });
      expect(await runnerRow.textContent()).toContain(tickets.assign.runnerAutoNote);
      await limited.getByText(tickets.assign.startWaits, { exact: true }).waitFor();
      expect(await limited.locator("[data-start-waits]").count()).toBe(1);
      await expect.poll(submitTop).toBe(before);
      await runnerRow.click();
      await limited.getByRole("radio", { name: /^runner-a/ }).click();
      expect(await runnerRow.textContent()).toMatch(/한도에 닿아 .+ 뒤 시작해요/);
      await expect.poll(submitTop).toBe(before);
      await page.keyboard.press("Escape");
      await limited.waitFor({ state: "hidden" });
    } finally {
      recordProviderUsage(db, {
        runnerId,
        readAt: new Date(),
        reading: { kind: "read", providers: [] },
      });
    }
  });

  it("할당 대화상자는 내용 높이로 위쪽에 놓여 마지막 칸과 바닥줄 구분선 사이가 48px 이하이고, 러너 고르기를 펼쳐도 위 끝과 버튼이 그대로다(GAN-144 Q7)", async () => {
    const key = "ACME-62";
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(ticketUrl(toTicketKey(key)));
    await hydrated(page);
    await page
      .getByRole("region", { name: tickets.panel.label })
      .getByRole("button", { name: tickets.panel.assign })
      .click();
    const dialog = page.getByRole("dialog", { name: fill(tickets.assign.title, { key }) });
    await dialog.waitFor();
    await settled(dialog);
    const measure = () =>
      dialog.evaluate((node) => {
        const last = [...node.querySelectorAll("button[aria-expanded]")].at(-1)?.parentElement;
        let body = last?.parentElement ?? null;
        while (body !== null && getComputedStyle(body).overflowY !== "auto") {
          body = body.parentElement;
        }
        const submit = [...node.querySelectorAll("button")].at(-1);
        if (last === null || last === undefined || body === null || submit === undefined)
          throw new Error("no rows");
        const bodyBox = body.getBoundingClientRect();
        const border = Number.parseFloat(getComputedStyle(body).borderBottomWidth);
        return {
          gap: bodyBox.bottom - border - last.getBoundingClientRect().bottom,
          top: node.getBoundingClientRect().top,
          submit: submit.getBoundingClientRect().top,
        };
      });
    const steady = async () => {
      let last = "";
      let value = await measure();
      await expect
        .poll(async () => {
          const previous = last;
          await page.evaluate(() => new Promise(requestAnimationFrame));
          value = await measure();
          last = JSON.stringify(value);
          return last === previous;
        })
        .toBe(true);
      return value;
    };
    const closed = await steady();
    expect(closed.gap).toBeGreaterThanOrEqual(0);
    expect(closed.gap).toBeLessThanOrEqual(48);
    await dialog.getByRole("button", { name: new RegExp(`^${tickets.assign.runner}`) }).click();
    await settled(dialog);
    const opened = await steady();
    expect(opened.top).toBe(closed.top);
    expect(opened.submit).toBe(closed.submit);
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
  });

  it("하위 티켓 줄은 PR 링크가 있어도 hover·포커스 링·누르는 영역이 줄 전체 폭이고, PR 링크는 따로 누른다(K6)", async () => {
    const parentKey = toTicketKey("ACME-710");
    const childKey = toTicketKey("ACME-711");
    const child = tracker.tickets.get(childKey);
    if (child === undefined) throw new Error("no ACME-711");
    tracker.tickets.set(childKey, {
      ...child,
      ancestors: [
        {
          id: "issue-710",
          key: parentKey,
          title: "Ticket number 710",
          url: "https://tracker.example.com/ACME-710",
          state: { name: "Todo", category: "unstarted" },
        },
      ],
    });
    const prUrl = "https://code.example.com/acme/web/pull/171";
    const id = assignQueued(childKey);
    endCanceled(id, new Date());
    updateRunRecords(db, id, {
      pullRequest: {
        id: toPullRequestId("171"),
        displayId: "#171",
        url: prUrl,
        ci: "success",
        checkedAt: new Date(),
        signals: null,
      },
    });
    try {
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.goto(ticketUrl(parentKey));
      await hydrated(page);
      await page.getByRole("button", { name: tickets.reread.action }).click();
      await page.getByRole("button", { name: tickets.reread.action }).waitFor();
      await page.waitForLoadState("networkidle");
      const panel = page.getByRole("region", { name: tickets.panel.label });
      await panel.getByRole("heading", { name: "Ticket number 710" }).waitFor();
      const item = panel.getByRole("listitem").filter({ hasText: "ACME-711" });
      const select = item.getByRole("button", { name: /ACME-711/ });
      const link = item.getByRole("link", { name: "PR #171" });

      const area = await select.evaluate((node) => {
        const row = node.closest("li")?.getBoundingClientRect();
        const after = getComputedStyle(node, "::after");
        const parent = node.parentElement?.getBoundingClientRect();
        return {
          rowWidth: Math.round(row?.width ?? 0),
          areaWidth: Math.round(parent?.width ?? 0),
          position: after.position,
          inset: after.inset,
        };
      });
      expect(area.position).toBe("absolute");
      expect(area.inset).toBe("0px");
      expect(area.areaWidth).toBe(area.rowWidth);

      const itemBox = await item.boundingBox();
      if (itemBox === null) throw new Error("no row box");
      const rightEdge = { x: itemBox.x + itemBox.width - 4, y: itemBox.y + itemBox.height / 2 };
      const background = () =>
        item.evaluate((node) => getComputedStyle(node.firstElementChild ?? node).backgroundColor);
      const resting = await background();
      await page.mouse.move(rightEdge.x, rightEdge.y);
      await expect.poll(background).not.toBe(resting);

      await page.keyboard.press("Shift+Tab");
      await select.focus();
      const ring = await select.evaluate((node) => {
        const after = getComputedStyle(node, "::after");
        return { style: after.outlineStyle, width: after.outlineWidth };
      });
      expect(ring).toEqual({ style: "solid", width: "2px" });
      expect(await select.evaluate((node) => getComputedStyle(node).outlineStyle)).toBe("none");

      const linkBox = await link.boundingBox();
      if (linkBox === null) throw new Error("no link box");
      expect(
        await page.evaluate(
          ({ x, y }) => document.elementFromPoint(x, y)?.closest("a")?.textContent ?? null,
          { x: linkBox.x + linkBox.width / 2, y: linkBox.y + linkBox.height / 2 },
        ),
      ).toBe("PR #171");

      await page.mouse.click(rightEdge.x, rightEdge.y);
      await panel.getByRole("heading", { name: "Ticket number 711" }).waitFor();
    } finally {
      tracker.tickets.set(childKey, child);
    }
  });
});

async function settled(target: Locator): Promise<void> {
  await expect
    .poll(() =>
      target.evaluate((node) =>
        [node, ...node.querySelectorAll("*")].every((el) => el.getAnimations().length === 0),
      ),
    )
    .toBe(true);
}

function topOf(target: Locator): Promise<number> {
  return target.evaluate((node) => node.getBoundingClientRect().top);
}

function focusedRadio(target: Page): Promise<{ name: string; checked: string | null } | null> {
  return target.evaluate(() => {
    const node = document.activeElement;
    if (node?.getAttribute("role") !== "radio") return null;
    return {
      name: node.firstElementChild?.textContent ?? "",
      checked: node.getAttribute("aria-checked"),
    };
  });
}
