import { globSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const root = resolve(import.meta.dirname, "..");
const sources = ["apps/web/src", "apps/desktop/src", "apps/mobile/src", "packages/*/src"];

const allowed = [
  "apps/mobile/src/design/brand.tsx",
  "packages/ui/src/components/brand.tsx",
  "packages/ui/src/components/dependency-graph.tsx",
  "packages/ui/src/components/issue-state-icon.tsx",
  "packages/ui/src/components/qr-code.tsx",
  "packages/ui/src/components/team-map.tsx",
];

const files = globSync(
  sources.map((dir) => `${dir}/**/*.tsx`),
  { cwd: root },
)
  .map((file) => file.replaceAll("\\", "/"))
  .filter((file) => !file.endsWith(".test.tsx"));

describe("손으로 그린 SVG(GAN-33, GAN-34, MIN-264)", () => {
  it("앱과 패키지의 소스를 실제로 읽는다", () => {
    for (const path of [
      "apps/web/src/shell/nav-icons.tsx",
      "apps/desktop/src/renderer/icons.tsx",
      "apps/mobile/src/design/icons.tsx",
      "packages/ui/src/components/icons.tsx",
    ]) {
      expect(files).toContain(path);
    }
  });

  it("브랜드·QR 코드·의존성 그래프·스웜 지도·Linear 상태 링 밖에서는 <svg·react-native-svg 를 직접 쓰지 않는다", () => {
    const drawn = files.filter((file) =>
      /<svg\b|"react-native-svg/.test(readFileSync(join(root, file), "utf8")),
    );
    expect(drawn.toSorted()).toEqual(allowed);
  });
});
