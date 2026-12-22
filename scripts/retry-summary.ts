import { readFileSync } from "node:fs";
import { relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";

const vitestJsonReport = z.object({
  testResults: z.array(
    z.object({
      name: z.string(),
      assertionResults: z.array(
        z.object({
          ancestorTitles: z.array(z.string()),
          title: z.string(),
          status: z.string(),
          failureMessages: z.array(z.string()),
        }),
      ),
    }),
  ),
});

export type VitestJsonReport = z.infer<typeof vitestJsonReport>;

export function parseVitestJsonReport(value: unknown): VitestJsonReport {
  return vitestJsonReport.parse(value);
}

export function summarizeRetriedPasses(report: VitestJsonReport, root: string): string {
  const retriedPasses = report.testResults.flatMap((file) => {
    const path = relative(root, file.name).split(sep).join("/");
    return file.assertionResults
      .filter((test) => test.status === "passed" && test.failureMessages.length > 0)
      .map((test) => [path, ...test.ancestorTitles, test.title].join(" > "));
  });
  if (retriedPasses.length === 0) return "";
  return ["## 다시 돌려 통과한 시험", "", "```text", ...retriedPasses, "```", ""].join("\n");
}

function main(reportFile: string | undefined): void {
  if (reportFile === undefined) {
    throw new Error("usage: node scripts/retry-summary.ts <vitest-json-report>");
  }
  const report = parseVitestJsonReport(JSON.parse(readFileSync(reportFile, "utf8")));
  process.stdout.write(
    summarizeRetriedPasses(report, fileURLToPath(new URL("../", import.meta.url))),
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main(process.argv[2]);
}
