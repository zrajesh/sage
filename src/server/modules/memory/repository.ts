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
  await insertSource(tx, { userId, memoryId: id, kind: "owner_entry" });
  return id;
}

export type FullMemoryRow = MemoryRow & {
  sensitivity: string;
  status: string;
  version: number;
  supersedes_id: string | null;
  valid_from: Date | null;
  valid_until: Date | null;
};

const FULL_COLUMNS = `${COLUMNS}, sensitivity, status, version, supersedes_id, valid_from, valid_until`;

export type NewMemory = {
  userId: string;
  content: string;
  memoryType: string;
  trust: string;
  sensitivity: string;
  status: string;
  version: number;
  supersedesId: string | undefined;
  validFrom: Date | undefined;
  validUntil: Date | undefined;
  projectId?: string | undefined;
};

export async function insertFull(tx: Tx, input: NewMemory): Promise<string> {
  const { userId, content, memoryType, trust, sensitivity, status, version } = input;
  const { supersedesId = null, validFrom = null, validUntil = null, projectId = null } = input;
  const id = uuidv7();
  await tx`
    insert into memories (id, user_id, content, memory_type, trust, sensitivity, status, version,
      supersedes_id, valid_from, valid_until, project_id)
    values (${id}, ${userId}, ${content}, ${memoryType}, ${trust}, ${sensitivity}, ${status},
      ${version}, ${supersedesId}, ${validFrom}, ${validUntil}, ${projectId})`;
  return id;
}

export async function findFull(tx: Tx, id: string): Promise<FullMemoryRow | undefined> {
  const rows = await tx<FullMemoryRow[]>`
    select ${tx.unsafe(FULL_COLUMNS)} from memories where id = ${id}`;
  return rows[0];
}

/**
 * An active or waiting memory with the same words (ignoring case and spacing), if any. With
 * includeRejected, one the owner already rejected also counts, so it is not proposed again.
 */
export async function findDuplicate(
  tx: Tx,
  input: { content: string; includeRejected: boolean },
): Promise<FullMemoryRow | undefined> {
  const { content, includeRejected } = input;
  const statuses = includeRejected ? ["active", "candidate", "rejected"] : ["active", "candidate"];
  const rows = await tx<FullMemoryRow[]>`
    select ${tx.unsafe(FULL_COLUMNS)} from memories
    where status = any(${statuses}::text[])
      and lower(regexp_replace(btrim(content), '[[:space:]]+', ' ', 'g')) = ${content}
    order by status = 'rejected', created_at limit 1`;
  return rows[0];
}

/** Row lock so two corrections of one memory are applied one after the other. */
export async function lockMemory(tx: Tx, id: string): Promise<void> {
  await tx`select id from memories where id = ${id} for update`;
}

export async function setStatus(
  tx: Tx,
  input: { id: string; from: string; to: string },
): Promise<boolean> {
  const { id, from, to } = input;
  const rows = await tx`
    update memories set status = ${to}, updated_at = now()
    where id = ${id} and status = ${from} returning id`;
  return rows.length === 1;
}

export async function promote(
  tx: Tx,
  input: { id: string; content: string; version: number },
): Promise<void> {
  const { id, content, version } = input;
  await tx`
    update memories set status = 'active', trust = 'owner_stated', content = ${content},
      version = ${version}, updated_at = now()
    where id = ${id} and status = 'candidate'`;
}

export async function listByStatus(
  tx: Tx,
  input: { status: string; limit: number },
): Promise<FullMemoryRow[]> {
  const { status, limit } = input;
  return await tx<FullMemoryRow[]>`
    select ${tx.unsafe(FULL_COLUMNS)} from memories where status = ${status}
    order by created_at desc, id desc limit ${limit}`;
}

export async function findSuccessor(tx: Tx, id: string): Promise<FullMemoryRow | undefined> {
  const rows = await tx<FullMemoryRow[]>`
    select ${tx.unsafe(FULL_COLUMNS)} from memories
    where supersedes_id = ${id} and status <> 'candidate' and status <> 'rejected'
    order by version desc limit 1`;
  return rows[0];
}

