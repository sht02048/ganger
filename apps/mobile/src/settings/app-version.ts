import { z } from "zod";

import { t } from "../i18n";

export interface AppVersionSource {
  running: string | null;
  installed: string | null;
  embeddedLaunch: boolean;
}

const embeddedConfigSchema = z.object({ version: z.string() });

export function embeddedVersionOf(nativeManifest: unknown): string | null {
  const config: unknown =
    typeof nativeManifest === "string" ? parseJson(nativeManifest) : nativeManifest;
  const parsed = embeddedConfigSchema.safeParse(config);
  return parsed.success ? parsed.data.version : null;
}

function parseJson(text: string): unknown {
  try {
    const value: unknown = JSON.parse(text);
    return value;
  } catch {
    return null;
  }
}

export function appVersionText({ running, installed, embeddedLaunch }: AppVersionSource): string {
  const current = running ?? "";
  if (embeddedLaunch || installed === null || installed === current) return current;
  return t("settings.versionWithInstalled", { running: current, installed });
}
