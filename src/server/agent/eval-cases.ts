/**
 * The evaluation cases shipped with the app (ADV-6, ADR-094), so a smoke evaluation queued from the
 * monitoring screen scores the same cases as `pnpm eval`. Parsed once, on first use.
 * Public: evaluationCases.
 */
import * as z from "zod/mini";
import phase1 from "../../../evals/cases/phase1.json";
import { evalCaseSchema, type EvalCase } from "./eval-harness";

let parsed: readonly EvalCase[] | undefined;

export function evaluationCases(): readonly EvalCase[] {
  parsed ??= z.array(evalCaseSchema).parse(phase1);
  return parsed;
}
