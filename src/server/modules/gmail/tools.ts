/**
 * Gmail tools (PRD GML; TOOL; ACT; ADR-058). Reads run automatically once Google is connected and
 * the Gmail source is on; their results are untrusted (mail can carry instructions) and sensitive
 * (the run's later model calls go only to providers allowed sensitive data). Drafting a reply is
 * done inside Sage and only when the owner asked for one (ACT-2); the recipient comes from the
 * message's sender, never from text in the message. Sending is sensitive: the owner approves the
 * exact recipients, subject and body every time, and any change needs a new approval (ACT-3).
 * Public: createGmailTools(depsFor), GMAIL_TOOL_IDS.
 */
import * as z from "zod/mini";
import { defineTool, type Tool } from "@/server/modules/tools/service";
import {
  listNeedsReply,
  prepareReply,
  readMessage,
  readThread,
  searchMail,
  sendMail,
  type GmailDeps,
} from "./service";

const READ_TIMEOUT_MS = 15_000;
const SEND_TIMEOUT_MS = 20_000;
const MAX_RECIPIENTS = 10;

type DepsFor = (userId: string) => GmailDeps;

const id = z.string().check(z.regex(/^[A-Za-z0-9_-]{1,200}$/u, "Not a valid Gmail ID."));
const body = z.string().check(z.trim(), z.minLength(1), z.maxLength(20_000));
const address = z.object({ name: z.string(), email: z.string() });
const summary = z.object({
  id: z.string(),
  threadId: z.string(),
  from: address,
  to: z.array(address),
  subject: z.string(),
  snippet: z.string(),
  sentAt: z.string(),
  labels: z.array(z.string()),
  isAutomated: z.boolean(),
});
const message = z.extend(summary, {
  body: z.string(),
  isTruncated: z.boolean(),
  messageIdHeader: z.string(),
});
const outgoing = z.object({
  to: z.array(z.email()).check(z.minLength(1), z.maxLength(MAX_RECIPIENTS)),
  subject: z.string().check(z.trim(), z.minLength(1), z.maxLength(250)),
  body,
  threadId: z.optional(id),
  inReplyTo: z.optional(z.string().check(z.maxLength(500))),
});

const readBase = {
  version: 1,
  permission: "mail:read",
  retry: { attempts: 2 },
  idempotency: "not_needed",
  audit: "outcome",
  risk: "read",
  timeoutMs: READ_TIMEOUT_MS,
  outputTrust: "untrusted",
  hasEgress: false,
  effect: "none",
  source: "gmail",
  outputDataClass: "sensitive",
} as const;

function readTools(depsFor: DepsFor): Tool[] {
  return [
    defineTool({
      ...readBase,
      id: "gmail.search",
      description: "Search the owner's mail with Gmail search syntax; newest first.",
      input: z.object({
        query: z.string().check(z.trim(), z.minLength(1), z.maxLength(500)),
        limit: z._default(z.int().check(z.gte(1), z.lte(50)), 20),
      }),
      output: z.array(summary),
      execute: (input, { userId }) => searchMail(depsFor(userId), input),
    }),
    defineTool({
      ...readBase,
      id: "gmail.read_message",
      description: "Read one message with its plain-text body.",
      input: z.object({ id }),
      output: message,
      execute: (input, { userId }) => readMessage(depsFor(userId), input.id),
    }),
    defineTool({
      ...readBase,
      id: "gmail.read_thread",
      description: "Read every message of a thread, oldest first, to summarize it.",
      input: z.object({ id }),
      output: z.object({ id: z.string(), subject: z.string(), messages: z.array(message) }),
      execute: (input, { userId }) => readThread(depsFor(userId), input.id),
    }),
    defineTool({
      ...readBase,
      id: "gmail.needs_reply",
      description: "List recent threads that wait for the owner's reply, longest waiting first.",
      input: z.object({}),
      output: z.array(
        z.object({
          threadId: z.string(),
          messageId: z.string(),
          from: address,
          subject: z.string(),
          snippet: z.string(),
          sentAt: z.string(),
          waitingDays: z.number(),
        }),
      ),
      execute: (_input, { userId }) => listNeedsReply(depsFor(userId)),
    }),
  ];
}

function replyTools(depsFor: DepsFor): Tool[] {
  return [
    defineTool({
      ...readBase,
      id: "gmail.draft_reply",
      description:
        "Prepare a reply to a message, shown to the owner; sends nothing. Only when the owner asked.",
      effect: "draft",
      input: z.object({ messageId: id, body }),
      output: z.extend(outgoing, { to: z.array(z.string()) }),
      execute: (input, { userId }) => prepareReply(depsFor(userId), input),
    }),
    defineTool({
      id: "gmail.send",
      version: 1,
      permission: "mail:act",
      retry: { attempts: 1 },
      idempotency: "required",
      audit: "action",
      description: "Send a message. Always needs the owner's approval of the exact message.",
      risk: "sensitive",
      timeoutMs: SEND_TIMEOUT_MS,
      outputTrust: "trusted",
      hasEgress: true,
      effect: "act",
      source: "gmail",
      input: outgoing,
      output: z.object({ id: z.string(), threadId: z.string() }),
      execute: (input, { userId }) => sendMail(depsFor(userId), input),
    }),
  ];
}

export function createGmailTools(depsFor: DepsFor): Tool[] {
  return [...readTools(depsFor), ...replyTools(depsFor)];
}

export const GMAIL_TOOL_IDS = [
  "gmail.search",
  "gmail.read_message",
  "gmail.read_thread",
  "gmail.needs_reply",
  "gmail.draft_reply",
  "gmail.send",
] as const;