/** Marks active memories whose validity ended as expired; returns how many. */
export async function expireDue(tx: Tx): Promise<number> {
  const rows = await tx`
    update memories set status = 'expired', updated_at = now()
    where status = 'active' and valid_until is not null and valid_until <= now() returning id`;
  return rows.length;
}

/** Active memories the owner can rely on, newest first. Untrusted ones never come back. */
export async function listActive(tx: Tx, input: { limit: number }): Promise<MemoryRow[]> {
  return await tx<MemoryRow[]>`
    select ${tx.unsafe(COLUMNS)} from memories
    where status = 'active' and trust <> 'untrusted' and sensitivity <> 'sensitive'
      and (valid_until is null or valid_until > now())
      and (valid_from is null or valid_from <= now())
    order by created_at desc, id desc limit ${input.limit}`;
}

export async function deleteMemory(tx: Tx, id: string): Promise<boolean> {
  // Earlier versions hold the same personal fact, so the whole correction chain goes with it.
  const rows = await tx`
    with recursive chain(id, supersedes_id) as (
      select id, supersedes_id from memories where id = ${id}
      union
      select m.id, m.supersedes_id from memories m join chain c on m.id = c.supersedes_id
    )
    delete from memories where id in (select id from chain) returning id`;
  return rows.length >= 1;
}

/** Memories in the explorer: active ones by default, or the expired ones when asked. */
export async function searchListed(
  tx: Tx,
  input: {
    status?: "active" | "expired" | undefined;
    memoryType?: string | undefined;
    trust?: string | undefined;
    text?: string | undefined;
    projectId?: string | undefined;
    limit: number;
  },
): Promise<FullMemoryRow[]> {
  const {
    status = "active",
    memoryType = null,
    trust = null,
    text = null,
    projectId = null,
    limit,
  } = input;
  const pattern = text === null ? null : `%${text.replace(/[\\%_]/g, "\\$&")}%`;
  return await tx<FullMemoryRow[]>`
    select ${tx.unsafe(FULL_COLUMNS)} from memories
    where status = ${status}
      and (${memoryType}::text is null or memory_type = ${memoryType})
      and (${trust}::text is null or trust = ${trust})
      and (${pattern}::text is null or content ilike ${pattern})
      and (${projectId}::uuid is null or project_id = ${projectId})
    order by created_at desc, id desc limit ${limit}`;
}

export async function setExpiry(tx: Tx, id: string): Promise<boolean> {
  return await setStatus(tx, { id, from: "active", to: "expired" });
}

export type SourceRow = {
  id: string;
  memory_id: string;
  kind: string;
  conversation_id: string | null;
  excerpt: string | null;
  created_at: Date;
};

export type NewSource = {
  kind: string;
  conversationId?: string | undefined;
  messageId?: string | undefined;
  referenceId?: string | undefined;
  excerpt?: string | undefined;
};

export function toSource(row: SourceRow): {
  id: string;
  kind: string;
  excerpt: string | null;
  conversationId: string | null;
  createdAt: string;
} {
  const { id, kind, excerpt, conversation_id: conversationId, created_at } = row;
  return { id, kind, excerpt, conversationId, createdAt: created_at.toISOString() };
}

export async function insertSource(
  tx: Tx,
  input: NewSource & { userId: string; memoryId: string },
): Promise<void> {
  const { userId, memoryId, kind } = input;
  const { conversationId = null, messageId = null, referenceId = null, excerpt = null } = input;
  await tx`
    insert into memory_sources (id, user_id, memory_id, kind, conversation_id, message_id,
      reference_id, excerpt)
    values (${uuidv7()}, ${userId}, ${memoryId}, ${kind}, ${conversationId}, ${messageId},
      ${referenceId}, ${excerpt})`;
}

/** Sources of the given memories, oldest first. */
export async function listSources(tx: Tx, memoryIds: string[]): Promise<SourceRow[]> {
  if (memoryIds.length === 0) {
    return [];
  }
  return await tx<SourceRow[]>`
    select id, memory_id, kind, conversation_id, excerpt, created_at from memory_sources
    where memory_id = any(${memoryIds}::uuid[])
    order by created_at, id limit 200`;
}
