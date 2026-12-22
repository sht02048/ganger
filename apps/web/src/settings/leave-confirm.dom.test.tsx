// @vitest-environment jsdom
import { DEFAULT_TIME_ZONE } from "@ganger/app/time-zone";
import { act } from "react";
import { createRoot } from "react-dom/client";
import type { Root } from "react-dom/client";
import { IntlProvider } from "use-intl";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import settings from "../../messages/ko/settings.json" with { type: "json" };
import { appMessages, defaultLocale } from "../i18n";
import { settingsMessages } from "./messages";
import { LeaveConfirmDialog, type LeaveSubject } from "./row-state";

Object.assign(Element.prototype, { getAnimations: () => [], scrollIntoView: () => {} });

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

async function draw(blockedReason: string | null, subject: LeaveSubject | null) {
  act(() => {
    root.render(
      <IntlProvider
        locale={defaultLocale}
        messages={{ ...appMessages, ...settingsMessages }}
        timeZone={DEFAULT_TIME_ZONE}
      >
        <LeaveConfirmDialog
          open
          saving={false}
          blockedReason={blockedReason}
          subject={subject}
          onChoose={() => {}}
        />
      </IntlProvider>,
    );
  });
  await act(async () => {
    await Promise.resolve();
  });
  const dialog = document.querySelector<HTMLElement>('[role="dialog"]');
  if (dialog === null) throw new Error("확인 대화상자가 없다");
  return dialog;
}

function buttonsOf(dialog: HTMLElement): string[] {
  return [...dialog.querySelectorAll("button")].map((button) => button.textContent ?? "");
}

describe("떠나기 확인 본문(GAN-147 T3·T4)", () => {
  it("고친 줄이 하나면 그 줄 이름을 넣어 저장하고 옮길지 묻는다", async () => {
    const dialog = await draw(null, { kind: "one", label: settings.workspace.maxRun });
    expect(dialog.textContent).toContain("최대 실행 시간을 저장하고 옮길까요?");
    expect(buttonsOf(dialog)).toEqual([
      settings.leave.keep,
      settings.leave.discard,
      expect.stringMatching(new RegExp(`^${settings.leave.save}`, "u")),
    ]);
  });

  it("줄 이름의 받침에 따라 을·를을 붙인다", async () => {
    const dialog = await draw(null, { kind: "one", label: "모델" });
    expect(dialog.textContent).toContain("모델을 저장하고 옮길까요?");
    const noFinal = await draw(null, { kind: "one", label: "에이전트 지시" });
    expect(noFinal.textContent).toContain("에이전트 지시를 저장하고 옮길까요?");
  });

  it("고친 줄이 여럿이면 고친 값의 개수를 말한다", async () => {
    const dialog = await draw(null, { kind: "many", count: 2 });
    expect(dialog.textContent).toContain("고친 값 2개를 저장하고 옮길까요?");
  });

  it("줄 이름을 모르면 고친 값을 저장하고 옮길지 묻는다", async () => {
    const dialog = await draw(null, { kind: "one", label: null });
    expect(dialog.textContent).toContain(settings.leave.body);
  });

  it("저장할 수 없으면 저장을 묻지 않고 이유와 결과를 말하며 저장 버튼을 보이지 않는다", async () => {
    const dialog = await draw(settings.leave.needAgent, { kind: "one", label: null });
    expect(dialog.textContent).toContain(
      "에이전트를 고르면 저장할 수 있어요. 지금 옮기면 고친 값은 버려져요.",
    );
    expect(dialog.textContent).not.toContain(settings.leave.body);
    expect(buttonsOf(dialog)).toEqual([settings.leave.keep, settings.leave.discard]);
  });
});
