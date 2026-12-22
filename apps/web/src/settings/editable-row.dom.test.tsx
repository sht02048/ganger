// @vitest-environment jsdom
import { DEFAULT_TIME_ZONE } from "@ganger/app/time-zone";
import { StrictMode, act } from "react";
import { createRoot } from "react-dom/client";
import type { Root } from "react-dom/client";
import { IntlProvider } from "use-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import settings from "../../messages/ko/settings.json" with { type: "json" };
import { appMessages, defaultLocale } from "../i18n";
import { SAVED_FADE_MS, SAVED_VISIBLE_MS } from "@ganger/ui";
import { warnAboutUnsavedEdits } from "./blocked-editor";
import { EditableRow, type EditableRowProps } from "./editable-row";
import { settingsMessages } from "./messages";
import { parseMinutes } from "./workspace-pages";
import { EditorProvider } from "./row-state";
import type { ActionResult } from "./settings-screen";

Object.assign(Element.prototype, { getAnimations: () => [], scrollIntoView: () => {} });

let container: HTMLDivElement;
let root: Root;

function draw(rows: ReadonlyArray<EditableRowProps>, strict = false) {
  const tree = (
    <IntlProvider
      locale={defaultLocale}
      messages={{ ...appMessages, ...settingsMessages }}
      timeZone={DEFAULT_TIME_ZONE}
    >
      <EditorProvider>
        {rows.map((row) => (
          <EditableRow key={row.editId} {...row} />
        ))}
      </EditorProvider>
    </IntlProvider>
  );
  act(() => {
    root.render(strict ? <StrictMode>{tree}</StrictMode> : tree);
  });
}

function nameRow(save: EditableRowProps["save"]): EditableRowProps {
  return {
    editId: "name",
    id: "name-row",
    label: settings.workspace.name,
    value: "Acme",
    input: { kind: "text" },
    initial: "Acme",
    validate: (value) => (value.trim() === "" ? settings.workspace.nameInvalid : null),
    save,
  };
}

function maxRunRow(save: EditableRowProps["save"]): EditableRowProps {
  return {
    editId: "max-run",
    id: "max-run-row",
    label: settings.workspace.maxRun,
    value: "120분",
    input: { kind: "number", unit: settings.workspace.maxRunUnit },
    initial: "120",
    validate: (value) => (parseMinutes(value) === null ? settings.workspace.maxRunInvalid : null),
    save,
  };
}

function row(id: string): HTMLElement {
  const found = document.getElementById(id);
  if (found === null) throw new Error(`${id} 줄이 없다`);
  return found;
}

function button(scope: HTMLElement, name: string): HTMLButtonElement {
  const found = [...scope.querySelectorAll("button")].find(
    (candidate) => candidate.getAttribute("aria-label") === name || candidate.textContent === name,
  );
  if (found === undefined) throw new Error(`${name} 버튼이 없다`);
  return found;
}

function input(scope: HTMLElement): HTMLInputElement {
  const found = scope.querySelector("input");
  if (found === null) throw new Error("입력칸이 없다");
  return found;
}

