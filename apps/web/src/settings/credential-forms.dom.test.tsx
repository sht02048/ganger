// @vitest-environment jsdom
import { DEFAULT_TIME_ZONE } from "@ganger/app/time-zone";
import { act } from "react";
import { createRoot } from "react-dom/client";
import type { Root } from "react-dom/client";
import { IntlProvider } from "use-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import settings from "../../messages/ko/settings.json" with { type: "json" };
import { appMessages, defaultLocale } from "../i18n";
import { TrackerKeyForm } from "./credential-forms";
import { settingsMessages } from "./messages";
import { SuccessToastContext } from "./settings-screen";
import type { ActionResult, SettingsActions } from "./settings-screen";

const ok = () => Promise.resolve<ActionResult>({ ok: true });

const noopActions: SettingsActions = {
  saveGeneral: ok,
  saveBrief: ok,
  saveSwarm: ok,
  addProject: ok,
  removeProject: ok,
  saveMapping: ok,
  saveInProgress: ok,
  saveLabel: ok,
  saveConnection: ok,
  checkConnection: ok,
  checkTrackerKey: () => Promise.resolve({ ok: false, reason: "unused" }),
  saveGitHubToken: ok,
  checkGitHub: ok,
  saveRunner: ok,
  recheckRunner: ok,
  saveAddresses: ok,
  savePower: ok,
  saveMcpWrite: ok,
  createLabel: () => Promise.resolve({ ok: false, reason: "not-found" }),
  reloadFromTracker: () => Promise.resolve(),
  pollRunnerChecks: () => Promise.resolve(false),
  checkWebhookAddress: ok,
  turnOffWebhook: ok,
};

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function draw(saveConnection: () => Promise<ActionResult>, toast: (message: string) => void) {
  const actions: SettingsActions = { ...noopActions, saveConnection };
  act(() => {
    root.render(
      <IntlProvider
        locale={defaultLocale}
        messages={{ ...appMessages, ...settingsMessages }}
        timeZone={DEFAULT_TIME_ZONE}
      >
        <SuccessToastContext value={toast}>
          <TrackerKeyForm connection={null} actions={actions} guide={<p />} />
        </SuccessToastContext>
      </IntlProvider>,
    );
  });
}

function keyInput(): HTMLInputElement {
  const input = container.querySelector<HTMLInputElement>('input[name="apiKey"]');
  if (input === null) throw new Error("no api key input");
  return input;
}

async function submitKey(value: string): Promise<void> {
  const input = keyInput();
  act(() => {
    Reflect.set(HTMLInputElement.prototype, "value", value, input);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => {
    input.form?.requestSubmit();
    await Promise.resolve();
  });
}

describe("트래커 키 폼(GAN-127)", () => {
  it("Linear가 키를 받지 않으면 이유를 입력칸의 Field 오류로 보이고 입력칸을 오류로 표시한다", async () => {
    draw(() => Promise.resolve({ ok: false, reason: "unauthorized" }), vi.fn<() => void>());
    await submitKey("lin_api_wrong");

    const input = keyInput();
    expect(input.getAttribute("aria-invalid")).toBe("true");
    const field = input.parentElement;
    const message = settings.credentials.error.tracker.unauthorized;
    const error = [...(field?.children ?? [])].find((el) => el.textContent === message);
    expect(error).toBeDefined();
    expect(input.getAttribute("aria-describedby")?.split(" ")).toContain(error?.id);
    expect(container.querySelector('[role="alert"]')).toBeNull();
  });

  it("성공하면 화면이 정한 곳으로 알리고, 온보딩처럼 결과를 단계 안에 보이는 곳은 토스트를 띄우지 않는다", async () => {
    const toast = vi.fn<(message: string) => void>();
    draw(() => Promise.resolve({ ok: true }), toast);
    await submitKey("lin_api_example");

    expect(toast).toHaveBeenCalledWith(settings.connections.added);
    expect(document.querySelector('[data-sonner-toast], [role="region"]')).toBeNull();
  });
});
