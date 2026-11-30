// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import type { Root } from "react-dom/client";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Menu, MenuItem, PickerPopover } from "./index";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
Object.assign(Element.prototype, { getAnimations: () => [] });
Object.assign(Element.prototype, { scrollIntoView: () => {} });
Object.assign(globalThis, {
  ResizeObserver: class {
    observe() {}
    disconnect() {}
  },
});

let root: Root | undefined;
let host: HTMLDivElement | undefined;

function mount(node: ReactNode): HTMLDivElement {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root?.render(node));
  return host;
}

async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
}

async function click(target: Element) {
  await act(async () => {
    target.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
    target.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    target.dispatchEvent(new MouseEvent("pointerup", { bubbles: true }));
    target.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
    target.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
  await settle();
}

async function press(target: Element, key: string) {
  await act(async () => {
    target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
  });
  await settle();
}

function button(name: string): HTMLButtonElement {
  const found = [...document.querySelectorAll("button")].find(
    (node) => node.getAttribute("aria-label") === name || node.textContent === name,
  );
  if (found === undefined) throw new Error(`no button ${name}`);
  return found;
}

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  document.body.innerHTML = "";
});

function picker(onPick: (value: string) => void) {
  return (
    <PickerPopover
      trigger="+ 저장소 더하기"
      searchLabel="저장소 찾기"
      searchPlaceholder="저장소 이름으로 찾기"
      groups={[
        {
          id: "similar",
          label: "이름이 비슷해요",
          options: [{ value: "r-web", label: "web", detail: "acme/web" }],
        },
        { id: "empty", label: "Globex", options: [] },
        {
          id: "acme",
          label: "Acme",
          options: [{ value: "r-api", label: "api", detail: "acme/api" }],
        },
      ]}
      empty="맞는 저장소가 없어요"
      footer={<a href="/runners?ws=acme">Runners에서 러너에 더하기</a>}
      onPick={onPick}
    />
  );
}

describe("PickerPopover(0239)", () => {
  it("닫힌 채 보조 버튼 모양 트리거만 보인다", () => {
    const html = mount(picker(() => {}));
    const trigger = button("+ 저장소 더하기");
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(trigger.hasAttribute("data-variant")).toBe(false);
    expect(html.ownerDocument.body.textContent).not.toContain("이름이 비슷해요");
  });

  it("열면 찾기 칸에 포커스가 가고, 옵션이 없는 묶음은 그리지 않으며, 바닥 링크를 그린다", async () => {
    mount(picker(() => {}));
    await click(button("+ 저장소 더하기"));
    const search = document.querySelector("[data-picker-search]");
    expect(search).not.toBeNull();
    expect(document.activeElement).toBe(search);
    const text = document.body.textContent ?? "";
    expect(text).toContain("이름이 비슷해요");
    expect(text).toContain("Acme");
    expect(text).not.toContain("Globex");
    expect(text).toContain("acme/api");
    expect(document.querySelector('a[href="/runners?ws=acme"]')).not.toBeNull();
  });

  it("Enter 로 강조된 옵션을 고르고 닫는다", async () => {
    const onPick = vi.fn<(value: string) => void>();
    mount(picker(onPick));
    await click(button("+ 저장소 더하기"));
    const search = document.querySelector("[data-picker-search]");
    if (search === null) throw new Error("no search");
    await press(search, "ArrowDown");
    await press(search, "Enter");
    expect(onPick).toHaveBeenCalledTimes(1);
    expect(["r-web", "r-api"]).toContain(onPick.mock.calls[0]?.[0]);
    expect(document.querySelector("[data-picker-search]")).toBeNull();
  });

  it("Esc 는 고르지 않고 닫으며 이벤트를 바깥으로 넘기지 않는다", async () => {
    const onPick = vi.fn<(value: string) => void>();
    const outside = vi.fn<() => void>();
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape") outside();
    });
    mount(picker(onPick));
    await click(button("+ 저장소 더하기"));
    const search = document.querySelector("[data-picker-search]");
    if (search === null) throw new Error("no search");
    await press(search, "Escape");
    expect(onPick).not.toHaveBeenCalled();
    expect(outside).not.toHaveBeenCalled();
    expect(document.querySelector("[data-picker-search]")).toBeNull();
  });
});

describe("MenuItem tone(0239)", () => {
  it("tone=danger 인 항목에만 data-tone 을 붙이고, 다른 항목은 그대로다", async () => {
    mount(
      <Menu variant="icon" label="api 줄 메뉴" trigger="…">
        <MenuItem value="default">기본으로 바꾸기</MenuItem>
        <MenuItem value="remove" tone="danger">
          빼기
        </MenuItem>
      </Menu>,
    );
    await click(button("api 줄 메뉴"));
    const items = [...document.querySelectorAll('[role="menuitem"]')];
    const remove = items.find((item) => item.textContent === "빼기");
    const other = items.find((item) => item.textContent === "기본으로 바꾸기");
    expect(remove?.getAttribute("data-tone")).toBe("danger");
    expect(other).toBeDefined();
    expect(other?.hasAttribute("data-tone")).toBe(false);
  });
});
