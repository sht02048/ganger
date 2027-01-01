// @vitest-environment jsdom
import { DEFAULT_TIME_ZONE } from "@ganger/app/time-zone";
import type { ConnectionLabel } from "@ganger/app/settings/model";
import { DEFAULT_SWARM_LIMITS } from "@ganger/core";
import type { SwarmLimits } from "@ganger/core";
import { act } from "react";
import { createRoot } from "react-dom/client";
import type { Root } from "react-dom/client";
import { IntlProvider } from "use-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import settings from "../../messages/ko/settings.json" with { type: "json" };
import { appMessages, defaultLocale } from "../i18n";
import { settingsMessages } from "./messages";
import { EditorProvider } from "./row-state";
import type { SettingsActions } from "./settings-screen";
import { WorkspaceSwarmSection } from "./workspace-swarm";

Object.assign(Element.prototype, { getAnimations: () => [], scrollIntoView: () => {} });

const text = settings.swarm;
const ws = "ws-1";
const swarmLabel = { id: "label-swarm", name: "swarm" };

let container: HTMLDivElement;
let root: Root;
const saveSwarm = vi.fn<SettingsActions["saveSwarm"]>();

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  saveSwarm.mockReset().mockResolvedValue({ ok: true });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function draw(
  limits: SwarmLimits = DEFAULT_SWARM_LIMITS,
  labels: ConnectionLabel["labels"] = { ok: true, items: [swarmLabel] },
  swarmLabelId: string | null = null,
  autoAssignLabelId: string | null = null,
): void {
  act(() => {
    root.render(
      <IntlProvider
        locale={defaultLocale}
        messages={{ ...appMessages, ...settingsMessages }}
        timeZone={DEFAULT_TIME_ZONE}
      >
        <EditorProvider>
          <WorkspaceSwarmSection
            ws={ws}
            limits={limits}
            labels={[
              {
                connection: { id: "conn-1", name: "Acme" },
                labelId: autoAssignLabelId,
                swarmLabelId,
                labels,
                repoLabels: [],
              },
            ]}
            actions={{
              saveSwarm,
              saveLabel: () => Promise.resolve({ ok: true }),
              createLabel: () => Promise.reject(new Error("unused")),
              reloadFromTracker: () => Promise.resolve(),
            }}
          />
        </EditorProvider>
      </IntlProvider>,
    );
  });
}

function input(): HTMLInputElement {
  const found = container.querySelector("input[inputmode='numeric']");
  if (!(found instanceof HTMLInputElement)) throw new Error("no open input");
  return found;
}

function openRow(label: string): void {
  const name = settings.changeLabel.replace("{label}", label).replace("{action}", settings.change);
  const change = [...container.querySelectorAll("button")].find(
    (button) => (button.getAttribute("aria-label") ?? button.textContent) === name,
  );
  if (change === undefined) throw new Error(`no change button of ${label}`);
  act(() => change.click());
}

async function submit(value: string): Promise<void> {
  const field = input();
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(field, value);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => {
    field.form?.requestSubmit();
    await Promise.resolve();
  });
}

describe("Workspace 스웜 설정", () => {
  it("기본값 4명·8명·4시간·30분을 보여 준다", () => {
    draw();
    for (const value of ["4명", "8명", "4시간", "30분"]) {
      expect(container.textContent).toContain(value);
    }
  });

  it("바꾼 한도만 보내 저장한다", async () => {
    draw();
    openRow(text.maxAgents);
    await submit("6");
    expect(saveSwarm).toHaveBeenCalledWith({ ws, limits: { maxAgents: 6 } });
  });

  it("동시 에이전트가 총 에이전트보다 많으면 저장하지 않고 이유를 보여 준다", async () => {
    draw();
    openRow(text.maxAgents);
    await submit("9");
    expect(saveSwarm).not.toHaveBeenCalled();
    expect(container.textContent).toContain(
      "동시 에이전트(9명)는 총 에이전트(8명)보다 많을 수 없어요.",
    );
  });

  it.each([
    ["0", text.maxTotal, text.problem["max-total-invalid"]],
    ["-1", text.idle, text.problem["idle-minutes-invalid"]],
    ["", text.maxAgents, text.problem["max-agents-invalid"]],
    ["1.5", text.hours, text.problem["hours-invalid"]],
  ])("%s을(를) %s에 넣으면 저장하지 않는다", async (value, label, problem) => {
    draw();
    openRow(label);
    await submit(value);
    expect(saveSwarm).not.toHaveBeenCalled();
    expect(container.textContent).toContain(problem);
  });

  it("시간 한도를 비우면 한도 없음으로 저장하고 그렇게 보여 준다", async () => {
    draw();
    openRow(text.hours);
    await submit("");
    expect(saveSwarm).toHaveBeenCalledWith({ ws, limits: { hours: null } });
    draw({ ...DEFAULT_SWARM_LIMITS, hours: null });
    expect(container.textContent).toContain(text.hoursNone);
  });

  it("라벨을 고르지 않았으면 swarm 라벨을 쓰는지, 없어서 꺼졌는지 알린다", () => {
    draw();
    expect(container.textContent).toContain("고르지 않아서 swarm 라벨을 쓰고 있어요");
    draw(DEFAULT_SWARM_LIMITS, { ok: true, items: [] });
    expect(container.textContent).toContain("swarm 라벨이 없어서 스웜 자동 할당이 꺼져 있어요");
    draw(DEFAULT_SWARM_LIMITS, { ok: true, items: [swarmLabel] }, swarmLabel.id);
    expect(container.textContent).not.toContain("고르지 않아서");
    draw(DEFAULT_SWARM_LIMITS, { ok: true, items: [swarmLabel] }, null, swarmLabel.id);
    expect(container.textContent).toContain("swarm 라벨을 다른 데 쓰고 있어서");
  });
});
