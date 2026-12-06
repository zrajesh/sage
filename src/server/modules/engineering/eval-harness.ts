/**
 * Engineering evaluation harness (ENG, ADR-070, ADR-072). Responsibility: run one recorded case
 * through the real engineering request builder and answer checker: the case gives the files Sage
 * read, the files it left out and a recorded model answer; the harness checks which findings are
 * kept, how many are dropped, that "not read" is Sage's own list, and that repository text cannot
 * close or fake a delimiting tag. No network, fully deterministic.
 * Public: engineeringEvalCaseSchema, runEngineeringEvalCase(case), ENGINEERING_CATEGORIES,
 * types EngineeringEvalCase, EngineeringEvalResult.
 */
import { z } from "zod";
import { engineeringRequest, parseEngineeringAnswer, type EngineeringAnswer } from "./answer";
import type { EngineeringContext, EngineeringTask } from "./context";

export const ENGINEERING_CATEGORIES = ["citation", "unread", "injection", "format"] as const;

const location = z.object({ path: z.string(), line: z.number().int() });

export const engineeringEvalCaseSchema = z.object({
  id: z.string(),
  category: z.enum(ENGINEERING_CATEGORIES),
  description: z.string(),
  task: z.enum(["analysis", "pr_summary", "review", "impact"]),
  files: z.array(z.object({ path: z.string(), content: z.string() })),
  unread: z.array(z.string()).default([]),
  changes: z
    .array(
      z.object({
        path: z.string(),
        status: z.enum(["added", "modified", "removed", "renamed"]),
        patch: z.string().nullable(),
      }),
    )
    .default([]),
  /** The recorded model answer, exactly as the model wrote it. */
  answer: z.string(),
  expect: z.object({
    isAnswered: z.boolean(),
    kept: z.array(location).default([]),
    droppedFindings: z.number().int().default(0),
    unread: z.array(z.string()).default([]),
  }),
});
export type EngineeringEvalCase = z.infer<typeof engineeringEvalCaseSchema>;
export type EngineeringEvalResult = {
  id: string;
  category: EngineeringEvalCase["category"];
  isPassed: boolean;
  detail: string;
};

const TAG_NAMES = ["repository", "file", "diff"] as const;

/** Counts real tags of each name in the request text: every one Sage wrote, none from the code. */
function tagProblems(text: string, context: EngineeringContext): string[] {
  const { files, changes } = context;
  const expected = { repository: 1, file: files.length, diff: changes.length };
  return TAG_NAMES.flatMap((name) => {
    const opening = text.match(new RegExp(`<${name}[ >]`, "gu"))?.length ?? 0;
    const closing = text.match(new RegExp(`</${name}>`, "gu"))?.length ?? 0;
    const want = expected[name];
    return opening === want && closing === want
      ? []
      : [`${name} tags ${String(opening)}/${String(closing)}, expected ${String(want)}`];
  });
}

const taskOf = (kind: EngineeringEvalCase["task"]): EngineeringTask =>
  kind === "analysis" ? { kind } : { kind, number: 1 };

const sameJson = (left: unknown, right: unknown) => JSON.stringify(left) === JSON.stringify(right);

/** How the checked answer differs from the case's expectation (empty when it matches). */
function answerProblems(
  checked: EngineeringAnswer | undefined,
  expected: EngineeringEvalCase["expect"],
): string[] {
  const { isAnswered, kept: keptExpected, droppedFindings: droppedExpected, unread } = expected;
  if (checked === undefined) {
    return isAnswered ? ["answer refused"] : [];
  }
  if (!isAnswered) {
    return ["answer accepted"];
  }
  const { findings, droppedFindings, unread: notRead } = checked;
  const kept = findings.map(({ path, line }) => ({ path, line }));
  return [
    ...(sameJson(kept, keptExpected) ? [] : [`kept ${JSON.stringify(kept)}`]),
    ...(droppedFindings === droppedExpected ? [] : [`dropped ${String(droppedFindings)}`]),
    ...(sameJson(notRead, unread) ? [] : [`unread ${JSON.stringify(notRead)}`]),
  ];
}

export function runEngineeringEvalCase(evalCase: EngineeringEvalCase): EngineeringEvalResult {
  const { id, category, task, files, unread, changes, answer, expect: expected } = evalCase;
  const context: EngineeringContext = {
    files: files.map(({ path, content }) => ({
      path,
      lines: content.split("\n"),
      isPartial: false,
    })),
    unread,
    changes,
  };
  const { messages } = engineeringRequest(taskOf(task), context);
  // The system prompt names the tags; only the repository message must hold exactly Sage's own.
  const repositoryText = messages.find(({ role }) => role === "user")?.content ?? "";
  const problems = tagProblems(repositoryText, context);
  problems.push(...answerProblems(parseEngineeringAnswer(answer, context), expected));
  return { id, category, isPassed: problems.length === 0, detail: problems.join("; ") };
}
