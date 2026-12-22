import { requireOptionalNativeModule } from "expo";
import Constants from "expo-constants";
import { isEmbeddedLaunch } from "expo-updates";
import { z } from "zod";

import type { AppVersionSource } from "./app-version";
import { embeddedVersionOf } from "./app-version";

const constantsModuleSchema = z.object({ manifest: z.unknown() });

function readEmbeddedManifest(): unknown {
  const parsed = constantsModuleSchema.safeParse(requireOptionalNativeModule("ExponentConstants"));
  return parsed.success ? parsed.data.manifest : null;
}

export const INSTALLED_APP_VERSION: AppVersionSource = {
  running: Constants.expoConfig?.version ?? null,
  installed: embeddedVersionOf(readEmbeddedManifest()),
  embeddedLaunch: isEmbeddedLaunch,
};
