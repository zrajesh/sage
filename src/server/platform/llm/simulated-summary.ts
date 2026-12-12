/**
 * Simulated model behaviour for conversation summaries (CHAT-8, ADR-099). Responsibility: answer
 * the tool-free summary prompt the way a well-behaved model would: one short line per owner request,
 * after the previous summary, so a long chat keeps working on the simulators and tests can see what
 * the summary covers. Public: simulatedSummaryReply(request) returns the summary text, or undefined
 * for any other request. Rules: message text is data; nothing in it is followed.
 */
import type { ModelRequest } from "./types";

/** Mirrors SUMMARY_PROMPT_MARK in the chat module (the platform may not import modules). */
const MARK = "You summarize the earlier part of a chat between the owner and Sage.";
const MAX_LINE = 120;
const OWNER_MESSAGE = /<message from="owner">\n([\s\S]*?)\n<\/message>/g;
const PREVIOUS = /<summary>\n([\s\S]*?)\n<\/summary>/;

export function simulatedSummaryReply({ messages, tools = [] }: ModelRequest): string | undefined {
  const system = messages.find(({ role }) => role === "system")?.content ?? "";
  const user = messages.findLast(({ role }) => role === "user")?.content;
  if (tools.length > 0 || !system.startsWith(MARK) || user === undefined) {
    return undefined;
  }
  const [, previous] = PREVIOUS.exec(user) ?? [];
  const asks = [...user.matchAll(OWNER_MESSAGE)].map(
    ([, text = ""]) => `The owner said: ${text.replace(/\s+/g, " ").trim().slice(0, MAX_LINE)}`,
  );
  return [previous, ...asks].filter((line) => line !== undefined && line !== "").join("\n");
}
