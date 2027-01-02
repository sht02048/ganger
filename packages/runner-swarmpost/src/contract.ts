import { z } from "zod";

export const SWARMPOST_PROTOCOL = 1;

const teamName = z
  .string()
  .max(64)
  .regex(/^[a-z0-9][a-z0-9-]*$/u);
const isoTime = z.iso.datetime().transform((value) => new Date(value));
const count = z.int().nonnegative();

export const protocolSchema = z.object({ protocol: z.number() });

export const versionOutputSchema = z.object({ version: z.string().trim().min(1) });

export const teamOutputSchema = z.object({
  team: z.object({ name: teamName, state: z.string() }),
});

export const listOutputSchema = z.object({
  teams: z.array(
    z.object({
      name: teamName,
      state: z.string(),
      startedAt: isoTime.nullable(),
    }),
  ),
});

const reportSchema = z.object({
  summary: z.string(),
  items: z.array(z.object({ spec: z.string(), status: z.string(), note: z.string().optional() })),
  deviations: z.array(z.string()),
  prs: z.array(z.string()),
});

export const statusOutputSchema = z.object({
  team: z.object({
    name: teamName,
    state: z.string(),
    failure: z.string().nullable(),
    supervisor: z.string(),
    startedAt: isoTime.nullable(),
    endedAt: isoTime.nullable(),
    limits: z.object({
      maxAgents: z.int().positive(),
      maxTotal: z.int().positive(),
      hours: z.number().positive().nullable(),
      idleMinutes: z.number().positive(),
    }),
    runningAgents: count,
    totalAgents: count,
    lastSeq: count.optional(),
    openPrs: z.array(z.string()).optional(),
    report: reportSchema.optional(),
  }),
  agents: z.array(
    z.object({
      name: z.string(),
      soulFirstLine: z.string(),
      tools: z.array(z.string()),
      state: z.string(),
      currentTool: z.string().nullable(),
      lastActivityAt: isoTime.nullable(),
    }),
  ),
});

export const chatOutputSchema = z.object({
  posts: z.array(
    z.object({
      seq: z.int().positive(),
      room: z.string(),
      author: z.string(),
      to: z.array(z.string()),
      body: z.string(),
      reply_to: z.int().positive().nullable(),
      attachments: z.array(z.string()),
      createdAt: isoTime,
    }),
  ),
  rooms: z.array(z.object({ name: z.string(), kind: z.string(), members: z.array(z.string()) })),
});
