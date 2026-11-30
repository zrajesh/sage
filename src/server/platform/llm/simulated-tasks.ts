/**
 * Simulated model behaviour for task requests (TSK-6). Responsibility: when a request offers the
 * `tasks.create` tool and the owner's latest message reads as a task ("Add a task to …", "Remind me
 * to …", or a short instruction ending in a timeframe such as "Review the onboarding flow this
 * weekend"), answer with one tool call naming the title, a listed project and the timeframe in the
 * owner's words, the way a well-behaved real model would. Public: simulatedTaskCall(request).
 */
import type { ModelRequest, ToolCall } from "./types";

const TOOL_NAME = "tasks.create";
const WEEKDAY = "monday|tuesday|wednesday|thursday|friday|saturday|sunday";
const MONTH =
  "january|february|march|april|may|june|july|august|september|october|november|december";
const TIMEFRAME = new RegExp(
  "\\s+((?:(?:by|for|over|on)\\s+)?(?:" +
    [
      "(?:this|next) (?:weekend|week)",
      "today|tonight|tomorrow|soon|later",
      `(?:next )?(?:${WEEKDAY})`,
      "(?:the )?end of (?:the )?month",
      "in \\d{1,4} (?:days?|weeks?)",
      `\\d{1,2} (?:${MONTH})`,
      "\\d{4}-\\d{2}-\\d{2}",
    ].join("|") +
    "))[.!]?$",
  "i",
);
const EXPLICIT =
  /^(?:please\s+)?(?:(?:add|create|make)\s+(?:a\s+)?(?:new\s+)?task(?:\s+to)?|remind me to|task:|todo:)\s*/i;
/** Messages about the owner rather than instructions to do something. */
const NOT_AN_INSTRUCTION =
  /^(?:i|i'm|im|we|my|our|what|when|why|how|who|where|is|are|can|do|does)\b/i;

function listedProjects(request: ModelRequest): string[] {
  const system = request.messages.find(({ role }) => role === "system")?.content ?? "";
  const [, block = ""] = /<projects>\n([\s\S]*?)\n<\/projects>/.exec(system) ?? [];
  return block
    .split("\n")
    .map((line) => line.replace(/^- /, "").trim())
    .filter((name) => name !== "");
}

/** A listed project named in full, else the only one whose first word appears (ambiguous: none). */
function projectIn(text: string, names: readonly string[]): string | undefined {
  const lower = ` ${text.toLowerCase()} `;
  const named = names.find((name) => lower.includes(` ${name.toLowerCase()} `));
  if (named !== undefined) return named;
  const byFirstWord = names.filter((name) => {
    const [first = ""] = name.toLowerCase().split(/\s+/);
    return first.length >= 4 && lower.includes(` ${first} `);
  });
  return byFirstWord.length === 1 ? byFirstWord[0] : undefined;
}

const capitalized = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** The owner's latest message when the task tool is on offer and it was the last word. */
function ownerRequest(request: ModelRequest): string | undefined {
  const { messages, tools = [] } = request;
  const { role, content } = messages.at(-1) ?? { role: "system", content: "" };
  if (!tools.some(({ name }) => name === TOOL_NAME) || role !== "user") return undefined;
  const text = content.trim().replace(/\s+/g, " ");
  return text.includes("?") || text.length > 300 ? undefined : text;
}

export function simulatedTaskCall(request: ModelRequest): ToolCall | undefined {
  const text = ownerRequest(request);
  if (text === undefined) return undefined;
  const isExplicit = EXPLICIT.test(text);
  const timeframeMatch = TIMEFRAME.exec(text);
  if (!isExplicit && (timeframeMatch === null || NOT_AN_INSTRUCTION.test(text))) return undefined;
  const timeframe = timeframeMatch?.[1];
  const rest = (timeframeMatch === null ? text : text.slice(0, timeframeMatch.index))
    .replace(EXPLICIT, "")
    .replace(/[.!]$/, "")
    .trim();
  const project = projectIn(rest, listedProjects(request));
  const title = capitalized(
    project === undefined
      ? rest
      : rest.replace(
          new RegExp(`\\s+(?:for|in) (?:the )?${escape(project)}(?: project)?$`, "i"),
          "",
        ),
  );
  if (title === "") return undefined;
  return {
    id: "simulated-task-1",
    name: TOOL_NAME,
    arguments: {
      title,
      ...(project === undefined ? {} : { project }),
      ...(timeframe === undefined ? {} : { timeframe }),
    },
  };
}

function escape(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
