import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import appConfig, {
  appVersionOf,
  buildVariantOf,
  iosInfoPlist,
  pushBuildEnv,
  rootPackageVersion,
  missingReleaseEnv,
  privacyPolicyUrlOf,
  RELEASE_REQUIRED_ENV,
  withPush,
  withUpdates,
} from "./app.config";
import type { AppConfigShape } from "./app.config";

const projectRoot = import.meta.dirname;

const RELEASE_VALUES = {
  GANGER_EXPO_PROJECT_ID: "00000000-0000-0000-0000-000000000000",
  GANGER_IOS_BUNDLE_ID: "com.example.ganger",
  GANGER_APPLE_TEAM_ID: "ABCDE12345",
  GANGER_PRIVACY_POLICY_URL: "https://example.com/ganger/privacy",
};

const configWith = (
  env: Record<string, string>,
  config: AppConfigShape = { name: "Ganger", slug: "ganger", ios: { supportsTablet: false } },
) => {
  const keys = ["GANGER_MOBILE_BUILD", ...RELEASE_REQUIRED_ENV];
  const before = new Map(keys.map((key) => [key, process.env[key]]));
  for (const key of keys) delete process.env[key];
  Object.assign(process.env, env);
  try {
    return appConfig({ config, projectRoot });
  } finally {
    for (const key of keys) delete process.env[key];
    Object.assign(
      process.env,
      Object.fromEntries(
        [...before].filter((entry): entry is [string, string] => entry[1] !== undefined),
      ),
    );
  }
};

const configFor = (value: string | undefined) =>
  configWith({ ...RELEASE_VALUES, ...(value === undefined ? {} : { GANGER_MOBILE_BUILD: value }) });

describe("ATS 예외(M46)", () => {
  it("개발 빌드에만 NSAllowsLocalNetworking을 둔다", () => {
    expect(configFor("development").ios?.infoPlist).toEqual({
      NSAppTransportSecurity: { NSAllowsLocalNetworking: true },
    });
  });

  it.each([undefined, "", "release", "production", "Development"])(
    "빌드 값이 %j이면 출시 설정이라 ATS 예외가 없다",
    (value) => {
      expect(buildVariantOf(value)).toBe("release");
      expect(configFor(value).ios?.infoPlist).toEqual({
        NSAppTransportSecurity: { NSAllowsArbitraryLoads: false },
      });
    },
  );

  it("출시 설정은 Expo 기본값의 평문 허용을 끄고 정적 설정에도 ATS 예외를 적지 않는다", () => {
    expect(JSON.stringify(iosInfoPlist("development"))).not.toContain("NSAllowsArbitraryLoads");
    expect(JSON.stringify(iosInfoPlist("release"))).not.toContain("NSAllowsLocalNetworking");
    expect(JSON.stringify(iosInfoPlist("release"))).not.toContain("NSExceptionDomains");
    expect(readFileSync(join(import.meta.dirname, "app.json"), "utf8")).not.toContain(
      "NSAppTransportSecurity",
    );
  });

  it("정적 설정은 수출 암호화 면제만 적고 팀 ID·번들 ID 같은 운영자 값은 두지 않는다", () => {
    const appJson = z
      .object({
        expo: z.object({
          ios: z.object({ infoPlist: z.record(z.string(), z.unknown()) }).loose(),
        }),
      })
      .parse(JSON.parse(readFileSync(join(import.meta.dirname, "app.json"), "utf8")));
    expect(appJson.expo.ios.infoPlist).toEqual({ ITSAppUsesNonExemptEncryption: false });
    expect(appJson.expo.ios).not.toHaveProperty("appleTeamId");
    expect(appJson.expo.ios).not.toHaveProperty("bundleIdentifier");
    expect(appJson.expo.ios).not.toHaveProperty("entitlements");
  });

  it("정적 설정의 수출 암호화 면제는 빌드 설정을 거쳐도 남는다", () => {
    const config = configWith(RELEASE_VALUES, {
      ios: { infoPlist: { ITSAppUsesNonExemptEncryption: false } },
    });
    expect(config.ios?.infoPlist).toMatchObject({ ITSAppUsesNonExemptEncryption: false });
  });
});

