/**
 * End-to-end seeding: one synthetic chat for the test owner (GitHub id 1001) whose last message has
 * no reply yet. Returns the conversation's id.
 */
import * as z from "zod/mini";
import { withTestOwner } from "./seed-dead-letter";

export async function seedUnansweredChat(text: string): Promise<string> {
  return await withTestOwner(async (client) => {
    const { rows } = await client.query(
      `with chat as (
         insert into conversations (id, user_id, title)
         values (gen_random_uuid(), current_setting('app.user_id')::uuid, $1)
         returning id, user_id)
       insert into conversation_messages (id, user_id, conversation_id, role, content)
       select gen_random_uuid(), user_id, id, 'user', $1 from chat
       returning conversation_id as id`,
      [text],
    );
    return z.object({ id: z.string() }).parse(rows[0]).id;
  });
}

/** A background run handed off from this chat, waiting for model quota until `resumeAt`. */
export async function seedChatRunWaiting(conversationId: string, resumeAt: Date): Promise<void> {
  await withTestOwner(async (client) => {
    await client.query(
      `insert into agent_runs (id, user_id, conversation_id, status, driver, resume_at, state)
       values (gen_random_uuid(), current_setting('app.user_id')::uuid, $1, 'awaiting_quota',
         'workflow', $2, '{}'::jsonb)`,
      [conversationId, resumeAt],
    );
  });
}

/** A chat with `pairs` owner messages ("<tag> request n"), each answered, a minute apart. */
export async function seedLongChat(tag: string, pairs: number): Promise<string> {
  return await withTestOwner(async (client) => {
    const { rows } = await client.query(
      `insert into conversations (id, user_id, title)
       values (gen_random_uuid(), current_setting('app.user_id')::uuid, $1) returning id`,
      [tag],
    );
    const id = z.object({ id: z.string() }).parse(rows[0]).id;
    await client.query(
      `insert into conversation_messages (id, user_id, conversation_id, role, content, created_at)
       select gen_random_uuid(), current_setting('app.user_id')::uuid, $1,
         case when n % 2 = 0 then 'user' else 'assistant' end,
         case when n % 2 = 0 then $2 || ' request ' || (n / 2 + 1) else 'Seeded reply.' end,
         now() - make_interval(mins => $3 * 2 - n)
       from generate_series(0, $3 * 2 - 1) as n`,
      [id, tag, pairs],
    );
    return id;
  });
}

/** How many messages the chat's stored summary covers, and its text; undefined without one. */
export async function chatSummaryOf(
  conversationId: string,
): Promise<{ messageCount: number; content: string } | undefined> {
  return await withTestOwner(async (client) => {
    const { rows } = await client.query(
      `select message_count as "messageCount", content from conversation_summaries
       where conversation_id = $1`,
      [conversationId],
    );
    return z.optional(z.object({ messageCount: z.number(), content: z.string() })).parse(rows[0]);
  });
}
