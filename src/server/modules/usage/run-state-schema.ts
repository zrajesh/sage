/**
 * The stored form of an agent run's checkpoint. Checkpoints are read back from storage, so they are
 * parsed like any outside data; fields added later have defaults that describe older checkpoints.
 * Public: parseRunState.
 */
import { z } from "zod";
import {
  MAX_RUN_DEPTH,
  MAX_UNTRUSTED_READS,
  PROFILE_IDS,
  type RunState,
} from "@/server/agent/types";
import { DATA_CLASSES, toolCallSchema } from "@/server/platform/llm/types";

const messageSchema = z.union([
  z.object({ role: z.enum(["system", "user", "assistant"]), content: z.string() }),
  z.object({ role: z.literal("tool"), toolCallId: z.string(), content: z.string() }),
]);

/** Checkpoints are read back from storage, so they are parsed like any outside data. */
const stateSchema = z.object({
  runId: z.uuid(),
  userId: z.uuid(),
  messages: z.array(messageSchema),
  iteration: z.number().int().nonnegative(),
  toolCallCount: z.number().int().nonnegative(),
  isTainted: z.boolean(),
  // Checkpoints written before approvals named the untrusted content read had no list.
  untrustedReads: z.array(z.string().max(200)).max(MAX_UNTRUSTED_READS).default([]),
  // Checkpoints written before screening (ADR-142) had no flagged reads.
  flaggedReads: z.array(z.string().max(200)).max(MAX_UNTRUSTED_READS).default([]),
  explicitRequest: z.boolean(),
  // Checkpoints written before per-tool requests asked for no tool by name.
  requestedTools: z.array(z.string().max(100)).max(20).default([]),
  pending: z.array(toolCallSchema),
  callCounts: z.record(z.string(), z.number().int().nonnegative()),
  summaries: z.array(z.object({ toolId: z.string(), status: z.string() })),
  // Checkpoints written before plan revision (ADR-090) had no failed steps recorded.
  revisions: z
    .array(
      z.object({
        iteration: z.number().int().nonnegative(),
        toolId: z.string(),
        status: z.string(),
        notRun: z.array(z.string()),
      }),
    )
    .default([]),
  elapsedMs: z.number().nonnegative(),
  // Checkpoints written before runs carried a data class were all personal.
  dataClass: z.enum(DATA_CLASSES).default("personal"),
  // Checkpoints written before capability profiles were all general runs the owner started.
  profile: z.enum(PROFILE_IDS).default("general"),
  depth: z.number().int().min(0).max(MAX_RUN_DEPTH).default(0),
  limits: z
    .object({
      maxIterations: z.number().int().positive(),
      maxToolCalls: z.number().int().positive(),
      wallTimeMs: z.number().positive(),
      maxIdenticalCalls: z.number().int().positive(),
      // Stored limits are a sub-run's, which is a background run.
      maxPlanRevisions: z.number().int().nonnegative().default(4),
    })
    .optional(),
});

/** The checkpoint as run state; undefined when it does not parse. */
export function parseRunState(stored: unknown): RunState | undefined {
  const { success, data } = stateSchema.safeParse(stored);
  if (!success) {
    return undefined;
  }
  const { limits, ...rest } = data;
  return limits === undefined ? rest : { ...rest, limits };
}
