/**
 * End-to-end seeding: one synthetic chat for the test owner (GitHub id 1001) whose last message has
 * no reply yet. Returns the conversation's id.
 */
import { z } from "zod";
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
