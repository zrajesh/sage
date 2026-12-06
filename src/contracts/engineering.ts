/**
 * Engineering contracts shared by the API and the interface (ENG, ADR-070). A task names a chosen
 * repository and, for pull request tasks, the pull request number. The answer's findings cite file
 * and line; `unread` lists the relevant files Sage did not read.
 */
import { z } from "zod";
import { repositoryNameSchema } from "./github";

export const ENGINEERING_KINDS = ["analysis", "pr_summary", "review", "impact"] as const;
export type EngineeringKind = (typeof ENGINEERING_KINDS)[number];

const pullRequestNumber = z.number().int().positive().max(10_000_000);

export const engineeringInputSchema = z.discriminatedUnion("kind", [
  z.object({ repository: repositoryNameSchema, kind: z.literal("analysis") }),
  z.object({
    repository: repositoryNameSchema,
    kind: z.enum(["pr_summary", "review", "impact"]),
    number: pullRequestNumber,
  }),
]);
export type EngineeringInput = z.infer<typeof engineeringInputSchema>;

export const engineeringFindingSchema = z.object({
  text: z.string(),
  severity: z.enum(["high", "medium", "low"]),
  path: z.string(),
  line: z.number().int().positive(),
});

/** The most findings one answer shows; the rest are counted. */
export const MAX_SHOWN_FINDINGS = 15;

export const engineeringResultSchema = z.discriminatedUnion("status", [
  z.object({
    status: z.literal("ok"),
    answer: z.object({
      summary: z.string(),
      findings: z.array(engineeringFindingSchema),
      droppedFindings: z.number().int().nonnegative(),
      /** Supported findings past the most an answer shows (MAX_SHOWN_FINDINGS). */
      moreFindings: z.number().int().nonnegative(),
      unread: z.array(z.string()),
    }),
  }),
  z.object({ status: z.literal("waiting"), resetAt: z.string() }),
  z.object({ status: z.literal("failed"), code: z.enum(["no_model", "bad_model_output"]) }),
]);
export type EngineeringResult = z.infer<typeof engineeringResultSchema>;