function type(field: HTMLInputElement, value: string) {
  act(() => {
    Reflect.set(HTMLInputElement.prototype, "value", value, field);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

function press(field: HTMLElement, key: string) {
  act(() => {
    field.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
  });
}

async function pressEnter(field: HTMLInputElement) {
  await act(async () => {
    field.form?.requestSubmit();
    await Promise.resolve();
  });
}

function submitButton(scope: HTMLElement): HTMLButtonElement {
  const found = scope.querySelector<HTMLButtonElement>('button[type="submit"]');
  if (found === null) throw new Error("저장 버튼이 없다");
  return found;
}

function alertText(scope: HTMLElement): string | null {
  const shown = [...scope.querySelectorAll('[role="alert"]')].filter(
    (alert) => (alert.textContent ?? "") !== "" && alert.closest('[aria-hidden="true"]') === null,
  );
  return shown[0]?.textContent ?? null;
}

function status(scope: HTMLElement): string {
  return scope.querySelector('[role="status"]')?.textContent ?? "";
}

async function leaveDialog(): Promise<HTMLElement> {
  await act(async () => {
    await Promise.resolve();
  });
  const dialog = document.querySelector<HTMLElement>('[role="dialog"]');
  if (dialog === null) throw new Error("확인 대화상자가 없다");
  return dialog;
}

async function chooseLeave(name: string) {
  const dialog = await leaveDialog();
  const choice = [...dialog.querySelectorAll("button")].find(
    (b) => b.textContent?.startsWith(name) === true,
  );
  if (choice === undefined) throw new Error(`${name} 버튼이 없다`);
  await act(async () => {
    choice.click();
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
}

function deferred() {
  let resolve: (result: ActionResult) => void = () => {};
  const promise = new Promise<ActionResult>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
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

describe("공통 바꾸기 줄(0240)", () => {
  it("보기 줄은 라벨·값·바꾸기이고, 바꾸는 동안에도 라벨 자리를 지키고 값 자리에 입력칸과 [닫기][저장]을 둔다", () => {
    draw([nameRow(() => Promise.resolve({ ok: true }))]);
    const closed = row("name-row");
    expect(closed.textContent).toContain("이름");
    expect(closed.textContent).toContain("Acme");
    expect(closed.querySelector("input")).toBeNull();
    const labelBefore = closed.firstElementChild?.textContent;

    act(() => button(closed, "이름 바꾸기").click());
    const open = row("name-row");
    expect(open.tagName).toBe("FORM");
    expect(open.firstElementChild?.textContent).toBe(labelBefore);
    const field = input(open);
    expect(document.activeElement).toBe(field);
    expect(field.value).toBe("Acme");
    expect(open.querySelector(`label[for="${field.id}"]`)?.textContent).toBe("이름");
    const buttons = [...open.querySelectorAll("button")];
    expect(buttons.at(-2)?.textContent).toBe(settings.close);
    expect(buttons.at(-1)).toBe(submitButton(open));
    expect(submitButton(open).textContent).toContain(settings.save);
  });

  it("Enter 로 저장하면 저장 중에는 확인 라벨을 띄우고, 끝나면 닫고 바꾸기로 포커스를 돌리고 저장했어요를 잠깐 보인다", async () => {
    vi.useFakeTimers();
    const pending = deferred();
    const save = vi.fn<EditableRowProps["save"]>(() => pending.promise);
    draw([nameRow(save)]);
    act(() => button(row("name-row"), "이름 바꾸기").click());
    const field = input(row("name-row"));
    type(field, "Acme 메인");
    await pressEnter(field);

    expect(save).toHaveBeenCalledWith("Acme 메인");
    expect(submitButton(row("name-row")).getAttribute("aria-busy")).toBe("true");
    expect(status(row("name-row"))).toBe(settings.saving);

    await act(async () => {
      pending.resolve({ ok: true });
      await pending.promise;
    });
    const closed = row("name-row");
    expect(closed.querySelector("input")).toBeNull();
    expect(document.activeElement).toBe(button(closed, "이름 바꾸기"));
    expect(status(closed)).toBe(settings.status.saved);

    act(() => {
      vi.advanceTimersByTime(SAVED_VISIBLE_MS);
    });
    const fading = row("name-row").querySelector('[data-save-state="saved"]');
    expect(fading?.textContent).toBe(settings.status.saved);
    act(() => {
      vi.advanceTimersByTime(SAVED_FADE_MS);
    });
    expect(status(row("name-row"))).toBe("");
  });

  it("저장하는 동안에는 닫기와 Esc 로 닫지 않고, 저장이 끝나야 닫는다", async () => {
    const pending = deferred();
    draw([nameRow(() => pending.promise)]);
    act(() => button(row("name-row"), "이름 바꾸기").click());
    const field = input(row("name-row"));
    type(field, "Acme 메인");
    await pressEnter(field);
    expect(button(row("name-row"), settings.close).disabled).toBe(true);
    press(field, "Escape");
    expect(row("name-row").querySelector("input")).not.toBeNull();
    await act(async () => {
      pending.resolve({ ok: true });
      await pending.promise;
    });
    expect(row("name-row").querySelector("input")).toBeNull();
  });

  it("StrictMode 에서 효과를 두 번 돌려도 저장이 끝나면 닫는다", async () => {
    draw([nameRow(() => Promise.resolve({ ok: true }))], true);
    act(() => button(row("name-row"), "이름 바꾸기").click());
    const field = input(row("name-row"));
    type(field, "Acme 메인");
    await pressEnter(field);
    await act(async () => {
      await Promise.resolve();
    });
    expect(row("name-row").querySelector("input")).toBeNull();
  });

  it("Esc 와 닫기는 저장하지 않고 닫고 바꾸기로 포커스를 돌린다", () => {
    const save = vi.fn<EditableRowProps["save"]>(() => Promise.resolve({ ok: true }));
    draw([nameRow(save)]);
    act(() => button(row("name-row"), "이름 바꾸기").click());
    type(input(row("name-row")), "버릴 이름");
    press(input(row("name-row")), "Escape");
    expect(row("name-row").querySelector("input")).toBeNull();
    expect(document.activeElement).toBe(button(row("name-row"), "이름 바꾸기"));

    act(() => button(row("name-row"), "이름 바꾸기").click());
    act(() => button(row("name-row"), settings.close).click());
    expect(row("name-row").querySelector("input")).toBeNull();
    expect(save).not.toHaveBeenCalled();
  });

  it("고칠 값이면 입력칸 바로 아래 한 줄로 알리고 입력칸에 잇고, 저장이 거절되면 그 이유를 같은 자리에 보인다", async () => {
    const save = vi.fn<EditableRowProps["save"]>(() =>
      Promise.resolve({ ok: false, reason: "network" }),
    );
    draw([nameRow(save)]);
    act(() => button(row("name-row"), "이름 바꾸기").click());
    const field = input(row("name-row"));
    type(field, " ");
    await pressEnter(field);
    expect(alertText(row("name-row"))).toBe(settings.workspace.nameInvalid);
    expect(field.getAttribute("aria-invalid")).toBe("true");
    const describedBy = field.getAttribute("aria-describedby") ?? "";
    expect(document.getElementById(describedBy)?.textContent).toBe(settings.workspace.nameInvalid);
    expect(save).not.toHaveBeenCalled();

    type(field, "Acme 2");
    expect(alertText(row("name-row"))).toBeNull();
    await act(async () => {
      field.form?.requestSubmit();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(alertText(row("name-row"))).toBe(settings.remoteError.network);
    expect(document.activeElement).toBe(input(row("name-row")));
  });

  it("숫자 칸은 단위를 옆에 두고, 칸에서 나가도 저장하지 않는다", () => {
    const save = vi.fn<EditableRowProps["save"]>(() => Promise.resolve({ ok: true }));
    draw([maxRunRow(save)]);
    act(() => button(row("max-run-row"), "최대 실행 시간 바꾸기").click());
    const field = input(row("max-run-row"));
    expect(field.inputMode).toBe("numeric");
    expect(row("max-run-row").textContent).toContain(settings.workspace.maxRunUnit);
    type(field, "90");
    act(() => {
      field.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
      field.blur();
    });
    expect(save).not.toHaveBeenCalled();
    expect(input(row("max-run-row")).value).toBe("90");
  });

  it("한 줄을 바꾸는 동안 다른 줄을 열면 확인 대화상자를 띄우고, 계속 고치기는 그대로 두고 버리고 옮기기는 옮긴다(F13)", async () => {
    draw([
      nameRow(() => Promise.resolve({ ok: true })),
      maxRunRow(() => Promise.resolve({ ok: true })),
    ]);
    act(() => button(row("name-row"), "이름 바꾸기").click());
    type(input(row("name-row")), "Acme 메인");
    act(() => button(row("max-run-row"), "최대 실행 시간 바꾸기").click());
    const dialog = await leaveDialog();
    expect(dialog.textContent).toContain(settings.leave.title);
    const names = [...dialog.querySelectorAll("button")].map((b) => b.textContent ?? "");
    expect(names).toHaveLength(3);
    expect(names[0]).toBe(settings.leave.keep);
    expect(names[1]).toBe(settings.leave.discard);
    expect(names[2]?.startsWith(settings.leave.save)).toBe(true);
    expect(row("name-row").querySelector('[role="alert"]')).toBeNull();
    await chooseLeave(settings.leave.keep);
    expect(input(row("name-row")).value).toBe("Acme 메인");
    expect(row("max-run-row").querySelector("input")).toBeNull();

    act(() => button(row("max-run-row"), "최대 실행 시간 바꾸기").click());
    await leaveDialog();
    await chooseLeave(settings.leave.discard);
    expect(row("name-row").querySelector("input")).toBeNull();
    expect(row("max-run-row").querySelector("input")).not.toBeNull();
  });

  it("Workspace 를 만든 뒤 옮길 때 버리고 옮기기를 고르면 한 번만 묻고 바로 옮긴다(F13)", async () => {
    draw([nameRow(() => Promise.resolve({ ok: true }))]);
    act(() => button(row("name-row"), "이름 바꾸기").click());
    type(input(row("name-row")), "Acme 메인");
    const moves: string[] = [];
    let asking = false;
    act(() => {
      asking = warnAboutUnsavedEdits(() => moves.push("moved"));
    });
    expect(asking).toBe(true);
    await chooseLeave(settings.leave.discard);
    expect(moves).toEqual(["moved"]);
    let again = true;
    act(() => {
      again = warnAboutUnsavedEdits(() => moves.push("again"));
    });
    expect(again).toBe(false);
  });

  it("확인 대화상자에서 저장을 고르면 고친 값을 저장하고 다른 줄을 연다(F13)", async () => {
    const save = vi.fn<EditableRowProps["save"]>(() => Promise.resolve({ ok: true }));
    draw([nameRow(save), maxRunRow(() => Promise.resolve({ ok: true }))]);
    act(() => button(row("name-row"), "이름 바꾸기").click());
    type(input(row("name-row")), "Acme 메인");
    act(() => button(row("max-run-row"), "최대 실행 시간 바꾸기").click());
    await leaveDialog();
    await chooseLeave(settings.leave.save);
    expect(save).toHaveBeenCalledWith("Acme 메인");
    expect(row("name-row").querySelector("input")).toBeNull();
    expect(row("max-run-row").querySelector("input")).not.toBeNull();
  });
});
