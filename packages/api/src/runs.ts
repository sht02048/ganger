import { z } from "zod";
import { prProblemSchema, V1_RUN_KINDS } from "./dashboard.js";
import { v1ResponseSchema } from "./envelope.js";

export const V1_RUN_ACTIONS = [
  "answer",
  "human-check",
  "deny",
  "resume",
  "cancel",
  "retry",
  "continue",
  "merge",
  "clear-todo",
] as const;
export type V1RunAction = (typeof V1_RUN_ACTIONS)[number];

export function v1RunPath(runId: string): string {
  return `/api/v1/runs/${encodeURIComponent(runId)}`;
}

export function v1RunActionPath(runId: string, action: V1RunAction): string {
  return `${v1RunPath(runId)}/${action}`;
}

export function v1RunTicketLinkPath(runId: string): string {
  return `${v1RunPath(runId)}/ticket-link`;
}

export const INPUT_HISTORY_MIN_CONTRACT_VERSION = 8;

export function v1RunInputHistoryPath(runId: string): string {
  return `${v1RunPath(runId)}/input-history`;
}

export const V1_TEXT_MAX_LENGTH = 10_000;

const requestIdSchema = z.string().min(16).max(64);
const idSchema = z.string().min(1);

export const answerBodySchema = z.strictObject({
  requestId: requestIdSchema,
  questionId: idSchema,
  answer: z.string(),
});
export type V1AnswerBody = z.infer<typeof answerBodySchema>;

export const V1_HUMAN_CHECK_DECISIONS = ["confirmed", "changes-requested"] as const;
export type V1HumanCheckDecision = (typeof V1_HUMAN_CHECK_DECISIONS)[number];

export const humanCheckBodySchema = z.strictObject({
  requestId: requestIdSchema,
  questionId: idSchema,
  decision: z.enum(V1_HUMAN_CHECK_DECISIONS),
  note: z.string(),
});
export type V1HumanCheckBody = z.infer<typeof humanCheckBodySchema>;

export const denyBodySchema = z.strictObject({
  requestId: requestIdSchema,
  promptId: idSchema,
  reason: z.string(),
});
export type V1DenyBody = z.infer<typeof denyBodySchema>;

export const runKeyBodySchema = z.strictObject({ requestId: requestIdSchema });
export type V1RunKeyBody = z.infer<typeof runKeyBodySchema>;

export const V1_CONTINUE_MESSAGE_MAX_LENGTH = 8_000;

export const continueBodySchema = z.strictObject({
  requestId: requestIdSchema,
  message: z
    .string()
    .trim()
    .min(1)
    .refine((text) => Array.from(text).length <= V1_CONTINUE_MESSAGE_MAX_LENGTH),
});
export type V1ContinueBody = z.infer<typeof continueBodySchema>;

export const V1_MERGE_METHODS = ["squash", "merge", "rebase"] as const;
export type V1MergeMethod = (typeof V1_MERGE_METHODS)[number];

export const V1_MERGE_BLOCKS = ["conflict", "behind", "rules", "draft"] as const;
export type V1MergeBlock = (typeof V1_MERGE_BLOCKS)[number];

export const mergeBodySchema = z.strictObject({
  requestId: requestIdSchema,
  method: z.enum(V1_MERGE_METHODS),
  expectedHead: z.string().min(1).max(200),
});
export type V1MergeBody = z.infer<typeof mergeBodySchema>;

export const V1_RETRY_OFFERS = ["available", "unavailable", "not-offered"] as const;
export type V1RetryOffer = (typeof V1_RETRY_OFFERS)[number];

export const V1_CONTINUE_OFFERS = ["available", "agent-running", "not-offered"] as const;
export type V1ContinueOffer = (typeof V1_CONTINUE_OFFERS)[number];

export const runActionResponseSchema = v1ResponseSchema(z.object({ accepted: z.literal(true) }));

export const ticketLinkResponseSchema = v1ResponseSchema(z.object({ url: z.url() }));

export const V1_PERMISSION_OUTCOMES = ["denied", "allowed-on-runner"] as const;
export type V1PermissionOutcome = (typeof V1_PERMISSION_OUTCOMES)[number];

const handledFields = { handledAt: z.iso.datetime(), handledAgoMs: z.number() };

export const inputHistoryItemSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("question"),
    id: z.string(),
    title: z.string(),
    choices: z.array(z.string()),
    picked: z.string().nullable(),
    written: z.string().nullable(),
    note: z.string().nullable(),
    ...handledFields,
  }),
  z.object({
    kind: z.literal("human-check"),
    id: z.string(),
    title: z.string(),
    body: z.string(),
    decision: z.enum(V1_HUMAN_CHECK_DECISIONS).nullable(),
    answer: z.string(),
    note: z.string().nullable(),
    ...handledFields,
  }),
  z.object({
    kind: z.literal("permission"),
    id: z.string(),
    detail: z.string(),
    outcome: z.enum(V1_PERMISSION_OUTCOMES),
    denyReason: z.string().nullable(),
    ...handledFields,
  }),
]);
export type V1InputHistoryItem = z.infer<typeof inputHistoryItemSchema>;

export const inputHistorySchema = z.object({ items: z.array(inputHistoryItemSchema) });
export type V1InputHistory = z.infer<typeof inputHistorySchema>;

export const inputHistoryResponseSchema = v1ResponseSchema(inputHistorySchema);

export const V1_NEXT_STEPS = [
  "pr-ci-failed",
  "pr-conflict",
  "question",
  "permission",
  "human-check",
  "waiting-input",
  "paused",
  "disconnected",
  "blockers-stuck",
  "kept-worktree",
  "failed",
  "needs-check",
  "none",
] as const;
export type V1NextStep = (typeof V1_NEXT_STEPS)[number];

