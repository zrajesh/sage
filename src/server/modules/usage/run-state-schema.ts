/**
 * The stored form of an agent run's checkpoint. Checkpoints are read back from storage, so they are
 * parsed like any outside data; fields added later have defaults that describe older checkpoints.
 * Public: parseRunState.
 */
import * as z from "zod/mini";
import {
  MAX_RUN_DEPTH,
  MAX_UNTRUSTED_READS,
  PROFILE_IDS,
  type RunState,
} from "@/server/agent/types";
import { DATA_CLASSES, toolCallSchema } from "@/server/platform/llm/types";
import { MAX_OWNER_URL_CHARS, MAX_OWNER_URLS } from "@/server/modules/tools/service";

const messageSchema = z.union([
  z.object({ role: z.enum(["system", "user", "assistant"]), content: z.string() }),
  z.object({ role: z.literal("tool"), toolCallId: z.string(), content: z.string() }),
]);

/** Checkpoints are read back from storage, so they are parsed like any outside data. */
const stateSchema = z.object({
  runId: z.uuid(),
  userId: z.uuid(),
  messages: z.array(messageSchema),
  iteration: z.int().check(z.nonnegative()),
  toolCallCount: z.int().check(z.nonnegative()),
  isTainted: z.boolean(),
  // Checkpoints written before approvals named the untrusted content read had no list.
  untrustedReads: z._default(
    z.array(z.string().check(z.maxLength(200))).check(z.maxLength(MAX_UNTRUSTED_READS)),
    [],
  ),
  // Checkpoints written before screening (ADR-142) had no flagged reads.
  flaggedReads: z._default(
    z.array(z.string().check(z.maxLength(200))).check(z.maxLength(MAX_UNTRUSTED_READS)),
    [],
  ),
  explicitRequest: z.boolean(),
  // Checkpoints written before per-tool requests asked for no tool by name.
  requestedTools: z._default(
    z.array(z.string().check(z.maxLength(100))).check(z.maxLength(20)),
    [],
  ),
  // Checkpoints written before ADR-171 hold no owner addresses: a tainted run opens no page.
  ownerUrls: z._default(
    z.array(z.string().check(z.maxLength(MAX_OWNER_URL_CHARS))).check(z.maxLength(MAX_OWNER_URLS)),
    [],
  ),
  pending: z.array(toolCallSchema),
  callCounts: z.record(z.string(), z.int().check(z.nonnegative())),
  summaries: z.array(z.object({ toolId: z.string(), status: z.string() })),
  // Checkpoints written before plan revision (ADR-090) had no failed steps recorded.
  revisions: z._default(
    z.array(
      z.object({
        iteration: z.int().check(z.nonnegative()),
        toolId: z.string(),
        status: z.string(),
        notRun: z.array(z.string()),
      }),
    ),
    [],
  ),
  elapsedMs: z.number().check(z.nonnegative()),
  // Checkpoints written before runs carried a data class were all personal.
  dataClass: z._default(z.enum(DATA_CLASSES), "personal"),
  // Checkpoints written before capability profiles were all general runs the owner started.
  profile: z._default(z.enum(PROFILE_IDS), "general"),
  depth: z._default(z.int().check(z.gte(0), z.lte(MAX_RUN_DEPTH)), 0),
  limits: z.optional(
    z.object({
      maxIterations: z.int().check(z.positive()),
      maxToolCalls: z.int().check(z.positive()),
      wallTimeMs: z.number().check(z.positive()),
      maxIdenticalCalls: z.int().check(z.positive()),
      // Stored limits are a sub-run's, which is a background run.
      maxPlanRevisions: z._default(z.int().check(z.nonnegative()), 4),
    }),
  ),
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
