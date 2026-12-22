// @vitest-environment jsdom
import { DEFAULT_TIME_ZONE } from "@ganger/app/time-zone";
import { EXPAND_EXIT_MS } from "@ganger/ui";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { IntlProvider } from "use-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { appMessages, defaultLocale } from "../i18n";
import type { MappingProgress } from "./mapping-draft-store";
import { settingsMessages } from "./messages";
import { ProgressLine } from "./project-detail";

let container: HTMLDivElement;
let root: Root;

function draw(progress: MappingProgress) {
  act(() => {
    root.render(
      <IntlProvider
        locale={defaultLocale}
        messages={{ ...appMessages, ...settingsMessages }}
        timeZone={DEFAULT_TIME_ZONE}
      >
        <ProgressLine project="Web" justAdded={false} progress={progress} />
      </IntlProvider>,
    );
  });
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("프로젝트 상세의 안내 띠(F14)", () => {
  it("에이전트를 골라 할 일이 없어지면 바로 지우지 않고 높이를 접으며 뺀다", () => {
    draw({ agent: false, repo: true });
    const frame = () => container.querySelector<HTMLElement>("[data-expand]");
    expect(frame()?.dataset["expand"]).toBe("open");
    const shown = container.textContent;
    expect(shown).not.toBe("");

    draw({ agent: true, repo: true });
    expect(frame()?.dataset["expand"]).toBe("closed");
    expect(frame()?.getAttribute("aria-hidden")).toBe("true");
    expect(frame()?.textContent).toBe(shown);

    act(() => {
      vi.advanceTimersByTime(EXPAND_EXIT_MS);
    });
    expect(frame()).toBeNull();
    expect(container.querySelector('[role="status"]')?.textContent).toBe("");
  });
});
