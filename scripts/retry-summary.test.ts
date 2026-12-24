import { describe, expect, it } from "vitest";

import { parseVitestJsonReport, summarizeRetriedPasses } from "./retry-summary.ts";

const test = (title: string, status: string, failures: number, ancestorTitles: string[] = []) => ({
  ancestorTitles,
  title,
  status,
  failureMessages: Array.from({ length: failures }, () => "AssertionError"),
});
const report = (...tests: ReturnType<typeof test>[]) => ({
  testResults: [{ name: "/repo/e2e/src/home.test.ts", assertionResults: tests }],
});

describe("summarizeRetriedPasses", () => {
  it("lists only the tests that failed first and passed on the retry", () => {
    const summary = summarizeRetriedPasses(
      report(
        test("passes on retry", "passed", 1, ["Dashboard", "panel"]),
        test("passes at once", "passed", 0),
        test("fails every time", "failed", 2),
        test("is skipped", "skipped", 0),
      ),
      "/repo",
    );
    expect(summary).toBe(
      [
        "## 다시 돌려 통과한 시험",
        "",
        "```text",
        "e2e/src/home.test.ts > Dashboard > panel > passes on retry",
        "```",
        "",
      ].join("\n"),
    );
  });

  it("returns an empty string when no test passed on a retry", () => {
    const tests = report(test("passes at once", "passed", 0), test("fails", "failed", 2));
    expect(summarizeRetriedPasses(tests, "/repo")).toBe("");
  });
});

describe("parseVitestJsonReport", () => {
  it("rejects a report without test results", () => {
    expect(() => parseVitestJsonReport({ success: true })).toThrow(/testResults/);
  });
});