export const questionStructureSchema = z.object({
  headline: z.string(),
  details: z.array(z.string()),
  reasons: z.array(z.string()),
  choices: z.array(
    z.object({
      text: z.string(),
      answer: z.string(),
      recommended: z.boolean(),
      plus: z.string().nullable(),
      minus: z.string().nullable(),
    }),
  ),
  after: z.array(z.string()),
  refs: z.array(z.object({ text: z.string(), href: z.string().nullable() })),
  source: z.string(),
});
export type V1QuestionStructure = z.infer<typeof questionStructureSchema>;

export const humanCheckStructureSchema = z.object({
  headline: z.string(),
  rest: z.array(z.string()),
  checks: z.array(z.string()),
  risk: z.array(z.string()),
  refs: z.array(z.object({ text: z.string(), href: z.string().nullable() })),
  status: z.array(z.string()).optional(),
  effect: z.array(z.string()).optional(),
  undo: z.array(z.string()).optional(),
  checkItems: z.array(z.object({ text: z.string(), note: z.string().nullable() })).optional(),
});
export type V1HumanCheckStructure = z.infer<typeof humanCheckStructureSchema>;

export const runInputSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("question"),
    questionId: z.string(),
    lead: z.array(z.string()),
    choices: z.array(z.object({ text: z.string(), answer: z.string() })),
    after: z.array(z.string()),
    answered: z.boolean(),
    structure: questionStructureSchema.optional(),
  }),
  z.object({
    kind: z.literal("human-check"),
    questionId: z.string(),
    body: z.string(),
    answered: z.boolean(),
    structure: humanCheckStructureSchema.optional(),
  }),
  z.object({
    kind: z.literal("permission"),
    promptId: z.string(),
    detail: z.string(),
    denied: z.boolean(),
  }),
]);
export type V1RunInput = z.infer<typeof runInputSchema>;

export const V1_RUN_CONTROLS = ["pause", "resume"] as const;

export const V1_PR_STATES = ["open", "merged", "closed", "unknown"] as const;
export const V1_PR_READ_ERRORS = ["no-access", "other"] as const;

export const prReadServerSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("gh"), logins: z.array(z.string()) }),
  z.object({ kind: z.literal("token") }),
]);

export const prReadDiagnosisSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("different"),
    runner: z.string(),
    runnerLogin: z.string(),
    server: prReadServerSchema,
  }),
  z.object({ kind: z.literal("runner-unknown"), runner: z.string(), server: prReadServerSchema }),
]);
export type V1PrReadDiagnosis = z.infer<typeof prReadDiagnosisSchema>;

export const sinceSchema = z.object({ at: z.iso.datetime(), agoMs: z.number() });

export const prMergeSchema = z.object({
  methods: z.array(z.enum(V1_MERGE_METHODS)).min(1),
  defaultMethod: z.enum(V1_MERGE_METHODS),
  blocked: z.enum(V1_MERGE_BLOCKS).nullable(),
  noPermission: z.boolean(),
  headCommit: z.string(),
});
export type V1PrMerge = z.infer<typeof prMergeSchema>;

export const runDetailSchema = z.object({
  id: z.string(),
  ticketKey: z.string(),
  ticketTitle: z.string().nullable(),
  workspace: z.object({ id: z.string(), name: z.string() }),
  runner: z.object({ name: z.string(), online: z.boolean() }).nullable(),
  agent: z.string(),
  kind: z.enum(V1_RUN_KINDS).optional(),
  state: z.enum(["queued", "running", "paused", "waiting-for-input", "disconnected", "ended"]),
  nextStep: z.enum(V1_NEXT_STEPS),
  cancelling: z.boolean(),
  pausedSince: z.iso.datetime().nullable(),
  summary: z.object({
    outcome: z.enum(["succeeded", "needs-check", "failed", "canceled"]).nullable(),
    agentResult: z
      .enum([
        "reported-success",
        "reported-failure",
        "ended-without-report",
        "timed-out",
        "stopped-waiting-for-input",
        "runner-disconnected",
        "worktree-missing",
        "canceled",
        "could-not-start",
        "reported-partial",
        "team-stopped",
        "team-failed",
      ])
      .nullable(),
    report: z.string().nullable(),
    startError: z.string().nullable(),
  }),
  pullRequest: z
    .object({
      displayId: z.string(),
      url: z.string(),
      ci: z.enum(["success", "failure", "pending", "none", "unavailable", "unknown"]),
      problems: z.array(prProblemSchema),
      state: z.enum(V1_PR_STATES),
      stateSince: sinceSchema.nullable(),
      merge: prMergeSchema.nullable(),
    })
    .nullable(),
  prReadError: z.enum(V1_PR_READ_ERRORS).nullable(),
  prReadDiagnosis: prReadDiagnosisSchema.nullable(),
  input: runInputSchema.nullable(),
  lastAnswer: z
    .object({ questionId: z.string(), text: z.string(), sentAt: z.iso.datetime().nullable() })
    .nullable()
    .optional(),
  nextActions: z
    .object({ retry: z.enum(V1_RETRY_OFFERS), continue: z.enum(V1_CONTINUE_OFFERS) })
    .default({ retry: "not-offered", continue: "not-offered" }),
  executionMs: z.number().nullable().optional(),
  trackerProject: z.string().optional(),
  availableControl: z.enum(V1_RUN_CONTROLS).nullable().optional(),
});
export type V1RunDetail = z.infer<typeof runDetailSchema>;

export const runDetailResponseSchema = v1ResponseSchema(runDetailSchema);
