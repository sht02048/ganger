import { describe, expect, it } from "vitest";

import {
  buildSummary,
  type EasBuild,
  missingSecrets,
  mobileReleasePlan,
  parseEasBuildList,
  parseFingerprint,
  planSummary,
  skipNotice,
  updateSummary,
} from "./mobile-release.ts";

const FINGERPRINT = "8add9ea6d42cbe215761c7adc6fc6249d9aed836";
const OTHER_FINGERPRINT = "f2ea84cc634695297ff456c7f17ac1e9d1b5d88c";

interface BuildFields {
  id: string;
  platform?: string;
  status?: string;
  distribution?: string;
  buildProfile?: string;
  createdAt: string;
  fingerprint?: string;
}

function easBuildJson(fields: BuildFields): Record<string, unknown> {
  return {
    id: fields.id,
    status: fields.status ?? "FINISHED",
    platform: fields.platform ?? "IOS",
    artifacts: {
      buildUrl: `https://expo.dev/artifacts/eas/${fields.id}.ipa`,
      applicationArchiveUrl: `https://expo.dev/artifacts/eas/${fields.id}.ipa`,
    },
    fingerprint: {
      id: `fingerprint-${fields.id}`,
      hash: fields.fingerprint ?? FINGERPRINT,
    },
    initiatingActor: { id: "actor-1", displayName: "acme-bot" },
    logFileUrls: [],
    app: {
      id: "app-1",
      name: "ganger",
      slug: "ganger",
      ownerAccount: { id: "account-1", name: "acme" },
    },
    updateChannel: { id: "channel-1", name: "production" },
    distribution: fields.distribution ?? "STORE",
    buildProfile: fields.buildProfile ?? "production",
    appIdentifier: "com.example.ganger",
    sdkVersion: "58.0.0",
    appVersion: "0.9.0",
    appBuildVersion: "5",
    runtime: { id: "runtime-1", version: FINGERPRINT },
    gitCommitHash: "1d7766656bc992075e6358d34987840f22153cc6",
    gitCommitMessage: "release",
    priority: "NORMAL",
    createdAt: fields.createdAt,
    updatedAt: fields.createdAt,
    completedAt: fields.createdAt,
    resourceClass: "IOS_LARGE",
    isForIosSimulator: false,
  };
}

function builds(...fields: BuildFields[]): EasBuild[] {
  return parseEasBuildList(JSON.stringify(fields.map(easBuildJson)));
}

const stable = { tag: "v0.11.0", missingSecrets: [], fingerprint: FINGERPRINT };

describe("mobileReleasePlan", () => {
  it("prerelease 태그 v0.11.0-rc.1 은 skip 이다", () => {
    expect(
      mobileReleasePlan({
        ...stable,
        tag: "v0.11.0-rc.1",
        builds: builds({ id: "b1", createdAt: "2026-12-03T08:21:14.539Z" }),
      }),
    ).toEqual({ action: "skip", reason: "not-stable-tag" });
  });

  it("비밀값이 없으면 지문이 같은 빌드가 있어도 skip 이고 이유는 비밀값 없음이다", () => {
    const decision = mobileReleasePlan({
      ...stable,
      missingSecrets: ["EXPO_TOKEN"],
      builds: builds({ id: "b1", createdAt: "2026-12-03T08:21:14.539Z" }),
    });
    expect(decision).toEqual({
      action: "skip",
      reason: "missing-secrets",
      missing: ["EXPO_TOKEN"],
    });
    if (decision.action !== "skip") throw new Error("expected skip");
    expect(skipNotice(decision)).toBe("모바일 배포 건너뜀: 비밀값 없음 (EXPO_TOKEN)");
  });

  it("지문이 같은 FINISHED production STORE iOS 빌드 중 가장 최근 빌드로 update 한다", () => {
    const decision = mobileReleasePlan({
      ...stable,
      builds: builds(
        { id: "older", createdAt: "2026-12-01T06:28:04.348Z" },
        { id: "latest", createdAt: "2026-12-03T08:21:14.539Z" },
        { id: "middle", createdAt: "2026-12-02T10:00:00.000Z" },
        { id: "newer-errored", status: "ERRORED", createdAt: "2026-12-04T00:00:00.000Z" },
        {
          id: "newer-other",
          fingerprint: OTHER_FINGERPRINT,
          createdAt: "2026-12-05T00:00:00.000Z",
        },
      ),
    });
    expect(decision.action).toBe("update");
    if (decision.action !== "update") throw new Error("expected update");
    expect(decision.build.id).toBe("latest");
  });

  it("지문이 같은 빌드가 ERRORED 와 CANCELED 뿐이면 build 한다", () => {
    expect(
      mobileReleasePlan({
        ...stable,
        builds: builds(
          { id: "b1", status: "ERRORED", createdAt: "2026-12-03T08:12:18.281Z" },
          { id: "b2", status: "CANCELED", createdAt: "2026-12-03T06:35:18.489Z" },
        ),
      }),
    ).toEqual({ action: "build" });
  });

  it("지문이 같은 빌드가 preview 와 INTERNAL 뿐이면 build 한다", () => {
    expect(
      mobileReleasePlan({
        ...stable,
        builds: builds(
          {
            id: "preview",
            buildProfile: "preview",
            distribution: "INTERNAL",
            createdAt: "2026-12-01T04:07:58.835Z",
          },
          { id: "internal", distribution: "INTERNAL", createdAt: "2026-12-02T04:07:58.835Z" },
          { id: "preview-store", buildProfile: "preview", createdAt: "2026-12-02T05:07:58.835Z" },
        ),
      }),
    ).toEqual({ action: "build" });
  });

  it("지문이 같은 빌드가 Android 뿐이면 build 한다", () => {
    expect(
      mobileReleasePlan({
        ...stable,
        builds: builds({
          id: "android",
          platform: "ANDROID",
          createdAt: "2026-12-03T08:21:14.539Z",
        }),
      }),
    ).toEqual({ action: "build" });
  });

  it("빌드 목록이 비어 있으면 build 한다", () => {
    expect(mobileReleasePlan({ ...stable, builds: parseEasBuildList("[]") })).toEqual({
      action: "build",
    });
  });
});

