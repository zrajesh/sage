/** Activity contracts shared by the API and the interface. */
import * as z from "zod/mini";

/** Capability profiles (ADR-085). */
export const runProfileSchema = z.enum(["general", "research", "engineering", "planning"]);

export const runItemSchema = z.object({
  id: z.uuid(),
  conversationId: z.nullable(z.uuid()),
  /** `stream` for chat replies, `workflow` for background work. */
  driver: z.string(),
  status: z.string(),
  errorCode: z.nullable(z.string()),
  createdAt: z.iso.datetime(),
  inputTokens: z.number(),
  outputTokens: z.number(),
  /** Steps recorded so far (model calls and tool calls). */
  stepCount: z.int().check(z.nonnegative()),
  /** Capability profile: general, research, engineering or planning (ADR-085). */
  profile: runProfileSchema,
  /** Set for a sub-run: the run that delegated to it. */
  parentRunId: z.nullable(z.uuid()),
});

export const runPageSchema = z.object({
  items: z.array(runItemSchema),
  nextCursor: z.nullable(z.string()),
});

export type RunItem = z.infer<typeof runItemSchema>;

/** One approval asked for during a run (shown inline in run detail). */
export const runApprovalSchema = z.object({
  id: z.uuid(),
  toolId: z.string(),
  /** What the action would touch; personal, so the screen hides it until "Show". */
  target: z.string(),
  risk: z.string(),
  status: z.string(),
  createdAt: z.iso.datetime(),
  decidedAt: z.nullable(z.iso.datetime()),
});

/** Run detail header (design 04, section 18). */
export const runDetailSchema = z.object({
  id: z.uuid(),
  conversationId: z.nullable(z.uuid()),
  status: z.string(),
  /** `stream` for chat replies, `workflow` for background work. */
  driver: z.string(),
  errorCode: z.nullable(z.string()),
  isTainted: z.boolean(),
  /** Chat replies: what the owner's message asked for (AGT-1), such as `task` or `planning`. */
  intent: z.nullable(z.string()),
  isCancelRequested: z.boolean(),
  /** While the run waits for model quota: when it resumes. */
  resumeAt: z.nullable(z.iso.datetime()),
  startedAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  /** Null while the run has not finished. */
  durationMs: z.nullable(z.int().check(z.nonnegative())),
  inputTokens: z.int().check(z.nonnegative()),
  outputTokens: z.int().check(z.nonnegative()),
  models: z.array(z.string()),
  profile: runProfileSchema,
  parentRunId: z.nullable(z.uuid()),
  /** The sub-runs this run delegated to, oldest first. */
  subRunIds: z.array(z.uuid()),
  /** Failed steps after which the run changed its plan, oldest first (ADR-090). */
  planChanges: z.array(
    z.object({ toolId: z.string(), status: z.string(), notRun: z.array(z.string()) }),
  ),
  approvals: z.array(runApprovalSchema),
});

/** One step of a run: ids, counts and outcome only (no personal content is stored in steps). */
export const runStepSchema = z.object({
  id: z.uuid(),
  sequence: z.int(),
  kind: z.string(),
  status: z.string(),
  /** Model route for model steps. */
  provider: z.nullable(z.string()),
  /** Tool id and outcome for tool steps. */
  toolId: z.nullable(z.string()),
  outcome: z.nullable(z.string()),
  latencyMs: z.nullable(z.int().check(z.nonnegative())),
  inputTokens: z.int().check(z.nonnegative()),
  outputTokens: z.int().check(z.nonnegative()),
});

export const runStepPageSchema = z.object({
  items: z.array(runStepSchema),
  nextCursor: z.nullable(z.string()),
});

export type RunDetail = z.infer<typeof runDetailSchema>;
export type RunStep = z.infer<typeof runStepSchema>;
export type PlanChange = RunDetail["planChanges"][number];
export type RunApproval = z.infer<typeof runApprovalSchema>;
