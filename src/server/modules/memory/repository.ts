/** Memory persistence. Only this file queries memories. Takes a withOwner() transaction. */
import { uuidv7 } from "@/server/platform/db/ids";
import type { Tx } from "@/server/platform/db/tx";

export type MemoryRow = {
  id: string;
  content: string;
  memory_type: string;
  trust: string;
  created_at: Date;
};

const COLUMNS = "id, content, memory_type, trust, created_at";

export async function insertMemory(
  tx: Tx,
  input: { userId: string; content: string; memoryType: string; trust: string },
): Promise<string> {
  const { userId, content, memoryType, trust } = input;
  const id = uuidv7();
  await tx`
    insert into memories (id, user_id, content, memory_type, trust)
    values (${id}, ${userId}, ${content}, ${memoryType}, ${trust})`;
  return id;
}

/** Active memories the owner can rely on, newest first. Untrusted ones never come back. */
export async function listActive(tx: Tx, input: { limit: number }): Promise<MemoryRow[]> {
  return await tx<MemoryRow[]>`
    select ${tx.unsafe(COLUMNS)} from memories
    where status = 'active' and trust <> 'untrusted' and sensitivity <> 'sensitive'
      and (valid_until is null or valid_until > now())
    order by created_at desc, id desc limit ${input.limit}`;
}

export async function deleteMemory(tx: Tx, id: string): Promise<boolean> {
  const rows = await tx`delete from memories where id = ${id} returning id`;
  return rows.length === 1;
}
