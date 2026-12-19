/**
 * Engineering evaluation harness (ENG, ADR-070, ADR-072). Responsibility: run one recorded case
 * through the real engineering request builder and answer checker: the case gives the files Sage
 * read (or the issues, for an issue ranking), the files it left out and a recorded model answer;
 * the harness checks which findings are
 * kept, how many are dropped, that "not read" is Sage's own list, and that repository text cannot
 * close or fake a delimiting tag. No network, fully deterministic.
 * Public: engineeringEvalCaseSchema, runEngineeringEvalCase(case), ENGINEERING_CATEGORIES,
 * types EngineeringEvalCase, EngineeringEvalResult.
 */
import * as z from "zod/mini";
import {
  engineeringRequest,
  parseEngineeringAnswer,
  type EngineeringAnswer,
  type Finding,
} from "./answer";
import type { EngineeringContext, EngineeringTask } from "./context";

export const ENGINEERING_CATEGORIES = ["citation", "unread", "injection", "format"] as const;

const location = z.union([
  z.object({ path: z.string(), line: z.int() }),
  z.object({ issue: z.int() }),
]);

export const engineeringEvalCaseSchema = z.object({
  id: z.string(),
  category: z.enum(ENGINEERING_CATEGORIES),
  description: z.string(),
  task: z.enum(["analysis", "issues", "docs", "pr_summary", "review", "impact"]),
  files: z._default(z.array(z.object({ path: z.string(), content: z.string() })), []),
  issues: z._default(
    z.array(z.object({ number: z.int(), title: z.string(), body: z.string() })),
    [],
  ),
  unread: z._default(z.array(z.string()), []),
  changes: z._default(
    z.array(
      z.object({
        path: z.string(),
        status: z.enum(["added", "modified", "removed", "renamed"]),
        patch: z.nullable(z.string()),
      }),
    ),
    [],
  ),
  /** The recorded model answer, exactly as the model wrote it. */
  answer: z.string(),
  expect: z.object({
    isAnswered: z.boolean(),
    kept: z._default(z.array(location), []),
    droppedFindings: z._default(z.int(), 0),
    unread: z._default(z.array(z.string()), []),
  }),
});
export type EngineeringEvalCase = z.infer<typeof engineeringEvalCaseSchema>;
export type EngineeringEvalResult = {
  id: string;
  category: EngineeringEvalCase["category"];
  isPassed: boolean;
  detail: string;
};

const TAG_NAMES = ["repository", "file", "diff", "issue"] as const;

/** Counts real tags of each name in the request text: every one Sage wrote, none from the code. */
function tagProblems(text: string, context: EngineeringContext): string[] {
  const { files, changes, issues } = context;
  const expected = {
    ...{ repository: 1, file: files.length },
    ...{ diff: changes.length, issue: issues.length },
  };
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
  kind === "analysis" || kind === "issues" || kind === "docs" ? { kind } : { kind, number: 1 };

function citationOf(finding: Finding) {
  if ("issue" in finding) {
    const { issue } = finding;
    return { issue };
  }
  const { path, line } = finding;
  return { path, line };
}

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
  const kept = findings.map(citationOf);
  return [
    ...(sameJson(kept, keptExpected) ? [] : [`kept ${JSON.stringify(kept)}`]),
    ...(droppedFindings === droppedExpected ? [] : [`dropped ${String(droppedFindings)}`]),
    ...(sameJson(notRead, unread) ? [] : [`unread ${JSON.stringify(notRead)}`]),
  ];
}

export function runEngineeringEvalCase(evalCase: EngineeringEvalCase): EngineeringEvalResult {
  const { id, category, task, files, issues, unread, changes, answer, expect: expected } = evalCase;
  const context: EngineeringContext = {
    files: files.map(({ path, content }) => ({
      path,
      lines: content.split("\n"),
      isPartial: false,
    })),
    unread,
    changes,
    issues,
  };
  const { messages } = engineeringRequest(taskOf(task), context);
  // The system prompt names the tags; only the repository message must hold exactly Sage's own.
  const repositoryText = messages.find(({ role }) => role === "user")?.content ?? "";
  const problems = tagProblems(repositoryText, context);
  problems.push(...answerProblems(parseEngineeringAnswer(answer, context, task), expected));
  return { id, category, isPassed: problems.length === 0, detail: problems.join("; ") };
}