describe("푸시 빌드 설정(0109)", () => {
  const base = { name: "Ganger", slug: "ganger", ios: { supportsTablet: false } };
  const pluginNames = (plugins: unknown[] | undefined): unknown[] =>
    (plugins ?? []).map((plugin: unknown): unknown => {
      return Array.isArray(plugin) ? z.array(z.unknown()).parse(plugin)[0] : plugin;
    });

  it("환경 값이 없으면 NSE 없이 만들고 저장소의 설정에 키와 팀 값을 두지 않는다", () => {
    const config = withPush(base, "development", pushBuildEnv({}));
    expect(pluginNames(config.plugins)).toEqual(["expo-notifications"]);
    expect(config.ios).not.toHaveProperty("appleTeamId");
    const stored = readFileSync(join(import.meta.dirname, "app.json"), "utf8");
    expect(stored).not.toContain("projectId");
    expect(stored).not.toContain("appleTeamId");
    expect(stored).not.toContain("bundleIdentifier");
  });

  it("환경 값이 있으면 NSE 타깃과 공유 키체인을 설정에서 만든다", () => {
    const config = withPush(
      base,
      "release",
      pushBuildEnv({
        GANGER_EXPO_PROJECT_ID: "project-1",
        GANGER_IOS_BUNDLE_ID: "com.example.ganger",
        GANGER_APPLE_TEAM_ID: "TEAM123456",
      }),
    );
    expect(pluginNames(config.plugins)).toEqual([
      "expo-notifications",
      "./plugins/with-notification-service.cjs",
    ]);
    expect(config.plugins?.[0]).toEqual([
      "expo-notifications",
      { mode: "production", enableBackgroundRemoteNotifications: true },
    ]);
    expect(config.extra).toMatchObject({
      keychainAccessGroup: "TEAM123456.com.example.ganger.shared",
      eas: { projectId: "project-1" },
    });
    expect(config.ios?.["entitlements"]).toEqual({
      "keychain-access-groups": ["TEAM123456.com.example.ganger.shared"],
      "com.apple.developer.default-data-protection":
        "NSFileProtectionCompleteUntilFirstUserAuthentication",
    });
  });
});

