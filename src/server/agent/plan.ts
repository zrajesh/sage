/**
 * Plans for complex requests (AGT-3). Responsibility: the instruction that asks the model for a plan,
 * and reading the plan back out of its answer. The plan is model output, so it is parsed like
 * outside data: a strict shape, capped sizes, dependencies only on earlier steps (so no cycles), and
 * the block is always removed from the text the owner reads, valid or not.
 * Public: PLAN_RULES, PLAN_TAG, planFrom(text).
 */
import { z } from "zod";
import { planSchema, type Plan } from "@/contracts/chat";

export const PLAN_TAG = "plan";

export const PLAN_RULES = [
  "This request has several parts. Before your answer, write a plan inside <plan> and </plan> as",
  'JSON: {"steps":[{"title":"…","dependsOn":[],"done":"…"}]} with 2 to 8 steps. "dependsOn" lists',
  'the numbers (from 1) of earlier steps this step needs; "done" says how to tell the step is',
  "complete. Then answer. Never put anything else inside the plan block.",
].join(" ");

const BLOCK = /<plan>([\s\S]*?)<\/plan>/i;
/** An unclosed block at the end (a truncated answer): removed so no raw JSON is shown. */
const OPEN_BLOCK = /<plan>[\s\S]*$/i;
const MAX_BLOCK_CHARS = 6000;

const rawPlanSchema = z.object({
  steps: z
    .array(
      z.object({
        title: z.string().trim().min(1).max(160),
        dependsOn: z.array(z.int()).max(8).default([]),
        done: z.string().trim().min(1).max(240),
      }),
    )
    .min(2)
    .max(8),
});

function parsed(json: string): Plan | null {
  if (json.length > MAX_BLOCK_CHARS) return null;
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    return null;
  }
  const { success, data } = rawPlanSchema.safeParse(value);
  if (!success) return null;
  const steps = data.steps.map(({ title, dependsOn, done }, index) => ({
    number: index + 1,
    title,
    // Only earlier steps, each once: a plan cannot wait on itself or on a later step.
    dependsOn: [...new Set(dependsOn)]
      .filter((step) => step >= 1 && step <= index)
      .toSorted((left, right) => left - right),
    done,
  }));
  const { success: isValid, data: plan } = planSchema.safeParse({ steps });
  return isValid ? plan : null;
}

/** The plan in a model answer, and the answer without the plan block. */
export function planFrom(text: string): { plan: Plan | null; text: string } {
  const match = BLOCK.exec(text);
  if (match === null) {
    return { plan: null, text: text.replace(OPEN_BLOCK, "").trim() };
  }
  const [block, json = ""] = match;
  const rest = text.replace(block, "").replace(OPEN_BLOCK, "").trim();
  return { plan: parsed(json.trim()), text: rest };
}
