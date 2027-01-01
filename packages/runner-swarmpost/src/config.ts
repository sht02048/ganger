import { orcaRunnerConfigSchema } from "@ganger/runner-orca/config";
import { z } from "zod";

export const DEFAULT_SWARMPOST_PATH = "swarmpost";

const swarmpostConfigSchema = orcaRunnerConfigSchema
  .pick({
    sshTarget: true,
    access: true,
    connectTimeoutSeconds: true,
    commandTimeoutMs: true,
    startTimeoutMs: true,
  })
  .extend({
    swarmpostPath: z
      .string()
      .trim()
      .min(1)
      .refine((value) => !value.startsWith("-"), { error: "must not start with '-'" })
      .default(DEFAULT_SWARMPOST_PATH),
  });

export type SwarmpostConfig = z.infer<typeof swarmpostConfigSchema>;

export class SwarmpostConfigError extends Error {
  constructor(issues: ReadonlyArray<string>) {
    super(`swarmpost configuration is invalid: ${issues.join("; ")}`);
    this.name = "SwarmpostConfigError";
  }
}

export function parseSwarmpostConfig(config: unknown): SwarmpostConfig {
  const parsed = swarmpostConfigSchema.safeParse(config);
  if (!parsed.success) {
    throw new SwarmpostConfigError(
      parsed.error.issues.map((issue) => `${issue.path.join(".") || "(root)"} ${issue.message}`),
    );
  }
  return parsed.data;
}
