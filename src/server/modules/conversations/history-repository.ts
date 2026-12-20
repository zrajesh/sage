/**
 * Conversation summaries and bounded reads of a chat's history (audit B7): the summary point, the
 * newest or oldest turns after it, the last turns and the cited documents. Every function takes a
 * transaction from withOwner(), so row-level security scopes each query.
 */
import { uuidv7 } from "@/server/platform/db/ids";
import type { Tx } from "@/server/platform/db/tx";
import type { MessageRow } from "./repository";

export type SummaryRow = { through_message_id: string; message_count: number; content: string };

export async function findSummary(tx: Tx, conversationId: string): Promise<SummaryRow | undefined> {
  const rows = await tx<SummaryRow[]>`
    select through_message_id, message_count, content from conversation_summaries
    where conversation_id = ${conversationId}`;
  return rows[0];
}

/**
 * Stores the summary unless one covering more messages is already stored (two summary runs can
 * finish out of order). Returns whether this summary was kept.
 */
export async function upsertSummary(
  tx: Tx,
  input: {
    userId: string;
    conversationId: string;
    throughMessageId: string;
    messageCount: number;
    content: string;
  },
): Promise<boolean> {
  const { userId, conversationId, throughMessageId, messageCount, content } = input;
  const rows = await tx`
    insert into conversation_summaries
      (id, user_id, conversation_id, through_message_id, message_count, content)
    values (${uuidv7()}, ${userId}, ${conversationId}, ${throughMessageId}, ${messageCount}, ${content})
    on conflict (conversation_id) do update set
      through_message_id = excluded.through_message_id,
      message_count = excluded.message_count,
      content = excluded.content,
      updated_at = now()
    where conversation_summaries.message_count < excluded.message_count
    returning id`;
  return rows.length > 0;
}

/**
 * Where the stored summary ends and how many owner messages and replies the chat has before and
 * after that point, without reading them (audit B7). The summary is left out when edit and resend
 * removed the message it ends at. Undefined when the conversation does not exist.
 */
export async function findHistoryPoint(
  tx: Tx,
  conversationId: string,
): Promise<
  | { through_message_id: string | null; content: string | null; covered: number; total: number }
  | undefined
> {
  const rows = await tx<
    { through_message_id: string | null; content: string | null; covered: number; total: number }[]
  >`
    select t.id as through_message_id, case when t.id is null then null else s.content end as content,
      count(m.id) filter (where (m.created_at, m.id) <= (t.created_at, t.id))::int as covered,
      count(m.id)::int as total
    from conversations c
    left join conversation_summaries s on s.conversation_id = c.id
    left join conversation_messages t on t.id = s.through_message_id and t.conversation_id = c.id
    left join conversation_messages m on m.conversation_id = c.id and m.role in ('user', 'assistant')
    where c.id = ${conversationId}
    group by t.id, t.created_at, s.content`;
  return rows[0];
}

export type TurnRow = Pick<MessageRow, "id" | "role" | "content">;

/**
 * Owner messages and replies after `afterMessageId` (all when it is null), at most `limit` of them:
 * the newest or the oldest, returned oldest first, each cut to `maxChars`. The cut-off
 * is compared inside the database, which keeps microseconds.
 */
export async function listTurnsAfter(
  tx: Tx,
  input: {
    conversationId: string;
    afterMessageId: string | null;
    pick: "newest" | "oldest";
    limit: number;
    /** Characters kept of each message; null keeps it whole. */
    maxChars: number | null;
  },
): Promise<TurnRow[]> {
  const { conversationId, afterMessageId, pick, limit, maxChars } = input;
  const direction = tx.unsafe(pick === "newest" ? "desc" : "asc");
  const rows = await tx<TurnRow[]>`
    select id, role,
      case when ${maxChars}::int is null then content else left(content, ${maxChars}::int) end as content
    from conversation_messages
    where conversation_id = ${conversationId} and role in ('user', 'assistant')
      and (${afterMessageId}::uuid is null or (created_at, id) >
        (select created_at, id from conversation_messages where id = ${afterMessageId}::uuid))
    order by created_at ${direction}, id ${direction}
    limit ${limit}`;
  return pick === "newest" ? rows.reverse() : rows;
}

/** The newest owner messages and replies with their plans and times, oldest first. */
export async function listLastTurns(
  tx: Tx,
  input: { conversationId: string; limit: number },
): Promise<Pick<MessageRow, "id" | "role" | "content" | "plan" | "created_at">[]> {
  const { conversationId, limit } = input;
  const rows = await tx<Pick<MessageRow, "id" | "role" | "content" | "plan" | "created_at">[]>`
    select id, role, content, plan, created_at from conversation_messages
    where conversation_id = ${conversationId} and role in ('user', 'assistant')
    order by created_at desc, id desc limit ${limit}`;
  return rows.reverse();
}

/** The distinct documents any message of the chat cited, read from the citations in SQL. */
export async function listCitedDocumentIds(tx: Tx, conversationId: string): Promise<string[]> {
  const rows = await tx<{ document_id: string }[]>`
    select distinct c.value ->> 'documentId' as document_id
    from conversation_messages m, jsonb_array_elements(
      case when jsonb_typeof(m.citations) = 'array' then m.citations else '[]'::jsonb end) c
    where m.conversation_id = ${conversationId} and c.value ->> 'documentId' is not null`;
  return rows.map(({ document_id }) => document_id);
}

/** Deletes the summary when edit and resend removed the message it ends at (it quotes them). */
export async function deleteStaleSummary(tx: Tx, conversationId: string): Promise<void> {
  await tx`
    delete from conversation_summaries s
    where s.conversation_id = ${conversationId}
      and not exists (select 1 from conversation_messages m where m.id = s.through_message_id)`;
}

/** Owner and assistant messages after the one the stored summary ends at (all, without one). */
export async function countUnsummarized(tx: Tx, conversationId: string): Promise<number> {
  const rows = await tx<{ count: number }[]>`
    select count(*)::int as count from conversation_messages m
    where m.conversation_id = ${conversationId} and m.role in ('user', 'assistant')
      and not exists (
        select 1 from conversation_summaries s
        join conversation_messages t on t.id = s.through_message_id
        where s.conversation_id = m.conversation_id and (m.created_at, m.id) <= (t.created_at, t.id))`;
  return rows[0]?.count ?? 0;
}
