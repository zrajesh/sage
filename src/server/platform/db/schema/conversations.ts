/** Conversations and their messages. */
import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { users } from "./access";
import { documents } from "./knowledge";
import { createdAt, oneOf, ownerId, primaryKey, updatedAt } from "./common";

export const conversations = pgTable(
  "conversations",
  {
    id: primaryKey(),
    userId: ownerId().references(() => users.id, { onDelete: "cascade" }),
    title: text("title").notNull().default(""),
    /** "Ask about this": the chat searches only this document. Cleared when the document is deleted. */
    documentId: uuid("document_id").references(() => documents.id, { onDelete: "set null" }),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    /** Set while the chat is pinned (design 03 Pinned, design 04 section 4); archiving clears it. */
    pinnedAt: timestamp("pinned_at", { withTimezone: true }),
    /**
     * The project the chat belongs to (design 04 sections 4 and 5). Foreign key to (projects.id,
     * user_id) with ON DELETE SET NULL (project_id), written by hand in migration 0061 because the
     * schema builder cannot name the column list for SET NULL.
     */
    projectId: uuid("project_id"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  ({ id, userId, updatedAt, projectId }) => [
    uniqueIndex("conversations_id_owner").on(id, userId),
    index("conversations_user_updated").on(userId, updatedAt),
    index("conversations_owner_project").on(userId, projectId),
  ],
);

export const MESSAGE_ROLES = ["user", "assistant", "tool", "system"] as const;

export const conversationMessages = pgTable(
  "conversation_messages",
  {
    id: primaryKey(),
    userId: ownerId().references(() => users.id, { onDelete: "cascade" }),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    role: text("role").notNull(),
    content: text("content").notNull(),
    runId: uuid("run_id"),
    /** Knowledge passages a reply cites, verified against the passages supplied to the model. */
    citations: jsonb("citations").notNull().default([]),
    /** What a reply's tool calls did, written from their results, never from the model's text. */
    toolBlocks: jsonb("tool_blocks").notNull().default([]),
    /** A reply's plan for a complex request (AGT-3), parsed from the model's answer; null otherwise. */
    plan: jsonb("plan"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  ({ id, userId, conversationId, createdAt }) => [
    uniqueIndex("conversation_messages_id_owner").on(id, userId),
    index("conversation_messages_conversation_created").on(conversationId, createdAt),
    check("conversation_messages_role_check", oneOf("role", MESSAGE_ROLES)),
  ],
);

/**
 * The rolling summary of a conversation's older messages (CHAT-8, ADR-099). One row per
 * conversation, replaced as the chat grows. `throughMessageId` is the last message the summary
 * covers; when that message is gone (edit and resend removed it), the summary is ignored and rebuilt.
 */
export const conversationSummaries = pgTable(
  "conversation_summaries",
  {
    id: primaryKey(),
    userId: ownerId().references(() => users.id, { onDelete: "cascade" }),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    throughMessageId: uuid("through_message_id").notNull(),
    /** How many messages the summary covers, so a newer summary never loses to an older one. */
    messageCount: integer("message_count").notNull(),
    content: text("content").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  ({ conversationId }) => [
    uniqueIndex("conversation_summaries_conversation").on(conversationId),
    check("conversation_summaries_count", sql`message_count > 0`),
    check("conversation_summaries_length", sql`char_length(content) between 1 and 6000`),
  ],
);
