import Constants from "expo-constants";
import { z } from "zod";

const privacyPolicySchema = z.object({ privacyPolicyUrl: z.url({ protocol: /^https$/ }) });

export function privacyPolicyUrlOf(extra: unknown): string | null {
  const parsed = privacyPolicySchema.safeParse(extra);
  return parsed.success ? parsed.data.privacyPolicyUrl : null;
}

export const CONFIGURED_PRIVACY_POLICY_URL = privacyPolicyUrlOf(Constants.expoConfig?.extra);
