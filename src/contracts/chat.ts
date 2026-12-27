/** Chat contracts shared by the API and the interface. */
import * as z from "zod/mini";

/** The project a chat belongs to (design 04 sections 4 and 5, project chip). */
export const chatProjectSchema = z.object({ id: z.uuid(), name: z.string() });

export type ChatProject = z.infer<typeof chatProjectSchema>;

export const conversationSummarySchema = z.object({
  id: z.uuid(),
  title: z.string(),
  preview: z.string(),
  isArchived: z.boolean(),
  isPinned: z.boolean(),
  project: z.nullable(chatProjectSchema),
  updatedAt: z.iso.datetime(),
});

export const conversationListSchema = z.object({
  items: z.array(conversationSummarySchema),
  nextCursor: z.nullable(z.string()),
  /** Active chats without a search, first page only: the pinned chats, which `items` leaves out. */
  pinned: z.array(conversationSummarySchema),
});

/** One knowledge passage a reply cites; `number` matches the `[n]` marker in the reply text (KB-6). */
export const citationSchema = z.object({
  number: z.int().check(z.gte(1)),
  chunkId: z.uuid(),
  documentId: z.uuid(),
  title: z.string(),
  page: z.nullable(z.int()),
});

/**
 * What one tool call in a reply did (design 02, tool call block). Written by code from the tool's
 * result; `link` points at the record it made or changed.
 */
export const toolBlockSchema = z.object({
  toolId: z.string(),
  status: z.enum(["succeeded", "failed", "refused", "needs_approval"]),
  target: z.nullable(z.string()),
  summary: z.string(),
  durationMs: z.int().check(z.gte(0)),
  isExternal: z.boolean(),
  link: z.nullable(z.object({ kind: z.literal("task"), id: z.uuid() })),
  /**
   * The owner's answer a call waits for (CHAT-6): `pending` shows an approval card in the chat;
   * the decision is answered by a follow-up reply. Null when the call needed no approval.
   */
  approval: z.nullable(
    z.object({
      id: z.uuid(),
      state: z.enum(["pending", "approved", "rejected", "expired"]),
      risk: z.enum(["low", "medium", "high"]),
      /** Exactly what would run, as the approvals sheet shows it. */
      input: z.string(),
      expiresAt: z.iso.datetime(),
      /** The untrusted content read before asking, in words (security 4); older replies had none. */
      untrustedSources: z._default(z.array(z.string()).check(z.maxLength(20)), []),
    }),
  ),
});

/**
 * The plan of a reply to a complex request (AGT-3; design 02, plan card). Steps are numbered from 1;
 * `dependsOn` names earlier steps only; `done` is the step's completion criterion.
 */
export const planSchema = z.object({
  steps: z
    .array(
      z.object({
        number: z.int().check(z.gte(1)),
        title: z.string().check(z.minLength(1), z.maxLength(160)),
        dependsOn: z.array(z.int().check(z.gte(1))),
        done: z.string().check(z.minLength(1), z.maxLength(240)),
      }),
    )
    .check(z.minLength(2), z.maxLength(8)),
});

export type Plan = z.infer<typeof planSchema>;

/**
 * Which model answered a reply and how much of the day's model quota it used (CHAT-10). `models`
 * lists the model names in the order they were last used; the last one wrote the answer.
 * `quotaPercent` is the reply's tokens as a share of each used route's daily token limit, summed.
 */
export const replyUsageSchema = z.object({
  models: z.array(z.string()).check(z.minLength(1)),
  tokens: z.int().check(z.gte(0)),
  quotaPercent: z.number().check(z.gte(0)),
});

export const messageSchema = z.object({
  id: z.uuid(),
  role: z.enum(["user", "assistant"]),
  content: z.string(),
  citations: z.array(citationSchema),
  tools: z.array(toolBlockSchema),
  /** A reply's plan for a complex request (AGT-3); null otherwise. */
  plan: z._default(z.nullable(planSchema), null),
  /** Set on replies a model wrote; null on owner messages and older replies. */
  usage: z.nullable(replyUsageSchema),
  createdAt: z.iso.datetime(),
});

