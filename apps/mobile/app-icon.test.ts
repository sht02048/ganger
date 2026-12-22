import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";

const iosIcon = z
  .object({ expo: z.object({ ios: z.object({ icon: z.string() }) }) })
  .parse(JSON.parse(readFileSync(join(import.meta.dirname, "app.json"), "utf8"))).expo.ios.icon;

const iconDocument = z
  .object({
    groups: z.array(
      z.object({ layers: z.array(z.object({ "image-name": z.string(), name: z.string() })) }),
    ),
    "supported-platforms": z.object({ squares: z.array(z.string()) }),
  })
  .parse(JSON.parse(readFileSync(join(import.meta.dirname, iosIcon, "icon.json"), "utf8")));

const layerFiles = iconDocument.groups.flatMap((group) =>
  group.layers.map((layer) => layer["image-name"]),
);

describe("iOS 앱 아이콘(GAN-65)", () => {
  it("app.json 의 ios.icon 이 assets 의 Icon Composer 문서를 가리킨다", () => {
    expect(iosIcon).toBe("./assets/AppIcon.icon");
  });

  it("icon.json 의 supported-platforms 에 iOS 가 있다", () => {
    expect(iconDocument["supported-platforms"].squares).toContain("iOS");
  });

  it("몸통·마우스피스 레이어가 있다", () => {
    expect([...layerFiles].sort()).toEqual(["body.svg", "mouthpiece.svg"]);
  });

  it.each(layerFiles)("레이어 %s 파일이 Assets 에 있다", (file) => {
    const path = join(import.meta.dirname, iosIcon, "Assets", file);
    expect(existsSync(path)).toBe(true);
    expect(readFileSync(path, "utf8")).toMatch(/^<svg /);
  });
});
