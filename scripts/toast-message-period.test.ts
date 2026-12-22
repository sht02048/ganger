import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = fileURLToPath(new URL("..", import.meta.url));
const sourceDir = "apps/web/src";
const messagesDir = "apps/web/messages/ko";

const TOAST_CALLS = [/\bshowToast\(/g, /\.run\(/g];
const TRANSLATOR = /\bconst (\w+) = useTranslations\(\s*(?:"([^"]*)")?\s*\)/g;
const TRANSLATED_KEY = /\b(\w+)\(\s*(?:"([^"]+)"|`([^`]+)`)/g;

function sourceFiles(dir: string): string[] {
  return readdirSync(join(root, dir), { withFileTypes: true }).flatMap((entry) => {
    const path = `${dir}/${entry.name}`;
    if (entry.isDirectory()) return sourceFiles(path);
    const source = /\.tsx?$/.test(entry.name) && !entry.name.includes(".test.");
    return source ? [path] : [];
  });
}

function argumentsAt(source: string, open: number): string {
  let depth = 0;
  for (let index = open; index < source.length; index += 1) {
    const char = source[index];
    if (char === "(") depth += 1;
    else if (char === ")") {
      depth -= 1;
      if (depth === 0) return source.slice(open + 1, index);
    }
  }
  return "";
}

function toastKeys(source: string): string[] {
  const translators = [...source.matchAll(TRANSLATOR)].map((match) => ({
    at: match.index,
    name: match[1] ?? "",
    namespace: match[2] ?? "",
  }));
  const namespaceBefore = (name: string, at: number) =>
    translators.findLast((translator) => translator.name === name && translator.at < at)?.namespace;
  const keys: string[] = [];
  for (const call of TOAST_CALLS) {
    for (const match of source.matchAll(call)) {
      const args = argumentsAt(source, match.index + match[0].length - 1);
      for (const [, translator = "", plain, template] of args.matchAll(TRANSLATED_KEY)) {
        const namespace = namespaceBefore(translator, match.index);
        if (namespace === undefined) continue;
        const key = plain ?? template?.replace(/\$\{[^}]*\}/g, "*") ?? "";
        keys.push(namespace === "" ? key : `${namespace}.${key}`);
      }
    }
  }
  return keys;
}

function messagesAt(key: string): string[] {
  const [file = "", ...rest] = key.split(".");
  const pattern = new RegExp(
    `^${rest.map((part) => part.replace(/[.+?^$()|[\]\\]/g, "\\$&").replace(/\*/g, "[^.]+")).join("\\.")}(?:\\.|$)`,
  );
  const leaves = (value: unknown, path: string): Array<[string, string]> =>
    typeof value === "string"
      ? [[path, value]]
      : typeof value === "object" && value !== null
        ? Object.entries(value).flatMap(([name, child]) =>
            leaves(child, path === "" ? name : `${path}.${name}`),
          )
        : [];
  const file_ = readFileSync(join(root, messagesDir, `${file}.json`), "utf8");
  return leaves(JSON.parse(file_), "")
    .filter(([path]) => rest.length === 0 || pattern.test(path))
    .map(([, message]) => message);
}

describe("토스트 문장 끝(L28)", () => {
  const keys = [
    ...new Set(
      sourceFiles(sourceDir).flatMap((path) => toastKeys(readFileSync(join(root, path), "utf8"))),
    ),
  ];

  it("showToast 와 저장 피드백(.run)에 넘기는 메시지 키를 찾는다", () => {
    expect(keys).toContain("tickets.reread.done");
    expect(keys).toContain("home.control.*Rejected");
    for (const key of keys) expect([key, messagesAt(key).length > 0]).toEqual([key, true]);
  });

  it("토스트 문구는 마침표로 끝나지 않는다", () => {
    const withPeriod = keys.flatMap((key) =>
      messagesAt(key)
        .filter((message) => /[.。]\s*$/.test(message))
        .map((message) => `${key}: ${message}`),
    );
    expect(withPeriod).toEqual([]);
  });
});
