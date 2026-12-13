import { appendFileSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { z } from "zod";

const STABLE_TAG = /^v\d+\.\d+\.\d+$/;

export const MOBILE_RELEASE_SECRETS = [
  "EXPO_TOKEN",
  "ASC_APP_ID",
  "GANGER_EXPO_PROJECT_ID",
] as const;

const easBuildSchema = z.object({
  id: z.string(),
  platform: z.string(),
  status: z.string(),
  distribution: z.string().nullish(),
  buildProfile: z.string().nullish(),
  createdAt: z.string(),
  fingerprint: z.object({ hash: z.string() }).nullish(),
  app: z
    .object({
      slug: z.string(),
      ownerAccount: z.object({ name: z.string() }),
    })
    .nullish(),
});

const easBuildListSchema = z.array(easBuildSchema);

const fingerprintSchema = z.object({ hash: z.string().min(1) });

const easUpdateListSchema = z.array(
  z.object({
    id: z.string(),
    group: z.string(),
    platform: z.string(),
    runtimeVersion: z.string(),
  }),
);

export type EasBuild = z.infer<typeof easBuildSchema>;

export type MobileReleaseSkip =
  | { action: "skip"; reason: "not-stable-tag" }
  | { action: "skip"; reason: "missing-secrets"; missing: ReadonlyArray<string> };

export type MobileReleaseDecision =
  | MobileReleaseSkip
  | { action: "update"; build: EasBuild }
  | { action: "build" };

export interface MobileReleaseGateInput {
  tag: string;
  missingSecrets: ReadonlyArray<string>;
}

export interface MobileReleasePlanInput extends MobileReleaseGateInput {
  fingerprint: string;
  builds: ReadonlyArray<EasBuild>;
}

export function parseEasBuildList(json: string): EasBuild[] {
  return easBuildListSchema.parse(JSON.parse(json));
}

export function parseFingerprint(json: string): string {
  return fingerprintSchema.parse(JSON.parse(json)).hash;
}

export function missingSecrets(env: Readonly<Record<string, string | undefined>>): string[] {
  return MOBILE_RELEASE_SECRETS.filter((name) => env[`HAS_${name}`] !== "true");
}

export function mobileReleaseGate(input: MobileReleaseGateInput): MobileReleaseSkip | null {
  if (!STABLE_TAG.test(input.tag)) return { action: "skip", reason: "not-stable-tag" };
  if (input.missingSecrets.length > 0) {
    return { action: "skip", reason: "missing-secrets", missing: input.missingSecrets };
  }
  return null;
}

export function isUpdatableStoreBuild(build: EasBuild, fingerprint: string): boolean {
  return (
    build.platform === "IOS" &&
    build.buildProfile === "production" &&
    build.distribution === "STORE" &&
    build.status === "FINISHED" &&
    build.fingerprint?.hash === fingerprint
  );
}

export function mobileReleasePlan(input: MobileReleasePlanInput): MobileReleaseDecision {
  const skip = mobileReleaseGate(input);
  if (skip !== null) return skip;
  let latest: EasBuild | null = null;
  for (const build of input.builds) {
    if (!isUpdatableStoreBuild(build, input.fingerprint)) continue;
    if (latest === null || Date.parse(build.createdAt) > Date.parse(latest.createdAt)) {
      latest = build;
    }
  }
  return latest === null ? { action: "build" } : { action: "update", build: latest };
}

export function projectUrl(build: EasBuild): string | null {
  if (build.app === null || build.app === undefined) return null;
  return `https://expo.dev/accounts/${build.app.ownerAccount.name}/projects/${build.app.slug}`;
}

export function skipNotice(skip: MobileReleaseSkip): string {
  switch (skip.reason) {
    case "not-stable-tag":
      return "모바일 배포 건너뜀: 정식 릴리스 태그가 아님";
    case "missing-secrets":
      return `모바일 배포 건너뜀: 비밀값 없음 (${skip.missing.join(", ")})`;
  }
}

export function planSummary(
  input: MobileReleasePlanInput,
  decision: MobileReleaseDecision,
): string {
  const lines = [`## 모바일 배포 (${input.tag})`, "", `- iOS 지문: \`${input.fingerprint}\``];
  const compared = input.builds.map(
    (build) =>
      `  - \`${build.id}\` ${build.buildProfile ?? "-"} ${build.distribution ?? "-"} ${build.status} ${build.createdAt} 지문 \`${build.fingerprint?.hash ?? "-"}\``,
  );
  lines.push(
    compared.length === 0
      ? "- 비교한 빌드: 지문이 같은 iOS 빌드 없음"
      : `- 비교한 빌드 ${String(compared.length)}개:`,
    ...compared,
  );
  switch (decision.action) {
    case "skip":
      lines.push(`- 경로: skip (${skipNotice(decision)})`);
      break;
    case "update":
      lines.push(`- 경로: update. 대상 스토어 빌드 \`${decision.build.id}\``);
      break;
    case "build":
      lines.push("- 경로: build. 지문이 같은 production 스토어 빌드가 없어 새로 빌드해요");
      break;
  }
  return `${lines.join("\n")}\n`;
}

export function updateSummary(json: string, project: string | null): string {
  const updates = easUpdateListSchema.parse(JSON.parse(json));
  const lines = updates.map((update) => {
    const link = project === null ? `\`${update.group}\`` : `${project}/updates/${update.group}`;
    return `- 업데이트 그룹 (${update.platform}, 런타임 \`${update.runtimeVersion}\`): ${link}`;
  });
  return `${lines.join("\n")}\n`;
}

export function buildSummary(json: string): string {
  const builds = easBuildListSchema.parse(JSON.parse(json));
  const lines = builds.map((build) => {
    const project = projectUrl(build);
    const link = project === null ? `\`${build.id}\`` : `${project}/builds/${build.id}`;
    return `- 스토어 빌드 (${build.status}): ${link}`;
  });
  return `${lines.join("\n")}\n`;
}

function writeOutputs(outputs: ReadonlyArray<string>): void {
  console.log(outputs.join("\n"));
  const outputFile = process.env["GITHUB_OUTPUT"];
  if (outputFile !== undefined) appendFileSync(outputFile, `${outputs.join("\n")}\n`);
}

function writeSummary(markdown: string): void {
  console.log(markdown);
  const summaryFile = process.env["GITHUB_STEP_SUMMARY"];
  if (summaryFile !== undefined) appendFileSync(summaryFile, markdown);
}

function gate(): void {
  const skip = mobileReleaseGate({
    tag: process.env["RELEASE_TAG"] ?? "",
    missingSecrets: missingSecrets(process.env),
  });
  if (skip === null) {
    writeOutputs(["action=continue"]);
    return;
  }
  console.log(`::notice::${skipNotice(skip)}`);
  writeSummary(`## 모바일 배포\n\n${skipNotice(skip)}\n`);
  writeOutputs(["action=skip"]);
}

function plan(fingerprintPath: string, buildsPath: string): void {
  const input: MobileReleasePlanInput = {
    tag: process.env["RELEASE_TAG"] ?? "",
    missingSecrets: missingSecrets(process.env),
    fingerprint: parseFingerprint(readFileSync(fingerprintPath, "utf8")),
    builds: parseEasBuildList(readFileSync(buildsPath, "utf8")),
  };
  const decision = mobileReleasePlan(input);
  writeSummary(planSummary(input, decision));
  if (decision.action === "skip") console.log(`::notice::${skipNotice(decision)}`);
  writeOutputs([
    `action=${decision.action}`,
    `build-id=${decision.action === "update" ? decision.build.id : ""}`,
    `project-url=${decision.action === "update" ? (projectUrl(decision.build) ?? "") : ""}`,
  ]);
}

function result(kind: string, path: string): void {
  const json = readFileSync(path, "utf8");
  if (kind === "update") {
    writeSummary(updateSummary(json, process.env["PROJECT_URL"] || null));
    return;
  }
  if (kind === "build") {
    writeSummary(buildSummary(json));
    return;
  }
  throw new Error(`Unknown result kind ${kind}`);
}

function main(args: ReadonlyArray<string>): number {
  const [command, first = "", second = ""] = args;
  try {
    switch (command) {
      case "gate":
        gate();
        return 0;
      case "plan":
        plan(first, second);
        return 0;
      case "result":
        result(first, second);
        return 0;
      case undefined:
      default:
        console.error(
          "Usage: mobile-release.ts gate | plan <fingerprint.json> <builds.json> | result <update|build> <eas.json>",
        );
        return 1;
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 1;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}
