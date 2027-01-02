// @vitest-environment jsdom
import type { SettingsPage, TrackerConnectionView } from "@ganger/app/settings/model";
import { DEFAULT_TIME_ZONE } from "@ganger/app/time-zone";
import { act } from "react";
import { createRoot } from "react-dom/client";
import type { Root } from "react-dom/client";
import { IntlProvider } from "use-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import settings from "../../messages/ko/settings.json" with { type: "json" };
import { appMessages, defaultLocale } from "../i18n";
import { KEY_CHECK_DELAY_MS } from "./add-connection-sheet";
import { ConnectionsScreen } from "./connections-page";
import { settingsMessages } from "./messages";
import { WEBHOOK_ADDRESS_ROW_ID, plainSettingsLink } from "./settings-page";
import type { SettingsActions } from "./settings-screen";

const ADDRESS = "https://hooks.example.com";

Object.assign(Element.prototype, { getAnimations: () => [] });

const connection: TrackerConnectionView = {
  id: "conn-acme",
  name: "Acme",
  webhook: { kind: "off" },
  hasWebhookSecret: false,
  webhookPath: "/api/webhooks/tracker/conn-acme",
  webhookSettingsUrl: null,
  apiKey: { last4: "7f2c", savedAt: "2026-11-20T09:00:00.000Z" },
  lastCheck: { result: "network", at: "2026-11-24T08:57:00.000Z", agoMs: 3 * 60_000 },
};

function install(
  webhookAddress: string | null,
  connections: TrackerConnectionView[] = [connection],
): Pick<SettingsPage, "install"> {
  return {
    install: {
      connections,
      githubConnected: true,
      githubToken: false,
      unreadPrRuns: { "no-access": 0, other: 0 },
      runners: [],
      addresses: {
        webAddress: null,
        webhookAddress,
        webhookAddressChecked: webhookAddress !== null,
        autoAllowedHosts: [],
      },
      power: { available: false, preventSleep: true },
      mcp: {
        now: "2026-11-24T09:00:00.000Z",
        writeAllowed: false,
        launch: { located: false, command: "ganger", args: ["mcp"], env: {} },
        recent: [],
      },
    },
  } satisfies Pick<SettingsPage, "install">;
}

function actionsSpy() {
  const ok = () => Promise.resolve({ ok: true as const });
  const checkWebhookAddress = vi.fn<SettingsActions["checkWebhookAddress"]>(ok);
  const saveConnection = vi.fn<SettingsActions["saveConnection"]>(() =>
    Promise.resolve({ ok: true as const, id: "conn-new" }),
  );
  const checkConnection = vi.fn<SettingsActions["checkConnection"]>(() =>
    Promise.resolve({ ok: false as const, reason: "unauthorized" }),
  );
  const checkTrackerKey = vi.fn<SettingsActions["checkTrackerKey"]>(() =>
    Promise.resolve({
      ok: true as const,
      check: { organizationName: "Globex", userName: "Kim" },
    }),
  );
  const actions: SettingsActions = {
    saveGeneral: ok,
    saveBrief: ok,
    saveSwarm: ok,
    addProject: ok,
    removeProject: ok,
    saveMapping: ok,
    saveInProgress: ok,
    saveLabel: ok,
    saveConnection,
    checkConnection,
    checkTrackerKey,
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
    checkWebhookAddress,
    turnOffWebhook: ok,
  };
  return { actions, checkWebhookAddress, saveConnection, checkConnection, checkTrackerKey };
}

let container: HTMLDivElement;
let root: Root;

function draw(
  page: Pick<SettingsPage, "install">,
  actions: SettingsActions,
  openConnection: (id: string) => void = () => {},
) {
  act(() => {
    root.render(
      <IntlProvider
        locale={defaultLocale}
        messages={{ ...appMessages, ...settingsMessages }}
        timeZone={DEFAULT_TIME_ZONE}
      >
        <ConnectionsScreen
          page={page}
          setup={{ funnel: null }}
          github={undefined}
          actions={actions}
          renderLink={plainSettingsLink(undefined)}
          openConnection={openConnection}
          nav={null}
        />
      </IntlProvider>,
    );
  });
}

function buttonLabelled(label: string): HTMLButtonElement {
  const button = document.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
  if (button === null) throw new Error(`${label} 버튼이 없다`);
  return button;
}

