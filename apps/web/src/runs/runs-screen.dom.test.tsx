// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import type { Root } from "react-dom/client";
import { IntlProvider } from "use-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toRunId, toTicketKey } from "@ganger/core";
import type { PanelRun } from "@ganger/app/home/load";
import type { HomeRun } from "@ganger/app/home/model";
import type { BoardRun, RunsBoardPage } from "@ganger/app/runs/board";
import { summarizeEnded } from "@ganger/app/runs/board";
import { DEFAULT_TIME_ZONE } from "@ganger/app/time-zone";
import homeJson from "../../messages/ko/home.json" with { type: "json" };
import { homeMessages } from "../home/messages";
import { appMessages, defaultLocale } from "../i18n";
import { noPanelActions } from "../testing/panel-actions";
import { runsMessages } from "./messages";
import { RunsScreen } from "./runs-screen";

vi.mock("@ganger/ui", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@ganger/ui")>()),
  showToast: vi.fn<(message: string) => void>(),
}));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
Object.assign(Element.prototype, { getAnimations: () => [] });
Object.assign(Element.prototype, { scrollIntoView: () => {} });
Object.assign(globalThis, {
  ResizeObserver: class {
    observe() {}
    disconnect() {}
  },
});

const workspace = { id: "ws-commerce", name: "Commerce" };
const runId = toRunId("run-10");
const detailHref = `/runs/${runId}?ws=all&in=${workspace.id}`;

const listed: BoardRun = {
  id: runId,
  ticketKey: "ACME-10",
  ticketTitle: "결제 웹훅 다시 보내기",
  trackerProject: "Web",
  branch: null,
  runner: { name: "runner-a", online: true },
  agent: "claude",
  waitMs: 0,
  executionMs: 60_000,
  pullRequest: null,
  attention: false,
  cancelling: false,
  state: "running",
  runnerId: "runner-a",
  waitingFor: null,
  handledInput: null,
};

const panelRun: HomeRun = {
  id: runId,
  ticketId: "ticket-ACME-10",
  ticketKey: toTicketKey("ACME-10"),
  ticketTitle: "결제 웹훅 다시 보내기",
  trackerProject: "Web",
  workspace,
  runner: { name: "runner-a", online: true },
  agent: "claude",
  repo: "acme-web",
  waitMs: 0,
  executionMs: 60_000,
  pullRequest: null,
  cancelling: false,
  control: null,
  state: "running",
};

const page: RunsBoardPage = {
  workspace: { kind: "one", workspace },
  view: "all",
  groups: [{ kind: "live", count: 1, runs: [listed] }],
  counts: { all: 1, now: 1, ended: 0, problem: 0 },
  summary: summarizeEnded([]),
  failedOnly: false,
  days: 7,
  shownEnded: 0,
  moreEnded: false,
  runners: [{ id: "runner-a", name: "runner-a" }],
  conditions: [],
};

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.replaceChildren();
});

function Host({ loaded }: { loaded: PanelRun }) {
  const [selectedId, setSelectedId] = useState<string | undefined>(undefined);
  return (
    <RunsScreen
      page={page}
      selectedId={selectedId}
      panelRun={selectedId === loaded.run.id ? loaded : null}
      panelActions={noPanelActions}
      onSelect={setSelectedId}
      onOpen={() => {}}
      runHref={() => detailHref}
    />
  );
}

function draw() {
  act(() => {
    root.render(
      <IntlProvider
        locale={defaultLocale}
        messages={{ ...appMessages, ...homeMessages, ...runsMessages }}
        timeZone={DEFAULT_TIME_ZONE}
      >
        <Host loaded={{ run: panelRun, tagged: false }} />
      </IntlProvider>,
    );
  });
}

async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 30));
  });
}

async function press(element: HTMLElement) {
  await act(async () => {
    element.click();
    await Promise.resolve();
  });
  await settle();
}

const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');

function row(): HTMLElement {
  const found = container.querySelector<HTMLElement>('[role="option"]');
  if (found === null) throw new Error("no row");
  return found;
}

describe("Runs 런 패널(GAN-45)", () => {
  it("줄을 누르면 Dashboard 와 같은 아이콘 탭(런·질문·PR) 패널이 열리고, 런 상세 링크는 Runs 의 주소를 쓴다", async () => {
    draw();
    expect(dialog()).toBeNull();
    await act(async () => {
      row().click();
      await Promise.resolve();
    });
    await settle();
    expect(dialog()?.querySelector('[role="tablist"]')?.getAttribute("aria-label")).toBe(
      homeJson.sheet.tabs.label,
    );
    expect(
      [...(dialog()?.querySelectorAll('[role="tab"]') ?? [])].map((tab) =>
        tab.getAttribute("aria-label"),
      ),
    ).toEqual([
      homeJson.sheet.tabs.run,
      homeJson.sheet.tabs.questionNone,
      homeJson.sheet.tabs.prNone,
    ]);
    const detail = [...(dialog()?.querySelectorAll("a") ?? [])].find(
      (link) => link.textContent === homeJson.sheet.runDetail,
    );
    expect(detail?.getAttribute("href")).toBe(detailHref);
  });

  it("패널을 닫으면 누른 줄로 포커스가 돌아온다", async () => {
    draw();
    row().focus();
    await act(async () => {
      row().click();
      await Promise.resolve();
    });
    await settle();
    const close = [...(dialog()?.querySelectorAll("button") ?? [])].find(
      (button) => button.textContent === homeJson.sheet.close,
    );
    if (close === undefined) throw new Error("no close");
    await act(async () => {
      close.click();
      await Promise.resolve();
    });
    await settle();
    expect(dialog()).toBeNull();
    expect(document.activeElement).toBe(row());
  });

  it("닫았다가 같은 줄을 다시 열면 고른 탭이 남지 않고 첫 탭부터 연다", async () => {
    draw();
    await press(row());
    const tabs = () => [...(dialog()?.querySelectorAll<HTMLElement>('[role="tab"]') ?? [])];
    const selected = () =>
      tabs()
        .find((tab) => tab.getAttribute("aria-selected") === "true")
        ?.getAttribute("aria-label");
    const question = tabs().find(
      (tab) => tab.getAttribute("aria-label") === homeJson.sheet.tabs.questionNone,
    );
    if (question === undefined) throw new Error("no question tab");
    await press(question);
    expect(selected()).toBe(homeJson.sheet.tabs.questionNone);
    const close = [...(dialog()?.querySelectorAll("button") ?? [])].find(
      (button) => button.textContent === homeJson.sheet.close,
    );
    if (close === undefined) throw new Error("no close");
    await press(close);
    expect(dialog()).toBeNull();
    await press(row());
    expect(selected()).toBe(homeJson.sheet.tabs.run);
  });
});
