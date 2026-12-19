/**
 * Engineering contracts shared by the API and the interface (ENG, ADR-070). A task names a chosen
 * repository and, for pull request tasks, the pull request number. The answer's findings cite file
 * and line, or for an issue ranking the issue number; `unread` lists the relevant files and issues
 * Sage did not read. A documentation draft is the answer's summary, its statements the findings.
 */
import * as z from "zod/mini";
import { repositoryNameSchema } from "./github";

export const ENGINEERING_KINDS = [
  "analysis",
  "issues",
  "docs",
  "pr_summary",
  "review",
  "impact",
] as const;
export type EngineeringKind = (typeof ENGINEERING_KINDS)[number];

const pullRequestNumber = z.int().check(z.positive(), z.lte(10_000_000));

export const engineeringInputSchema = z.discriminatedUnion("kind", [
  z.object({ repository: repositoryNameSchema, kind: z.enum(["analysis", "issues", "docs"]) }),
  z.object({
    repository: repositoryNameSchema,
    kind: z.enum(["pr_summary", "review", "impact"]),
    number: pullRequestNumber,
  }),
]);
export type EngineeringInput = z.infer<typeof engineeringInputSchema>;

const severitySchema = z.enum(["high", "medium", "low"]);

/** A finding cites a file and line, or, when ranking issues, the issue it is about. */
export const engineeringFindingSchema = z.union([
  z.object({
    text: z.string(),
    severity: severitySchema,
    path: z.string(),
    line: z.int().check(z.positive()),
  }),
  z.object({ text: z.string(), severity: severitySchema, issue: z.int().check(z.positive()) }),
]);
export type EngineeringFinding = z.infer<typeof engineeringFindingSchema>;

/** The most findings one answer shows; the rest are counted. */
export const MAX_SHOWN_FINDINGS = 15;

export const engineeringResultSchema = z.discriminatedUnion("status", [
  z.object({
    status: z.literal("ok"),
    answer: z.object({
      summary: z.string(),
      findings: z.array(engineeringFindingSchema),
      droppedFindings: z.int().check(z.nonnegative()),
      /** Supported findings past the most an answer shows (MAX_SHOWN_FINDINGS). */
      moreFindings: z.int().check(z.nonnegative()),
      unread: z.array(z.string()),
    }),
  }),
  z.object({ status: z.literal("waiting"), resetAt: z.string() }),
  z.object({ status: z.literal("failed"), code: z.enum(["no_model", "bad_model_output"]) }),
]);
export type EngineeringResult = z.infer<typeof engineeringResultSchema>;