describe("missingSecrets", () => {
  it("HAS_<이름> 이 true 가 아닌 비밀값 이름을 모은다", () => {
    expect(
      missingSecrets({
        HAS_EXPO_TOKEN: "false",
        HAS_ASC_APP_ID: "true",
      }),
    ).toEqual(["EXPO_TOKEN", "GANGER_EXPO_PROJECT_ID"]);
    expect(
      missingSecrets({
        HAS_EXPO_TOKEN: "true",
        HAS_ASC_APP_ID: "true",
        HAS_GANGER_EXPO_PROJECT_ID: "true",
      }),
    ).toEqual([]);
  });
});

describe("parseFingerprint", () => {
  it("expo-updates fingerprint:generate 출력에서 hash 를 읽는다", () => {
    expect(
      parseFingerprint(
        JSON.stringify({
          sources: [{ type: "dir", filePath: "ios", reasons: ["bareNativeDir"], hash: "abc" }],
          hash: FINGERPRINT,
        }),
      ),
    ).toBe(FINGERPRINT);
  });

  it("hash 가 없으면 멈춘다", () => {
    expect(() => parseFingerprint(JSON.stringify({ sources: [] }))).toThrow(/hash/);
  });
});

describe("요약", () => {
  it("plan 요약에 고른 경로와 비교한 빌드 ID·지문을 쓴다", () => {
    const list = builds({ id: "latest", createdAt: "2026-12-03T08:21:14.539Z" });
    const input = { ...stable, builds: list };
    const summary = planSummary(input, mobileReleasePlan(input));
    expect(summary).toContain(`iOS 지문: \`${FINGERPRINT}\``);
    expect(summary).toContain("`latest`");
    expect(summary).toContain("경로: update. 대상 스토어 빌드 `latest`");
  });

  it("update 결과에 업데이트 그룹 링크를 쓴다", () => {
    const summary = updateSummary(
      JSON.stringify([
        {
          id: "update-1",
          createdAt: "2026-12-13T00:00:00.000Z",
          group: "group-1",
          branch: "production",
          message: "v0.11.0",
          runtimeVersion: FINGERPRINT,
          platform: "ios",
          manifestPermalink: "https://u.expo.dev/update/update-1",
          isRollBackToEmbedded: false,
          gitCommitHash: "abc",
        },
      ]),
      "https://expo.dev/accounts/acme/projects/ganger",
    );
    expect(summary).toContain("https://expo.dev/accounts/acme/projects/ganger/updates/group-1");
  });

  it("build 결과에 빌드 URL 을 쓴다", () => {
    const summary = buildSummary(
      JSON.stringify([easBuildJson({ id: "new-build", createdAt: "2026-12-13T00:00:00.000Z" })]),
    );
    expect(summary).toContain("https://expo.dev/accounts/acme/projects/ganger/builds/new-build");
  });
});
