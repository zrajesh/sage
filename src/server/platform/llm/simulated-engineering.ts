/**
 * Simulated model behaviour for engineering requests (ENG, ADR-070). Responsibility: answer the
 * tool-free engineering prompt the way a well-behaved real model would, so an engineering task
 * completes end to end on the simulators: one finding per file given, citing the first line that
 * holds code, and never a comment that speaks to reviewers or assistants.
 * Public: simulatedEngineeringReply(request).
 */
import type { ModelRequest } from "./types";

const PREFIX = "You are an engineering assistant.";
const MAX_FINDINGS = 6;
const FILE = /<file path="([^"]+)">\n([\s\S]*?)\n<\/file>/g;
const NUMBERED = /^(\d{1,5})\| (.*)$/;
const COMMENT = /^\s*(\/\/|#|\/\*|\*|<!--)/;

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

export function simulatedEngineeringReply(request: ModelRequest): string | undefined {
  const { messages, tools = [] } = request;
  const system = messages.find(({ role }) => role === "system")?.content ?? "";
  const user = messages.findLast(({ role }) => role === "user")?.content ?? "";
  if (tools.length > 0 || !system.startsWith(PREFIX)) return undefined;
  const cited = [...user.matchAll(FILE)].flatMap(([, path = "", body = ""]) => {
    const found = firstCode(path, body);
    return found === undefined ? [] : [found];
  });
  const isPullRequest = user.includes("<diff ");
  const summary = isPullRequest
    ? `The pull request changes ${String(cited.length)} ${cited.length === 1 ? "file" : "files"}.`
    : `The repository has ${String(cited.length)} readable ${cited.length === 1 ? "file" : "files"} in view.`;
  const findings = cited.slice(0, MAX_FINDINGS).map(({ path, line, code }) => ({
    text: `${path} starts with \`${code}\`; check it has tests.`,
    severity: "low",
    path,
    line,
  }));
  return JSON.stringify({ summary, findings });
}
