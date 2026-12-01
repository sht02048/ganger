import { readFileSync } from "node:fs";
import { join } from "node:path";

import { z } from "zod";

export type BuildVariant = "development" | "release";

export interface AppConfigShape {
  name?: string;
  slug?: string;
  ios?: { infoPlist?: Record<string, unknown>; [key: string]: unknown };
  plugins?: unknown[];
  extra?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface PushBuildEnv {
  projectId: string | null;
  bundleId: string | null;
  teamId: string | null;
}

export const NOTIFICATION_SERVICE_TARGET = "GangerNotificationService";
export const DATA_PROTECTION_ENTITLEMENT = "com.apple.developer.default-data-protection";
export const FIRST_UNLOCK_PROTECTION = "NSFileProtectionCompleteUntilFirstUserAuthentication";

function filled(value: string | undefined): string | null {
  return value === undefined || value.trim() === "" ? null : value.trim();
}

export function pushBuildEnv(env: Readonly<Record<string, string | undefined>>): PushBuildEnv {
  return {
    projectId: filled(env["GANGER_EXPO_PROJECT_ID"]),
    bundleId: filled(env["GANGER_IOS_BUNDLE_ID"]),
    teamId: filled(env["GANGER_APPLE_TEAM_ID"]),
  };
}

export function withPush(
  config: AppConfigShape,
  variant: BuildVariant,
  { projectId, bundleId, teamId }: PushBuildEnv,
): AppConfigShape {
  const notifications = [
    "expo-notifications",
    {
      mode: variant === "release" ? "production" : "development",
      enableBackgroundRemoteNotifications: true,
    },
  ];
  const eas = projectId === null ? {} : { projectId };
  if (bundleId === null || teamId === null) {
    return {
      ...config,
      plugins: [...(config.plugins ?? []), notifications],
      extra: { ...config.extra, eas },
    };
  }
  const keychainAccessGroup = `${teamId}.${bundleId}.shared`;
  const extensionBundleId = `${bundleId}.notification-service`;
  return {
    ...config,
    ios: {
      ...config.ios,
      bundleIdentifier: bundleId,
      appleTeamId: teamId,
      entitlements: {
        "keychain-access-groups": [keychainAccessGroup],
        [DATA_PROTECTION_ENTITLEMENT]: FIRST_UNLOCK_PROTECTION,
      },
    },
    plugins: [
      ...(config.plugins ?? []),
      notifications,
      [
        "./plugins/with-notification-service.cjs",
        {
          targetName: NOTIFICATION_SERVICE_TARGET,
          bundleIdentifier: extensionBundleId,
          teamId,
          keychainAccessGroup,
          allowLocalNetworking: variant === "development",
        },
      ],
    ],
    extra: {
      ...config.extra,
      keychainAccessGroup,
      eas: {
        ...eas,
        build: {
          experimental: {
            ios: {
              appExtensions: [
                {
                  targetName: NOTIFICATION_SERVICE_TARGET,
                  bundleIdentifier: extensionBundleId,
                  entitlements: { "keychain-access-groups": [keychainAccessGroup] },
                },
              ],
            },
          },
        },
      },
    },
  };
}

export function buildVariantOf(value: string | undefined): BuildVariant {
  return value === "development" ? "development" : "release";
}

export function iosInfoPlist(variant: BuildVariant): Record<string, unknown> {
  return {
    NSAppTransportSecurity:
      variant === "development"
        ? { NSAllowsLocalNetworking: true }
        : { NSAllowsArbitraryLoads: false },
  };
}

export function withBuildVariant(config: AppConfigShape, variant: BuildVariant) {
  return {
    ...config,
    name: config.name ?? "Ganger",
    slug: config.slug ?? "ganger",
    ios: {
      ...config.ios,
      infoPlist: { ...config.ios?.infoPlist, ...iosInfoPlist(variant) },
    },
  };
}

const rootPackageSchema = z.object({ version: z.string() });

export function appVersionOf(rootVersion: string): string {
  const [core = ""] = rootVersion.split("-");
  if (!/^\d+\.\d+\.\d+$/.test(core)) {
    throw new Error(`root package.json version ${rootVersion} is not like 1.2.3 or 1.2.3-rc.1`);
  }
  return core;
}

export function rootPackageVersion(projectRoot: string): string {
  const path = join(projectRoot, "..", "..", "package.json");
  return rootPackageSchema.parse(JSON.parse(readFileSync(path, "utf8"))).version;
}

export default function appConfig({
  config,
  projectRoot,
}: {
  config: AppConfigShape;
  projectRoot: string;
}) {
  const variant = buildVariantOf(process.env.GANGER_MOBILE_BUILD);
  const versioned = { ...config, version: appVersionOf(rootPackageVersion(projectRoot)) };
  return withPush(withBuildVariant(versioned, variant), variant, pushBuildEnv(process.env));
}
