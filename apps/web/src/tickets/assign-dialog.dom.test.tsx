// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import type { Root } from "react-dom/client";
import { IntlProvider } from "use-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AssignResult } from "@ganger/app/tickets/assign";
import type { AssignDefaults, TicketView } from "@ganger/app/tickets/model";
import type { ToastActionOptions } from "@ganger/ui";
import { DEFAULT_TIME_ZONE } from "@ganger/app/time-zone";
import { appMessages, defaultLocale } from "../i18n";
import { AssignDialog } from "./assign-dialog";
import { ticketsMessages } from "./messages";

interface ShownToast {
  message: string;
  options?: { action: ToastActionOptions };
}

const toasts = vi.hoisted((): ShownToast[] => []);
vi.mock("@ganger/ui", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@ganger/ui")>();
  return {
    ...actual,
    showToast: (message: string, options?: { action: ToastActionOptions }) => {
      toasts.push(options === undefined ? { message } : { message, options });
    },
  };
});

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
Object.assign(Element.prototype, { getAnimations: () => [], scrollIntoView: () => {} });
Object.assign(globalThis, {
  ResizeObserver: class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
});

const messages = ticketsMessages.tickets;
const defaults: AssignDefaults = {
  runnerProject: "github:acme/web",
  agent: "claude",
  repos: [{ id: "github:acme/web", name: "acme/web", isDefault: true, label: null }],
};
const ticket: TicketView = {
  id: "conn-acme:ACME-6",
  connection: "conn-acme",
  key: "ACME-6",
  title: "Sixth ticket",
  url: null,
  trackerProject: { id: "tp-web", name: "Web" },
  trackerState: { name: "Todo", category: "unstarted" },
  priority: "none",
  ancestors: [],
  isParentIssue: false,
  blockerWait: null,
  waitingTickets: [],
  labels: [],
  lastRun: null,
  runCount: 0,
  mapping: defaults,
  assignability: { kind: "ready", defaults },
};

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  toasts.length = 0;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function buttonNamed(name: string): HTMLButtonElement {
  const found = [...document.querySelectorAll("button")].find(
    (button) => button.textContent?.trim().startsWith(name) === true,
  );
  if (found === undefined) throw new Error(`no button ${name}`);
  return found;
}

describe("할당 대화상자(GAN-124 D6·D14)", () => {
  it("할당하는 동안 주 버튼은 busy로 폭을 지키고, 끝나면 진행 중에서 보기 행동이 있는 토스트를 띄운다", async () => {
    let finish: (result: AssignResult) => void = () => {};
    const onShowInProgress = vi.fn<() => void>();
    act(() => {
      root.render(
        <IntlProvider
          locale={defaultLocale}
          messages={{ ...appMessages, ...ticketsMessages }}
          timeZone={DEFAULT_TIME_ZONE}
        >
          <AssignDialog
            ticket={ticket}
            defaults={defaults}
            runners={[
              {
                id: "runner-a",
                name: "runner-a",
                online: true,
                assignmentBlocked: false,
                projects: ["github:acme/web"],
                blockedProjects: [],
                free: 1,
                usageLimits: [],
              },
            ]}
            agents={["claude"]}
            triggerLabel={messages.row.assign}
            onAssign={() =>
              new Promise<AssignResult>((resolve) => {
                finish = resolve;
              })
            }
            onAssigned={() => {}}
            onShowInProgress={onShowInProgress}
          />
        </IntlProvider>,
      );
    });
    act(() => buttonNamed(messages.row.assign).click());
    const dialog = document.querySelector('[role="dialog"]');
    if (dialog === null) throw new Error("no dialog");
    const submit = [...dialog.querySelectorAll("button")].find(
      (button) => button.getAttribute("data-variant") === "primary",
    );
    if (submit === undefined) throw new Error("no submit");
    act(() => submit.click());
    expect(submit.getAttribute("aria-busy")).toBe("true");
    expect(submit.textContent).toContain(messages.assign.submit);
    expect(submit.textContent).toContain(messages.assign.submitting);

    await act(async () => {
      finish({ ok: true, runId: "run-1" });
      await Promise.resolve();
    });
    expect(toasts).toHaveLength(1);
    const [shown] = toasts;
    expect(shown?.message).toBe("ACME-6 티켓을 할당했어요");
    expect(shown?.options?.action.label).toBe(messages.assign.showInProgress);
    shown?.options?.action.onAction();
    expect(onShowInProgress).toHaveBeenCalledOnce();
  });
});