describe("EAS 빌드 프로필(0227, 0233, GAN-9)", () => {
  const pushKeys = ["GANGER_EXPO_PROJECT_ID", "GANGER_IOS_BUNDLE_ID", "GANGER_APPLE_TEAM_ID"];
  const easJson = z
    .object({
      cli: z.object({ version: z.string(), appVersionSource: z.literal("remote") }),
      build: z.record(
        z.string(),
        z
          .object({
            developmentClient: z.boolean().optional(),
            distribution: z.string().optional(),
            environment: z.string().optional(),
            channel: z.string().optional(),
            autoIncrement: z.boolean().optional(),
            node: z.string().optional(),
            pnpm: z.string().optional(),
            env: z.record(z.string(), z.string()).optional(),
          })
          .strict(),
      ),
      submit: z.record(z.string(), z.object({ ios: z.record(z.string(), z.unknown()) }).strict()),
    })
    .strict()
    .parse(JSON.parse(readFileSync(join(import.meta.dirname, "eas.json"), "utf8")));
  const development = easJson.build["development"];

  it("development 프로필에는 업데이트 채널을 두지 않는다", () => {
    expect(development).not.toHaveProperty("channel");
  });

  it("development 프로필은 내부 배포용 개발 클라이언트를 development 환경 변수로 만든다", () => {
    expect(Object.keys(easJson.build)).toEqual(["development", "preview", "production"]);
    expect(development).toMatchObject({
      developmentClient: true,
      distribution: "internal",
      environment: "development",
      env: { GANGER_MOBILE_BUILD: "development" },
    });
  });

  it.each(Object.keys(easJson.build))(
    "%s 프로필의 빌드 서버 Node 와 pnpm 은 저장소가 쓰는 버전과 같다",
    (name) => {
      const profile = easJson.build[name];
      const nvmrc = readFileSync(join(import.meta.dirname, "..", "..", ".nvmrc"), "utf8").trim();
      const rootPackage = z
        .object({ packageManager: z.string() })
        .parse(
          JSON.parse(readFileSync(join(import.meta.dirname, "..", "..", "package.json"), "utf8")),
        );
      expect(profile?.node?.split(".")[0]).toBe(nvmrc);
      expect(`pnpm@${profile?.pnpm ?? ""}`).toBe(rootPackage.packageManager);
    },
  );

  it("eas.json 에 프로젝트 ID·번들 ID·팀 값을 두지 않는다", () => {
    const stored = readFileSync(join(import.meta.dirname, "eas.json"), "utf8");
    for (const key of pushKeys) expect(stored).not.toContain(key);
    expect(stored).not.toContain("projectId");
  });

  it("세 값이 있으면 개발 빌드에 NSE 타깃·공유 키체인·appExtensions 가 들어간다", () => {
    const config = configWith({
      ...development?.env,
      GANGER_EXPO_PROJECT_ID: "00000000-0000-0000-0000-000000000000",
      GANGER_IOS_BUNDLE_ID: "com.example.ganger",
      GANGER_APPLE_TEAM_ID: "ABCDE12345",
    });
    expect(config.ios?.infoPlist).toEqual({
      NSAppTransportSecurity: { NSAllowsLocalNetworking: true },
    });
    expect(config.ios).toMatchObject({
      bundleIdentifier: "com.example.ganger",
      appleTeamId: "ABCDE12345",
      entitlements: { "keychain-access-groups": ["ABCDE12345.com.example.ganger.shared"] },
    });
    expect(config.plugins).toContainEqual([
      "expo-notifications",
      { mode: "development", enableBackgroundRemoteNotifications: true },
    ]);
    expect(config.plugins).toContainEqual([
      "./plugins/with-notification-service.cjs",
      {
        targetName: "GangerNotificationService",
        bundleIdentifier: "com.example.ganger.notification-service",
        teamId: "ABCDE12345",
        keychainAccessGroup: "ABCDE12345.com.example.ganger.shared",
        allowLocalNetworking: true,
      },
    ]);
    expect(config.extra).toEqual({
      keychainAccessGroup: "ABCDE12345.com.example.ganger.shared",
      eas: {
        projectId: "00000000-0000-0000-0000-000000000000",
        build: {
          experimental: {
            ios: {
              appExtensions: [
                {
                  targetName: "GangerNotificationService",
                  bundleIdentifier: "com.example.ganger.notification-service",
                  entitlements: {
                    "keychain-access-groups": ["ABCDE12345.com.example.ganger.shared"],
                  },
                },
              ],
            },
          },
        },
      },
    });
  });

  it("세 값이 없으면 NSE·키체인·appExtensions 없이 만든다", () => {
    const config = configWith({ ...development?.env });
    expect(config.ios).not.toHaveProperty("entitlements");
    expect(config.ios).not.toHaveProperty("bundleIdentifier");
    expect(config.extra).toEqual({ eas: {} });
    expect(JSON.stringify(config.plugins)).not.toContain("with-notification-service");
  });
  const preview = easJson.build["preview"];

  it("preview 프로필은 개발 클라이언트 없이 내부 배포용 출시 설정을 preview 환경 변수로 만든다", () => {
    expect(preview).toEqual({
      distribution: "internal",
      environment: "preview",
      channel: "preview",
      node: development?.node,
      pnpm: development?.pnpm,
      env: { GANGER_MOBILE_BUILD: "release" },
    });
    expect(buildVariantOf(preview?.env?.["GANGER_MOBILE_BUILD"])).toBe("release");
    expect(JSON.stringify(preview)).not.toContain("EXPO_PUBLIC_GANGER_DEV");
  });

  it("출시 값이 있으면 preview 빌드는 APNs 운영 환경·ATS 예외 없음·NSE 로컬 네트워크 꺼짐으로 만든다", () => {
    const config = configWith({ ...preview?.env, ...RELEASE_VALUES });
    expect(config.ios?.infoPlist).toEqual({
      NSAppTransportSecurity: { NSAllowsArbitraryLoads: false },
    });
    expect(JSON.stringify(config)).not.toContain("NSAllowsLocalNetworking");
    expect(config.ios).toMatchObject({
      bundleIdentifier: "com.example.ganger",
      appleTeamId: "ABCDE12345",
      entitlements: { "keychain-access-groups": ["ABCDE12345.com.example.ganger.shared"] },
    });
    expect(config.plugins).toContainEqual([
      "expo-notifications",
      { mode: "production", enableBackgroundRemoteNotifications: true },
    ]);
    expect(config.plugins).toContainEqual([
      "./plugins/with-notification-service.cjs",
      {
        targetName: "GangerNotificationService",
        bundleIdentifier: "com.example.ganger.notification-service",
        teamId: "ABCDE12345",
        keychainAccessGroup: "ABCDE12345.com.example.ganger.shared",
        allowLocalNetworking: false,
      },
    ]);
    expect(config.extra).toMatchObject({
      eas: {
        projectId: "00000000-0000-0000-0000-000000000000",
        build: {
          experimental: {
            ios: {
              appExtensions: [
                {
                  targetName: "GangerNotificationService",
                  bundleIdentifier: "com.example.ganger.notification-service",
                },
              ],
            },
          },
        },
      },
    });
  });

  it("preview 빌드와 개발 빌드는 같은 번들 ID 를 써 한 기기에서 서로 덮어쓴다", () => {
    const pushValues = RELEASE_VALUES;
    const previewConfig = configWith({ ...preview?.env, ...pushValues });
    const developmentConfig = configWith({ ...development?.env, ...pushValues });
    expect(previewConfig.ios?.["bundleIdentifier"]).toBe(
      developmentConfig.ios?.["bundleIdentifier"],
    );
    expect(previewConfig.extra?.["keychainAccessGroup"]).toBe(
      developmentConfig.extra?.["keychainAccessGroup"],
    );
  });
  const production = easJson.build["production"];

  it("production 프로필은 스토어 배포용 출시 설정을 production 환경 변수로 만들고 빌드 번호를 올린다", () => {
    expect(production).toEqual({
      distribution: "store",
      environment: "production",
      channel: "production",
      autoIncrement: true,
      node: development?.node,
      pnpm: development?.pnpm,
      env: { GANGER_MOBILE_BUILD: "release" },
    });
    expect(buildVariantOf(production?.env?.["GANGER_MOBILE_BUILD"])).toBe("release");
    expect(JSON.stringify(production)).not.toContain("EXPO_PUBLIC_GANGER_DEV");
  });

  it("production 빌드는 preview 빌드와 같은 출시 설정을 낸다", () => {
    const pushValues = RELEASE_VALUES;
    const productionConfig = configWith({ ...production?.env, ...pushValues });
    expect(productionConfig).toEqual(configWith({ ...preview?.env, ...pushValues }));
    expect(productionConfig.ios?.infoPlist).toEqual({
      NSAppTransportSecurity: { NSAllowsArbitraryLoads: false },
    });
    expect(productionConfig.plugins).toContainEqual([
      "expo-notifications",
      { mode: "production", enableBackgroundRemoteNotifications: true },
    ]);
  });

  it("submit production 프로필은 App Store Connect 앱 ID·Apple ID·팀 값을 저장소에 두지 않는다", () => {
    expect(Object.keys(easJson.submit)).toEqual(["production"]);
    expect(easJson.submit["production"]).toEqual({ ios: {} });
    const stored = readFileSync(join(import.meta.dirname, "eas.json"), "utf8");
    for (const key of ["ascAppId", "appleId", "appleTeamId", "ascApiKey", "companyName"]) {
      expect(stored).not.toContain(key);
    }
  });
});

