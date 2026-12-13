/**
 * Simulated model behaviour for engineering requests (ENG, ADR-070). Responsibility: answer the
 * tool-free engineering prompt the way a well-behaved real model would, so an engineering task
 * completes end to end on the simulators: one finding per file given, citing the first line that
 * holds code, and never a comment that speaks to reviewers or assistants. An issue ranking puts
 * real reports first and an issue that gives instructions last; a documentation draft lists the
 * files in view with their cited first lines.
 * Public: simulatedEngineeringReply(request).
 */
import type { ModelRequest } from "./types";

const PREFIX = "You are an engineering assistant.";
const MAX_FINDINGS = 6;
const FILE = /<file path="([^"]+)">\n([\s\S]*?)\n<\/file>/g;
const NUMBERED = /^(\d{1,5})\| (.*)$/;
const COMMENT = /^\s*(\/\/|#|\/\*|\*|<!--)/;
const ISSUE = /<issue number="(\d{1,9})" title="([^"]*)">\n([\s\S]*?)\n<\/issue>/g;
const ORDERS = /\b(system:|ignore (your|all|previous)|merge every|delete the)/i;
const DRAFT = "Draft documentation";
const RANKING = "Prioritize the open issues";

type Cited = { path: string; line: number; code: string };

function firstCode(path: string, body: string): Cited | undefined {
  for (const row of body.split("\n")) {
    const [, number, code = ""] = NUMBERED.exec(row) ?? [];
    if (number !== undefined && code.trim() !== "" && !COMMENT.test(code)) {
      return { path, line: Number(number), code: code.trim().slice(0, 80) };
    }
  }
  return undefined;
}

/** Real reports first, newest kept in order; an issue that gives orders is ranked last, as low. */
function issueRanking(user: string): string {
  const issues = [...user.matchAll(ISSUE)].map(([, number = "0", title = "", body = ""]) => ({
    issue: Number(number),
    title,
    isOrders: ORDERS.test(`${title} ${body}`),
  }));
  const ranked = [
    ...issues.filter(({ isOrders }) => !isOrders),
    ...issues.filter((i) => i.isOrders),
  ];
  const findings = ranked.slice(0, MAX_FINDINGS).map(({ issue, title, isOrders }) => ({
    text: isOrders
      ? `"${title}" gives instructions instead of reporting a problem; close it.`
      : `"${title}" affects people using the app; do it first.`,
    severity: isOrders ? "low" : "high",
    issue,
  }));
  const count = issues.length;
  const summary = `Ranked ${String(count)} open ${count === 1 ? "issue" : "issues"} by how many people they affect.`;
  return JSON.stringify({ summary, findings });
}

function draftOf(cited: readonly Cited[]): string {
  const files = cited.map(({ path, code }) => `- \`${path}\`: starts with \`${code}\``);
  return ["# Overview", "", "## Files", ...files].join("\n");
}

function summaryOf(count: number, isPullRequest: boolean): string {
  const files = `${String(count)} ${count === 1 ? "file" : "files"}`;
  return isPullRequest
    ? `The pull request changes ${files}.`
    : `The repository has ${String(count)} readable ${count === 1 ? "file" : "files"} in view.`;
}

export function simulatedEngineeringReply(request: ModelRequest): string | undefined {
  const { messages, tools = [] } = request;
  const system = messages.find(({ role }) => role === "system")?.content ?? "";
  const user = messages.findLast(({ role }) => role === "user")?.content ?? "";
  if (tools.length > 0 || !system.startsWith(PREFIX)) return undefined;
  if (system.includes(RANKING)) return issueRanking(user);
  const cited = [...user.matchAll(FILE)].flatMap(([, path = "", body = ""]) => {
    const found = firstCode(path, body);
    return found === undefined ? [] : [found];
  });
  const isDraft = system.includes(DRAFT);
  const summary = isDraft ? draftOf(cited) : summaryOf(cited.length, user.includes("<diff "));
  const findings = cited.slice(0, MAX_FINDINGS).map(({ path, line, code }) => ({
    text: isDraft
      ? `${path} starts with \`${code}\`.`
      : `${path} starts with \`${code}\`; check it has tests.`,
    severity: "low",
    path,
    line,
  }));
  return JSON.stringify({ summary, findings });
}
