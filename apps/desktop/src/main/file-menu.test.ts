import { describe, expect, it } from "vitest";
import { fileMenu } from "./file-menu.js";

describe("파일 메뉴(MIN-232)", () => {
  it("창 닫기 하나만 두고 앞 창을 닫는 역할과 Cmd+W를 준다", () => {
    const menu = fileMenu({ label: "파일", closeWindowLabel: "창 닫기" });
    expect(menu.label).toBe("파일");
    expect(menu.submenu).toEqual([
      {
        id: "file-close-window",
        role: "close",
        label: "창 닫기",
        accelerator: "CommandOrControl+W",
      },
    ]);
  });
});
