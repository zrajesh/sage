/** Conversations and their messages. */
import {
  check,
  index,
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
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  ({ id, userId, updatedAt }) => [
    uniqueIndex("conversations_id_owner").on(id, userId),
    index("conversations_user_updated").on(userId, updatedAt),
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
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  ({ id, userId, conversationId, createdAt }) => [
    uniqueIndex("conversation_messages_id_owner").on(id, userId),
    index("conversation_messages_conversation_created").on(conversationId, createdAt),
    check("conversation_messages_role_check", oneOf("role", MESSAGE_ROLES)),
  ],
);
