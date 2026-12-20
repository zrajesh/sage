/**
 * Permanent deletion (ACC-6; ADR-098): one data category, or the whole account. Hard deletes
 * (data model rule): rows cascade to their children, embeddings and passages, so deleted data
 * leaves search and answers at once; stored originals are removed after the rows are gone. Deleting
 * the account also removes every stored backup, since each holds the whole database (ADR-154).
 * Public: deleteCategory, deleteAccount, CATEGORY_TABLES.
 */
import type { DataCategory } from "@/contracts/data";
import { uuidv7 } from "@/server/platform/db/ids";
import type { Db, Tx } from "@/server/platform/db/tx";
import { withOwner } from "@/server/platform/db/with-owner";
import type { FileStore } from "@/server/platform/files/types";

/** The parent tables of each category; their children go with them through cascading keys. */
export const CATEGORY_TABLES: Record<DataCategory, readonly string[]> = {
  conversations: ["conversations"],
  memories: ["memories"],
  knowledge: ["documents", "knowledge_collections"],
  projects: ["projects"],
  tasks: ["tasks"],
  automations: ["automation_definitions"],
  reports: ["research_reports", "briefings", "shopping_runs"],
  activity: ["agent_runs", "usage_records"],
};

type Deps = { db: Db; files: FileStore };

async function storedKeys(tx: Tx, userId: string): Promise<string[]> {
  const rows = await tx<{ storage_key: string }[]>`
    select storage_key from document_versions where user_id = ${userId}`;
  return rows.map(({ storage_key: key }) => key);
}

/** Removal of originals is best effort: an orphaned file is unreachable, a half delete is not. */
async function removeFiles(files: FileStore, keys: readonly string[]): Promise<void> {
  await Promise.allSettled(keys.map((key) => files.remove(key)));
}

/** Deletes every record of one category; returns how many top-level records went. */
export async function deleteCategory(
  deps: Deps,
  input: { userId: string; category: DataCategory },
): Promise<number> {
  const { db, files } = deps;
  const { userId, category } = input;
  const { deleted, keys } = await withOwner(db, userId, async (tx) => {
    const keysToRemove = category === "knowledge" ? await storedKeys(tx, userId) : [];
    let count = 0;
    for (const table of CATEGORY_TABLES[category]) {
      // Table names come from the fixed map above, never from input.
      const rows = await tx`delete from ${tx(table)} where user_id = ${userId} returning 1`;
      count += rows.length;
    }
    await tx`insert into audit_logs (id, user_id, actor, action, target, details)
      values (${uuidv7()}, ${userId}, 'owner', 'data.category_deleted', ${category},
        ${tx.json({ deleted: count })})`;
    return { deleted: count, keys: keysToRemove };
  });
  await removeFiles(files, keys);
  return deleted;
}

/**
 * Deletes the account and everything in it; every owner table cascades from `users`. The backups
 * go too, in the same transaction: each one holds the deleted data and would outlive it by up to
 * five weeks. A remaining owner gets a fresh backup from the next daily run.
 */
export async function deleteAccount(deps: Deps, userId: string): Promise<void> {
  const { db, files } = deps;
  const keys = await withOwner(db, userId, async (tx) => {
    const found = await storedKeys(tx, userId);
    await tx`delete from users where id = ${userId}`;
    const backups = await tx<{ file_key: string }[]>`delete from backups returning file_key`;
    return [...found, ...backups.map(({ file_key: key }) => key)];
  });
  await removeFiles(files, keys);
}
