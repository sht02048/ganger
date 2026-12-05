import { z } from "zod";

import type { BadgeSync } from "./push-port";

const badgeSyncSchema = z.object({
  before: z.number().int().nonnegative().nullable(),
  target: z.number().int().nonnegative(),
  ok: z.boolean(),
  after: z.number().int().nonnegative().nullable(),
  at: z.iso.datetime(),
  failure: z.enum(["badge-off", "rejected", "not-applied", "error"]).nullable(),
});

export function parseBadgeSync(text: string | null): BadgeSync | null {
  if (text === null) return null;
  try {
    const parsed = badgeSyncSchema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export type ClearTaskStage = "register" | "task";

export interface ClearTaskFailure {
  stage: ClearTaskStage;
  at: string;
  message: string;
}

export function clearTaskFailureOf(
  stage: ClearTaskStage,
  error: unknown,
  at: Date,
): ClearTaskFailure {
  const message = error instanceof Error ? error.message : String(error);
  return { stage, at: at.toISOString(), message };
}
