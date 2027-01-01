// @vitest-environment jsdom
import { DEFAULT_TIME_ZONE } from "@ganger/app/time-zone";
import type { RunnerView } from "@ganger/app/runners/model";
import type { TeamRunnerCheck } from "@ganger/core";
import { act } from "react";
import { createRoot } from "react-dom/client";
import type { Root } from "react-dom/client";
import { IntlProvider } from "use-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import runners from "../../messages/ko/runners.json" with { type: "json" };
import { appMessages, defaultLocale } from "../i18n";
import { runnersMessages } from "./messages";
import { RunnersScreen } from "./runners-screen";
import type { RunnerActions } from "./runners-screen";

const text = runners.panel.teamRunner;
const NPM_COMMAND = "npm i -g swarmpost";
const BREW_COMMAND = "brew install sht02048/tap/swarmpost";

let container: HTMLDivElement;
let root: Root;
const recheck = vi.fn<RunnerActions["recheck"]>();
const writeText = vi.fn<(value: string) => Promise<void>>();

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  Object.assign(Element.prototype, { getAnimations: () => [], scrollIntoView: () => {} });
  recheck.mockReset().mockResolvedValue({ ok: true });
  writeText.mockReset().mockResolvedValue();
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  Reflect.deleteProperty(navigator, "clipboard");
});

function draw(check: TeamRunnerCheck, swarmpostPath: string | null = null): void {
  const at = "2027-01-01T00:00:00.000Z";
  const runner: RunnerView = {
    id: "runner-a",
    name: "runner-a",
    online: true,
    offlineMs: null,
    assignmentBlocked: false,
    pushBlockedProjects: [],
    checks: [],
    checked: { at, agoMs: 0 },
    capacity: 5,
    occupying: [],
    queued: [],
    leftWorktrees: [],
    sshTarget: "runner.example.com",
    orcaPath: null,
    swarmpostPath,
    usage: null,
    teamRunner: { ...check, checkedAt: at, agoMs: 0 },
  };
  act(() => {
    root.render(
      <IntlProvider
        locale={defaultLocale}
        messages={{ ...appMessages, ...runnersMessages }}
        timeZone={DEFAULT_TIME_ZONE}
      >
        <RunnersScreen
          page={{ runners: [runner] }}
          selectedId={runner.id}
          ws={undefined}
          onSelect={() => {}}
          actions={{ recheck, pollChecks: () => Promise.resolve(true) }}
        />
      </IntlProvider>,
    );
  });
}

function section(): HTMLElement {
  const found = [...container.querySelectorAll("section")].findLast((item) =>
    [...item.querySelectorAll("h1, h2, h3, h4")].some((h) => h.textContent.includes(text.title)),
  );
  if (found === undefined) throw new Error("no swarmpost section");
  return found;
}

function button(name: string): HTMLButtonElement | undefined {
  return [...section().querySelectorAll("button")].find((item) =>
    (item.getAttribute("aria-label") ?? item.textContent).includes(name),
  );
}

async function press(name: string): Promise<void> {
  const found = button(name);
  if (found === undefined) throw new Error(`no button ${name}`);
  await act(async () => {
    found.click();
    await Promise.resolve();
  });
}

const copyName = (command: string) => text.copyLabel.replace("{command}", command);

describe("러너 상세의 스웜 (swarmpost) 칸", () => {
  it("없으면 설치 명령을 보이고, 복사하고, 그 자리에서 다시 확인한다", async () => {
    draw({ kind: "not-installed", homebrew: false });
    expect(section().textContent).toContain("swarmpost 없음");
    expect(section().textContent).toContain(NPM_COMMAND);
    expect(section().textContent).not.toContain("brew");

    await press(copyName(NPM_COMMAND));
    expect(writeText).toHaveBeenCalledWith(NPM_COMMAND);

    await press(runners.panel.recheck);
    expect(recheck).toHaveBeenCalledWith({ id: "runner-a" });
  });

  it("Homebrew가 있는 맥이면 brew 명령도 보이고 복사한다", async () => {
    draw({ kind: "not-installed", homebrew: true });
    expect(section().textContent).toContain(NPM_COMMAND);
    expect(section().textContent).toContain(BREW_COMMAND);
    await press(copyName(BREW_COMMAND));
    expect(writeText).toHaveBeenCalledWith(BREW_COMMAND);
  });

  it("정한 경로에 없으면 그 경로만 봤다고 알린다", () => {
    draw({ kind: "not-installed", homebrew: false }, "/opt/tools/swarmpost");
    expect(section().textContent).toContain(
      text.notAtConfiguredPath.replace("{path}", "/opt/tools/swarmpost"),
    );
  });

  it("있으면 버전과 찾은 경로를 보이고 설치 안내는 보이지 않는다", () => {
    draw({ kind: "ready", version: "0.1.0", path: "/x/nvm/v25/bin/swarmpost" });
    expect(section().textContent).toContain("swarmpost 0.1.0");
    expect(section().textContent).toContain("/x/nvm/v25/bin/swarmpost");
    expect(section().textContent).not.toContain(NPM_COMMAND);
    expect(button(runners.panel.recheck)).toBeUndefined();
  });

  it("Node가 낮거나 없으면 Node 24 이상이 필요하다고 한다", () => {
    const needsNode = { kind: "needs-node", minimumMajor: 24, path: "/x/bin/swarmpost" } as const;
    draw({ ...needsNode, found: "v22.1.0" });
    expect(section().textContent).toContain("Node 24 이상이 필요해요");
    expect(section().textContent).toContain("v22.1.0");
    expect(section().textContent).toContain("/x/bin/swarmpost");
    draw({ ...needsNode, found: null });
    expect(section().textContent).toContain("Node 24 이상이 필요해요");
  });
});
