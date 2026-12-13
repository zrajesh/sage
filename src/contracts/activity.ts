/** Activity contracts shared by the API and the interface. */
import { z } from "zod";

/** Capability profiles (ADR-085). */
export const runProfileSchema = z.enum(["general", "research", "engineering", "planning"]);

export const runItemSchema = z.object({
  id: z.uuid(),
  conversationId: z.uuid().nullable(),
  /** `stream` for chat replies, `workflow` for background work. */
  driver: z.string(),
  status: z.string(),
  errorCode: z.string().nullable(),
  createdAt: z.iso.datetime(),
  inputTokens: z.number(),
  outputTokens: z.number(),
  /** Steps recorded so far (model calls and tool calls). */
  stepCount: z.number().int().nonnegative(),
  /** Capability profile: general, research, engineering or planning (ADR-085). */
  profile: runProfileSchema,
  /** Set for a sub-run: the run that delegated to it. */
  parentRunId: z.uuid().nullable(),
});

export const runPageSchema = z.object({
  items: z.array(runItemSchema),
  nextCursor: z.string().nullable(),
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
  decidedAt: z.iso.datetime().nullable(),
});

/** Run detail header (design 04, section 18). */
export const runDetailSchema = z.object({
  id: z.uuid(),
  conversationId: z.uuid().nullable(),
  status: z.string(),
  /** `stream` for chat replies, `workflow` for background work. */
  driver: z.string(),
  errorCode: z.string().nullable(),
  isTainted: z.boolean(),
  /** Chat replies: what the owner's message asked for (AGT-1), such as `task` or `planning`. */
  intent: z.string().nullable(),
  isCancelRequested: z.boolean(),
  /** While the run waits for model quota: when it resumes. */
  resumeAt: z.iso.datetime().nullable(),
  startedAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  /** Null while the run has not finished. */
  durationMs: z.number().int().nonnegative().nullable(),
  inputTokens: z.number().int().nonnegative(),
  outputTokens: z.number().int().nonnegative(),
  models: z.array(z.string()),
  profile: runProfileSchema,
  parentRunId: z.uuid().nullable(),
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
  sequence: z.number().int(),
  kind: z.string(),
  status: z.string(),
  /** Model route for model steps. */
  provider: z.string().nullable(),
  /** Tool id and outcome for tool steps. */
  toolId: z.string().nullable(),
  outcome: z.string().nullable(),
  latencyMs: z.number().int().nonnegative().nullable(),
  inputTokens: z.number().int().nonnegative(),
  outputTokens: z.number().int().nonnegative(),
});

export const runStepPageSchema = z.object({
  items: z.array(runStepSchema),
  nextCursor: z.string().nullable(),
});

export type RunDetail = z.infer<typeof runDetailSchema>;
export type RunStep = z.infer<typeof runStepSchema>;
export type PlanChange = RunDetail["planChanges"][number];
export type RunApproval = z.infer<typeof runApprovalSchema>;
