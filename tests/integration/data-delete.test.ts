import { mkdtemp, readdir, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DATA_CATEGORY_VALUES } from "@/contracts/data";
import { deleteAccount, deleteCategory } from "@/server/modules/access/data-delete";
import { signInWithGithub } from "@/server/modules/access/service";
import { ingestUpload, type KnowledgeDeps } from "@/server/modules/knowledge/ingest";
import { searchKnowledge } from "@/server/modules/knowledge/library";
import { addMemory } from "@/server/modules/memory/service";
import { takeDailyBackup } from "@/server/platform/backup/daily";
import { runMigrations } from "@/server/platform/db/migrate";
import { withOwner } from "@/server/platform/db/with-owner";
import { createSimulatedEmbeddings } from "@/server/platform/embeddings/simulated-embeddings";
import { createSimulatedFileStore } from "@/server/platform/files/simulated-file-store";
import { createSimulatedWeb } from "@/server/platform/net/simulated-web";
import { TEST_DATABASE_URL } from "../helpers/test-db";

const sql = postgres(TEST_DATABASE_URL, { max: 4 });
const directory = await mkdtemp(path.join(os.tmpdir(), "sage-delete-"));
const files = createSimulatedFileStore(directory);
const deps: KnowledgeDeps = {
  db: sql,
  files,
  embeddings: createSimulatedEmbeddings(),
  fetcher: createSimulatedWeb(),
};
const now = new Date("2026-12-12T09:00:00Z");
const stored = async () => (await readdir(directory).catch(() => [])).length;

async function seed(id: string, secret: string): Promise<string> {
  const { userId } = await signInWithGithub(sql, {
    identity: { id, login: `sim-${id}` },
    userAgent: null,
    now,
  });
  await withOwner(sql, userId, (tx) =>
    addMemory(tx, { userId, content: `Remember ${secret}`, memoryType: "semantic" }),
  );
  await ingestUpload(
    { deps, userId },
    {
      fileName: `${secret}.md`,
      bytes: new TextEncoder().encode(`# ${secret}\n\nThe code word is ${secret}.`),
      collectionId: null,
    },
  );
  return userId;
}

const count = (userId: string, table: string) =>
  withOwner(sql, userId, async (tx) => {
    const [row] = await tx<{ n: number }[]>`select count(*)::int as n from ${tx(table)}`;
    return row?.n ?? 0;
  });

let strangerId = "";
let ownerId = "";

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  await sql`truncate users cascade`;
  for (const id of ["9801", "9802", "9803", "9804"]) {
    await sql`insert into allowed_identities (id, provider, external_id)
      values (gen_random_uuid(), 'github', ${id}) on conflict do nothing`;
  }
  strangerId = await seed("9802", "osprey");
});

afterAll(async () => {
  await sql`truncate users cascade`;
  await sql`delete from allowed_identities where external_id in ('9801', '9802', '9803', '9804')`;
  await sql.end();
  await rm(directory, { recursive: true, force: true });
});

describe("deleting a category", () => {
  it("removes memories with their search vectors and leaves other categories and owners", async () => {
    ownerId = await seed("9801", "heron");
    expect(
      await deleteCategory({ db: sql, files }, { userId: ownerId, category: "memories" }),
    ).toBe(1);
    expect(await count(ownerId, "memories")).toBe(0);
    expect(await count(ownerId, "memory_embeddings")).toBe(0);
    expect(await count(ownerId, "documents")).toBe(1);
    expect(await count(strangerId, "memories")).toBe(1);
  });

  it("removes documents, passages and stored originals, so search finds nothing", async () => {
    const before = await stored();
    expect(
      await deleteCategory({ db: sql, files }, { userId: ownerId, category: "knowledge" }),
    ).toBe(1);
    expect(await stored()).toBe(before - 1);
    expect(await count(ownerId, "document_chunks")).toBe(0);
    const result = await searchKnowledge(
      { deps, userId: ownerId },
      { query: "heron code word", filter: {} },
    );
    expect(result.items).toEqual([]);
    expect(await count(strangerId, "documents")).toBe(1);
  });

  it("deletes every category without breaking references between them", async () => {
    for (const category of DATA_CATEGORY_VALUES) {
      await deleteCategory({ db: sql, files }, { userId: ownerId, category });
    }
    const audit = await withOwner(
      sql,
      ownerId,
      (tx) => tx`select target from audit_logs where action = 'data.category_deleted'`,
    );
    expect(audit.length).toBe(DATA_CATEGORY_VALUES.length + 2);
  });
});

describe("deleting the account", () => {
  it("removes the user, every owner row and stored file, and nothing of another owner", async () => {
    const ownerId = await seed("9803", "kestrel");
    const before = await stored();
    await deleteAccount({ db: sql, files }, ownerId);
    expect(await stored()).toBe(before - 1);
    const tables = await sql<{ table_name: string }[]>`
      select distinct table_name from information_schema.columns
      where table_schema = 'public' and column_name = 'user_id'`;
    for (const { table_name: table } of tables) {
      const [row] = await sql<{ n: number }[]>`
        select count(*)::int as n from ${sql(table)} where user_id = ${ownerId}`;
      expect({ table, rows: row?.n }).toEqual({ table, rows: 0 });
    }
    expect(await count(strangerId, "memories")).toBe(1);
    expect(await count(strangerId, "documents")).toBe(1);
  });

  it("removes every stored backup with the account, since each holds the deleted data (ADR-154)", async () => {
    const ownerId = await seed("9804", "plover");
    const key = "synthetic-backup-key-for-delete-tests-0123";
    await takeDailyBackup({ db: sql, files, key, now: new Date("2026-12-11T03:00:00Z") });
    await takeDailyBackup({ db: sql, files, key, now });
    const backups = () => sql<{ file_key: string }[]>`select file_key from backups`;
    const keys = (await backups()).map(({ file_key: fileKey }) => fileKey);
    expect(keys).toHaveLength(2);
    await deleteAccount({ db: sql, files }, ownerId);
    expect(await backups()).toHaveLength(0);
    for (const fileKey of keys) expect(await files.get(fileKey)).toBeUndefined();
  });
});