/** A background run answering the chat's latest message (handoff from the quota banner). */
export const chatBackgroundRunSchema = z.object({
  id: z.uuid(),
  status: z.string(),
  /** "rate_limited" while it waits for a connected service's limit to reset (ADR-122). */
  errorCode: z.nullable(z.string()),
  resumeAt: z.nullable(z.iso.datetime()),
});

export const conversationDetailSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  isArchived: z.boolean(),
  isPinned: z.boolean(),
  project: z.nullable(chatProjectSchema),
  /** Set for "Ask about this": answers search only this document. */
  document: z.nullable(z.object({ id: z.uuid(), title: z.string() })),
  messages: z.array(messageSchema),
  backgroundRun: z.nullable(chatBackgroundRunSchema),
});

export const MAX_MESSAGE_LENGTH = 8000;
export const MAX_TITLE_LENGTH = 120;

/** Suggestions an empty chat offers (design 04 section 5); picking one sends its prompt. */
export const chatStartersSchema = z.object({
  starters: z.array(z.object({ label: z.string(), prompt: z.string() })),
});

export type ChatStarters = z.infer<typeof chatStartersSchema>;

export const createConversationBodySchema = z.object({
  title: z.optional(z.string().check(z.trim(), z.maxLength(MAX_TITLE_LENGTH))),
  documentId: z.optional(z.uuid()),
});

export const updateConversationBodySchema = z
  .object({
    title: z.optional(z.string().check(z.trim(), z.minLength(1), z.maxLength(MAX_TITLE_LENGTH))),
    isArchived: z.optional(z.boolean()),
    isPinned: z.optional(z.boolean()),
    /** Moves the chat to one of the owner's projects; null takes it out of its project. */
    projectId: z.optional(z.nullable(z.uuid())),
  })
  .check(
    z.refine(
      ({ title, isArchived, isPinned, projectId }) =>
        title !== undefined ||
        isArchived !== undefined ||
        isPinned !== undefined ||
        projectId !== undefined,
    ),
  );

/** Either a new owner message (optionally replacing an earlier one), or a request to answer the last owner message again (Retry). */
export const sendMessageBodySchema = z.union([
  z.object({
    content: z.string().check(z.trim(), z.minLength(1), z.maxLength(MAX_MESSAGE_LENGTH)),
    /** Edit and resend: this owner message and everything after it are replaced. */
    editMessageId: z.optional(z.uuid()),
  }),
  z.object({ regenerate: z.literal(true) }),
]);

/**
 * Hand a chat to a background run (ADR-053): no body answers the last owner message;
 * `planMessageId` carries out the plan of the latest reply (plan card, ADR-104).
 */
export const backgroundBodySchema = z.strictObject({ planMessageId: z.optional(z.uuid()) });

export const chatEventSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("user"), id: z.string() }),
  z.object({ type: z.literal("delta"), text: z.string() }),
  z.object({
    type: z.literal("done"),
    id: z.string(),
    citations: z.array(citationSchema),
    tools: z.array(toolBlockSchema),
    plan: z._default(z.nullable(planSchema), null),
    usage: z.nullable(replyUsageSchema),
  }),
  z.object({
    type: z.literal("stopped"),
    id: z.nullable(z.string()),
    citations: z.array(citationSchema),
    tools: z.array(toolBlockSchema),
    plan: z._default(z.nullable(planSchema), null),
    usage: z.nullable(replyUsageSchema),
  }),
  z.object({ type: z.literal("quota"), resetAt: z.string() }),
  z.object({ type: z.literal("error"), message: z.string() }),
]);
export type ChatStreamEvent = z.infer<typeof chatEventSchema>;

export type ConversationSummary = z.infer<typeof conversationSummarySchema>;
export type ConversationDetail = z.infer<typeof conversationDetailSchema>;
export type ChatMessageView = z.infer<typeof messageSchema>;
export type Citation = z.infer<typeof citationSchema>;
export type ChatBackgroundRun = z.infer<typeof chatBackgroundRunSchema>;
export type ToolBlock = z.infer<typeof toolBlockSchema>;
export type ReplyUsage = z.infer<typeof replyUsageSchema>;
