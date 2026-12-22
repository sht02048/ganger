import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = fileURLToPath(new URL("..", import.meta.url));
const scannedDirs = ["apps/web/src", "packages/ui/src"];

const KNOWN_UNTIL_SCREEN_TICKETS = new Set([
  'apps/web/src/home/run-sheet.tsx: sending ? t("denying")',
  'apps/web/src/onboarding/onboarding-screen.tsx: recheck.sending ? ts("checking")',
  'apps/web/src/question/human-check-answer.tsx: sending === "confirmed" ? t("sending")',
  'apps/web/src/question/human-check-answer.tsx: sending === "changes-requested" ? t("sending")',
  'apps/web/src/settings/credential-forms.tsx: submit.sending ? t("connections.checking")',
  'apps/web/src/settings/credential-forms.tsx: submit.sending ? t("saving")',
  'apps/web/src/settings/github-auth.tsx: check.sending ? t("checking")',
  'apps/web/src/settings/log-section.tsx: making ? t("logs.making")',
  'apps/web/src/settings/notifications-page.tsx: view.deviceLink === "reconnecting" ? t("deviceLink.reconnecting")',
  'apps/web/src/settings/settings-screen.tsx: checking ? t("checking")',
  'apps/web/src/settings/settings-screen.tsx: submit.sending ? t("saving")',
  'apps/web/src/settings/updates-panel.tsx: view.check.kind === "checking" ? t("checking")',
  'apps/web/src/settings/workspace-brief.tsx: submit.sending ? t("saving")',
  'apps/web/src/tickets/assign-dialog.tsx: pending ? t("submitting")',
]);

const BUSY_CONDITION =
  /\b(?:sending|pending|busy|saving|checking|making|submitting|loading|running)\b/i;
const BUSY_KEY = /ing$/;
const LABEL_TERNARY =
  /^\{\s*([^{}?]+?)\s*\?\s*(\w+)\(\s*["'`]([^"'`]+)["'`][^{}]*?\)\s*:\s*\w+\(\s*["'`][^"'`]+["'`][^{}]*?\)\s*\}/;

function sourceFiles(dir: string): string[] {
  return readdirSync(join(root, dir), { withFileTypes: true }).flatMap((entry) => {
    const path = `${dir}/${entry.name}`;
    if (entry.isDirectory()) return sourceFiles(path);
    return entry.name.endsWith(".tsx") && !entry.name.includes(".test.") ? [path] : [];
  });
}

function openingTagEnd(source: string, from: number): number {
  let depth = 0;
  for (let index = from; index < source.length; index += 1) {
    const char = source[index];
    if (char === "{") depth += 1;
    else if (char === "}") depth -= 1;
    else if (char === ">" && depth === 0 && source[index - 1] !== "=") return index;
  }
  return -1;
}

function busyLabelTernaries(path: string, source: string): string[] {
  const found: string[] = [];
  for (const match of source.matchAll(/<Button\b/g)) {
    const tagEnd = openingTagEnd(source, match.index + "<Button".length);
    if (tagEnd < 0 || source[tagEnd - 1] === "/") continue;
    const close = source.indexOf("</Button>", tagEnd);
    if (close < 0) continue;
    const children = source.slice(tagEnd + 1, close);
    for (let index = children.indexOf("{"); index >= 0; index = children.indexOf("{", index + 1)) {
      const ternary = LABEL_TERNARY.exec(children.slice(index));
      if (ternary === null) continue;
      const [, condition = "", translator = "", key = ""] = ternary;
      const lastKey = key.split(".").at(-1) ?? key;
      if (!BUSY_CONDITION.test(condition) && !BUSY_KEY.test(lastKey)) continue;
      found.push(`${path}: ${condition.trim()} ? ${translator}("${key}")`);
    }
  }
  return found;
}

describe("Button 바쁜 글(C10)", () => {
  it("바쁜 동안 Button 글을 삼항으로 바꾸는 패턴을 찾는다", () => {
    const sample = [
      '<Button variant="primary" onClick={() => save()} disabled={sending}>',
      '  {sending ? t("saving") : t("save")}',
      "</Button>",
      '<Button onClick={() => toggle()}>{shown ? t("hide") : t("show")}</Button>',
      '<Button busy={{ active: sending, label: t("saving") }}>{t("save")}</Button>',
    ].join("\n");
    expect(busyLabelTernaries("sample.tsx", sample)).toEqual(['sample.tsx: sending ? t("saving")']);
  });

  it("새 화면은 글을 바꾸지 않고 Button busy 로 두 글을 겹친다", () => {
    const found = scannedDirs
      .flatMap(sourceFiles)
      .flatMap((path) =>
        busyLabelTernaries(
          relative(root, join(root, path)),
          readFileSync(join(root, path), "utf8"),
        ),
      );
    expect(found.length).toBeGreaterThan(0);
    expect(found.filter((entry) => !KNOWN_UNTIL_SCREEN_TICKETS.has(entry))).toEqual([]);
  });
});
