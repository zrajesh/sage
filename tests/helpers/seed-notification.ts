/**
 * End-to-end seeding: puts one unread synthetic notification in front of the test owner (GitHub id
 * 1001) with the given title, so parallel runs tell their items apart.
 */
import { withTestOwner } from "./seed-dead-letter";

export async function seedNotification(title: string): Promise<void> {
  await withTestOwner(async (client) => {
    await client.query(
      `insert into notifications (id, user_id, type, priority, title, reason, link, dedupe_key)
       values (gen_random_uuid(), current_setting('app.user_id')::uuid, 'automation_paused',
         'high', $1, 'It failed 3 times in a row. Open it to see why, then resume it.',
         '/automations', 'e2e:' || gen_random_uuid())`,
      [title],
    );
  });
}