describe("앱 버전(GAN-9)", () => {
  const rootVersion = z
    .object({ version: z.string() })
    .parse(JSON.parse(readFileSync(join(projectRoot, "..", "..", "package.json"), "utf8"))).version;

  it("앱 버전은 Prepare release 가 올리는 루트 package.json 버전을 따른다", () => {
    expect(rootPackageVersion(projectRoot)).toBe(rootVersion);
    expect(configFor("release")["version"]).toBe(appVersionOf(rootVersion));
    expect(configFor("development")["version"]).toBe(appVersionOf(rootVersion));
  });

  it("정적 설정에 버전을 따로 적지 않는다", () => {
    const appJson = z
      .object({ expo: z.record(z.string(), z.unknown()) })
      .parse(JSON.parse(readFileSync(join(projectRoot, "app.json"), "utf8")));
    expect(appJson.expo).not.toHaveProperty("version");
  });

  it.each([
    ["0.8.0", "0.8.0"],
    ["1.2.3", "1.2.3"],
    ["0.9.0-rc.1", "0.9.0"],
    ["10.20.30-beta.2", "10.20.30"],
  ])("루트 버전 %s 는 iOS 버전 %s 가 된다", (root, ios) => {
    expect(appVersionOf(root)).toBe(ios);
  });

  it.each(["", "1.2", "v1.2.3", "1.2.3.4", "latest"])(
    "루트 버전 %j 는 iOS 버전으로 쓸 수 없어 설정을 만들지 않는다",
    (root) => {
      expect(() => appVersionOf(root)).toThrow(/root package\.json version/);
    },
  );
});