function type(name: string, value: string) {
  const input = document.querySelector<HTMLInputElement>(`input[name="${name}"]`);
  if (input === null) throw new Error(`${name} 칸이 없다`);
  act(() => {
    Reflect.set(HTMLInputElement.prototype, "value", value, input);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

async function submit(name: string) {
  const form = document.querySelector(`input[name="${name}"]`)?.closest("form");
  if (form === null || form === undefined) throw new Error(`${name} 폼이 없다`);
  await act(async () => {
    form.requestSubmit();
    await Promise.resolve();
  });
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe("연결 페이지의 webhook 받을 주소(0214)", () => {
  it("맨 아래 함께 쓰는 설정에서 정하기를 누르고 주소를 넣으면 그 주소를 확인하고 저장한다", async () => {
    const { actions, checkWebhookAddress } = actionsSpy();
    draw(install(null), actions);
    const row = document.getElementById(WEBHOOK_ADDRESS_ROW_ID);
    expect(row?.textContent).toContain(settings.connections.webhookAddressNone);
    expect(row?.closest("section")?.id).toBe("shared");
    act(() => buttonLabelled(`${settings.connections.webhookAddress} 정하기`).click());
    type("webhookAddress", ADDRESS);
    await submit("webhookAddress");
    expect(checkWebhookAddress).toHaveBeenCalledWith({ address: ADDRESS });
  });
});

describe("연결 상자(0240)", () => {
  it("머리에 마지막 확인 결과 알약과 시각을 두고, 다시 확인 결과를 알약에 맞춘다", async () => {
    const { actions, checkConnection } = actionsSpy();
    draw(install(ADDRESS), actions);
    const box = document.getElementById("connection-conn-acme");
    expect(box?.textContent).toContain(settings.connections.status.unreachable);
    expect(box?.textContent).toContain("3분 전");

    await act(async () => {
      buttonLabelled("Acme 연결 다시 확인").click();
      await Promise.resolve();
    });
    expect(checkConnection).toHaveBeenCalledWith({ id: "conn-acme" });
    expect(box?.textContent).toContain(settings.credentials.error.tracker.unauthorized);

    draw(
      install(ADDRESS, [
        {
          ...connection,
          lastCheck: { result: "unauthorized", at: "2026-11-24T09:00:00.000Z", agoMs: 0 },
        },
      ]),
      actions,
    );
    expect(box?.textContent).toContain(settings.connections.status.unauthorized);
    draw(install(ADDRESS, [{ ...connection, lastCheck: null }]), actions);
    expect(box?.textContent).toContain(settings.connections.status.unchecked);
  });

  it("API 키 줄은 키 끝자리와 넣은 날짜를 보이지 않고, 바꾸기는 빈 비밀값 칸을 연다(F7)", async () => {
    const { actions, saveConnection } = actionsSpy();
    draw(install(ADDRESS), actions);
    const box = document.getElementById("connection-conn-acme");
    expect(box?.textContent).toContain(settings.connections.keySaved);
    expect(box?.textContent).not.toContain("7f2c");
    expect(box?.textContent).not.toContain("11월 20일");
    act(() => buttonLabelled("API 키 바꾸기").click());
    const key = document.querySelector<HTMLInputElement>('input[name="value"]');
    expect(key?.value).toBe("");
    expect(key?.type).toBe("password");
    expect(box?.textContent).not.toContain("7f2c");
    expect(box?.textContent?.match(/API 키/g)).toHaveLength(1);
    type("value", "lin_api_new");
    await submit("value");
    expect(saveConnection).toHaveBeenCalledWith({
      id: connection.id,
      apiKey: "lin_api_new",
      webhookSecret: "",
    });
  });

  it("이름 바꾸기를 연 채 같은 연결의 키 바꾸기를 열면 포커스는 키 칸에 남고, 이름 줄을 닫으면 메뉴로 돌아간다", () => {
    const { actions } = actionsSpy();
    draw(install(ADDRESS), actions);
    const menu = buttonLabelled("Acme 연결 메뉴");
    act(() => menu.click());
    const rename = [...document.querySelectorAll('[role="menuitem"]')].find(
      (item) => item.textContent === settings.connections.rename,
    );
    if (!(rename instanceof HTMLElement)) throw new Error("이름 바꾸기 메뉴가 없다");
    act(() => rename.click());
    const name = document.querySelector<HTMLInputElement>('input[name="value"]');
    expect(name?.value).toBe("Acme");
    act(() => buttonLabelled("API 키 바꾸기").click());
    const key = document.querySelector<HTMLInputElement>('input[name="value"]');
    expect(key?.type).toBe("password");
    expect(document.activeElement).toBe(key);

    act(() => {
      key?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    act(() => buttonLabelled("Acme 연결 메뉴").click());
    const again = [...document.querySelectorAll('[role="menuitem"]')].find(
      (item) => item.textContent === settings.connections.rename,
    );
    if (!(again instanceof HTMLElement)) throw new Error("이름 바꾸기 메뉴가 없다");
    act(() => again.click());
    const reopened = document.querySelector<HTMLInputElement>('input[name="value"]');
    act(() => {
      reopened?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(document.activeElement).toBe(buttonLabelled("Acme 연결 메뉴"));
  });

  it("webhook 줄의 켜기·설정 링크는 같은 줄 바꾸기와 같은 ghost 버튼 모양이고, 꺼져 있으면 켜기로 간다(F17)", () => {
    const { actions } = actionsSpy();
    draw(install(ADDRESS), actions);
    const link = document.querySelector<HTMLAnchorElement>('a[aria-label="Acme webhook 켜기"]');
    expect(link?.getAttribute("href")).toBe("/settings/connections/conn-acme");
    expect(link?.textContent).toBe(settings.connections.webhookOn);
    expect(link?.getAttribute("data-variant")).toBe("ghost");
    const change = buttonLabelled("API 키 바꾸기");
    expect(change.getAttribute("data-variant")).toBe("ghost");
    expect(link?.className).toBe(change.className.replace(/\s*$/u, ""));
  });
});

describe("연결 더하기 Sheet(0240)", () => {
  function openSheet() {
    const add = [...container.querySelectorAll("button")].find(
      (button) => button.textContent === settings.connections.add,
    );
    if (add === undefined) throw new Error("더하기 버튼이 없다");
    act(() => add.click());
    const dialog = document.querySelector('[role="dialog"]');
    if (dialog === null) throw new Error("Sheet 가 열리지 않았다");
    return dialog;
  }

  it("목록을 밀지 않고 오른쪽 Sheet 에 키·이름·webhook 세 단계를 연다", () => {
    const { actions } = actionsSpy();
    draw(install(ADDRESS), actions);
    const listBefore = container.querySelector("#linear")?.innerHTML;
    const dialog = openSheet();
    expect(container.querySelector("#linear")?.innerHTML).toBe(listBefore);
    expect(dialog.textContent).toContain(settings.connections.addLabel);
    const steps = [...dialog.querySelectorAll("ol > li")].map((step) => step.textContent ?? "");
    expect(steps).toHaveLength(3);
    expect(steps[0]).toContain(settings.connections.stepKey);
    expect(steps[1]).toContain(settings.connections.stepName);
    expect(steps[2]).toContain(settings.connections.stepWebhookLater);
    expect(dialog.querySelector('a[href^="https://linear.app"]')).not.toBeNull();
    expect(dialog.querySelector('input[name="apiKey"]')).not.toBeNull();
  });

  it("키를 붙여 넣으면 저장 전에 확인해 워크스페이스·계정을 알리고 이름을 채우고, 저장하고 webhook 켜기는 새 연결의 webhook 화면으로 간다", async () => {
    vi.useFakeTimers();
    const { actions, checkTrackerKey, saveConnection } = actionsSpy();
    const openConnection = vi.fn<(id: string) => void>();
    draw(install(ADDRESS), actions, openConnection);
    const dialog = openSheet();
    type("apiKey", "lin_api_globex_a91d");
    await act(async () => {
      vi.advanceTimersByTime(KEY_CHECK_DELAY_MS);
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(checkTrackerKey).toHaveBeenCalledWith({ apiKey: "lin_api_globex_a91d" });
    expect(saveConnection).not.toHaveBeenCalled();
    expect(dialog.textContent).toContain("Linear 워크스페이스 Globex의 Kim 계정으로 확인했어요");
    expect(dialog.textContent).toContain("••••a91d");
    expect(document.querySelector<HTMLInputElement>('input[name="name"]')?.value).toBe("Globex");
    expect(dialog.textContent).toContain(settings.connections.nameFilled);

    const webhook = [...dialog.querySelectorAll("button")].find((button) =>
      button.textContent?.startsWith(settings.connections.saveAndWebhook),
    );
    await act(async () => {
      webhook?.click();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(saveConnection).toHaveBeenCalledWith({
      name: "Globex",
      apiKey: "lin_api_globex_a91d",
      webhookSecret: "",
    });
    expect(openConnection).toHaveBeenCalledWith("conn-new");
    vi.useRealTimers();
  });

  it("키 없이 저장하면 키 칸 아래에 알리고 저장하지 않는다", async () => {
    const { actions, saveConnection } = actionsSpy();
    draw(install(ADDRESS), actions);
    const dialog = openSheet();
    await submit("apiKey");
    expect(dialog.querySelector('[role="alert"]')?.textContent).toBe(
      settings.credentials.keyRequired,
    );
    expect(saveConnection).not.toHaveBeenCalled();
  });
});