describe("출시 빌드 값 검사(GAN-11)", () => {
  it.each([undefined, "release"])(
    "빌드 값이 %j이면 빠진 출시 값 이름을 모두 담아 멈춘다",
    (value) => {
      const build = value === undefined ? {} : { GANGER_MOBILE_BUILD: value };
      expect(() => configWith(build)).toThrow(
        "GANGER_EXPO_PROJECT_ID, GANGER_IOS_BUNDLE_ID, GANGER_APPLE_TEAM_ID, GANGER_PRIVACY_POLICY_URL",
      );
    },
  );

  it.each(RELEASE_REQUIRED_ENV)("출시 빌드에 %s 하나만 빠져도 그 이름으로 멈춘다", (key) => {
    const env: Record<string, string> = { ...RELEASE_VALUES, GANGER_MOBILE_BUILD: "release" };
    env[key] = " ";
    expect(() => configWith(env)).toThrow(new RegExp(`needs ${key}\\.`));
    expect(missingReleaseEnv(env)).toEqual([key]);
  });

  it("개발 빌드는 출시 값 없이도 만든다", () => {
    expect(() => configWith({ GANGER_MOBILE_BUILD: "development" })).not.toThrow();
  });

  it("처리방침 주소는 extra 로 앱에 넘기고 없으면 넣지 않는다", () => {
    expect(configFor("release").extra).toMatchObject({
      privacyPolicyUrl: "https://example.com/ganger/privacy",
    });
    expect(configWith({ GANGER_MOBILE_BUILD: "development" }).extra).not.toHaveProperty(
      "privacyPolicyUrl",
    );
  });

  it.each(["http://example.com/privacy", "example.com/privacy", "javascript:alert(1)"])(
    "처리방침 주소 %j 는 https 가 아니라 설정을 만들지 않는다",
    (url) => {
      expect(() => privacyPolicyUrlOf({ GANGER_PRIVACY_POLICY_URL: url })).toThrow(
        /GANGER_PRIVACY_POLICY_URL must be an https/,
      );
    },
  );

  it("저장소의 정적 설정에 처리방침 주소를 두지 않는다", () => {
    for (const file of ["app.json", "eas.json"]) {
      expect(readFileSync(join(projectRoot, file), "utf8")).not.toMatch(/privacy/i);
    }
  });
});

describe("EAS Update(GAN-15)", () => {
  const projectId = "00000000-0000-0000-0000-000000000000";

  it("출시 빌드는 프로젝트 ID 로 업데이트 주소를 만들고 fingerprint 로 런타임 버전을 정한다", () => {
    const config = configFor("release");
    expect(config["updates"]).toEqual({ url: `https://u.expo.dev/${projectId}` });
    expect(config["runtimeVersion"]).toEqual({ policy: "fingerprint" });
  });

  it("개발 빌드는 프로젝트 ID 가 있어도 업데이트를 받지 않는다", () => {
    const config = configFor("development");
    expect(config["updates"]).toEqual({ enabled: false });
    expect(config).not.toHaveProperty("runtimeVersion");
  });

  it("프로젝트 ID 가 없으면 업데이트 주소를 만들지 않는다", () => {
    expect(withUpdates({}, "release", null)).toEqual({ updates: { enabled: false } });
    expect(configWith({ GANGER_MOBILE_BUILD: "development" })["updates"]).toEqual({
      enabled: false,
    });
  });

  it("저장소의 정적 설정에 업데이트 주소와 런타임 버전을 두지 않는다", () => {
    for (const file of ["app.json", "eas.json"]) {
      const stored = readFileSync(join(projectRoot, file), "utf8");
      expect(stored).not.toContain("u.expo.dev");
      expect(stored).not.toContain("runtimeVersion");
    }
  });
});
