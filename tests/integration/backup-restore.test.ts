import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { signInWithGithub } from "@/server/modules/access/service";
import { ingestUpload, type KnowledgeDeps } from "@/server/modules/knowledge/ingest";
import { addMemory } from "@/server/modules/memory/service";
import { createTask } from "@/server/modules/tasks/service";
import { createBackup } from "@/server/platform/backup/create";
import { readCatalog } from "@/server/platform/backup/catalog";
import { restoreBackup, RestoreRefusedError } from "@/server/platform/backup/restore";
import { BackupUnreadableError } from "@/server/platform/backup/archive";
import { runMigrations } from "@/server/platform/db/migrate";
import { withOwner } from "@/server/platform/db/with-owner";
import { createSimulatedEmbeddings } from "@/server/platform/embeddings/simulated-embeddings";
import { createSimulatedFileStore } from "@/server/platform/files/simulated-file-store";
import { createSimulatedWeb } from "@/server/platform/net/simulated-web";
import { RESTORE_TEST_DATABASE_URL, resetDatabase, TEST_DATABASE_URL } from "../helpers/test-db";

const quiet = { onnotice: () => undefined };
const source = postgres(TEST_DATABASE_URL, { max: 4, ...quiet });
const target = postgres(RESTORE_TEST_DATABASE_URL, { max: 2, ...quiet });
const directory = await mkdtemp(path.join(os.tmpdir(), "sage-backup-"));
const deps: KnowledgeDeps = {
  db: source,
  files: createSimulatedFileStore(directory),
  embeddings: createSimulatedEmbeddings(),
  fetcher: createSimulatedWeb(),
};
const now = new Date("2026-12-20T02:00:00Z");
const key = "synthetic-backup-key-for-tests-only-0123456789";
const owners = [
  { id: "9801", login: "sim-backup-owner" },
  { id: "9802", login: "sim-backup-other" },
];

async function seed(identity: (typeof owners)[number], word: string): Promise<void> {
  const { userId } = await signInWithGithub(source, { identity, userAgent: null, now });
  await withOwner(source, userId, async (tx) => {
    await addMemory(tx, { userId, content: `Remember ${word}`, memoryType: "semantic" });
    const parentId = await createTask(tx, { userId, body: taskBody(`Plan ${word}`, null) });
    await createTask(tx, { userId, body: taskBody(`Step for ${word}`, parentId) });
  });
  const bytes = new TextEncoder().encode(`# ${word}\n\nNotes about ${word}.`);
  await ingestUpload({ deps, userId }, { fileName: `${word}.md`, bytes, collectionId: null });
}

function taskBody(title: string, parentId: string | null) {
  return {
    title,
    description: "",
    status: "inbox" as const,
    priority: "medium" as const,
    projectId: null,
    parentId,
    scheduledOn: null,
    dueDate: null,
  };
}

/** Every row of every table as Postgres text, owner by owner, for an exact comparison. */
async function dump(sql: postgres.Sql): Promise<Record<string, string[]>> {
  return await sql.begin(async (tx) => {
    await tx`select set_config('app.reconciler', 'on', true)`;
    const ids = (await tx<{ id: string }[]>`select id from users`).map(({ id }) => id);
    const result: Record<string, string[]> = {};
    for (const { owned, name } of await readCatalog(tx)) {
      const rows: string[] = [];
      for (const owner of owned ? ids : [""]) {
        await tx`select set_config('app.user_id', ${owner}, true)`;
        const found = await tx<{ row: string }[]>`
          select to_jsonb(t)::text as row from ${tx(name)} t`;
        rows.push(...found.map(({ row }) => row));
      }
      result[name] = rows.sort();
    }
    return result;
  });
}

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  await source`truncate users cascade`;
  for (const { id } of owners) {
    await source`insert into allowed_identities (id, provider, external_id)
      values (gen_random_uuid(), 'github', ${id}) on conflict do nothing`;
  }
  const [first, second] = owners;
  if (first === undefined || second === undefined) throw new Error("two owners expected");
  await seed(first, "heron");
  await seed(second, "osprey");
});

afterAll(async () => {
  await source`truncate users cascade`;
  await source`delete from allowed_identities where external_id in ${source(owners.map(({ id }) => id))}`;
  await Promise.all([source.end(), target.end()]);
  await rm(directory, { recursive: true, force: true });
});

describe("backup and restore rehearsal", () => {
  it("restores every row of every owner into an empty database exactly", async () => {
    const { archive, header } = await createBackup({ db: source, key, now });
    const { memories, tasks } = header.tables;
    expect(memories).toBe(2);
    expect(tasks).toBe(4);
    expect(archive.includes(Buffer.from("heron"))).toBe(false);

    await resetDatabase(target);
    await runMigrations(RESTORE_TEST_DATABASE_URL);
    const report = await restoreBackup({ db: target, key, sealed: archive });
    expect(report.restored).toEqual(header.tables);

    const [before, after] = await Promise.all([dump(source), dump(target)]);
    const { document_chunks: chunks, document_embeddings: vectors } = before;
    expect(chunks?.length).toBeGreaterThan(0);
    expect(vectors?.length).toBeGreaterThan(0);
    expect(after).toEqual(before);
  });

  it("keeps search working after the restore (generated columns and vectors)", async () => {
    const [owner] = await target.begin(async (tx) => {
      await tx`select set_config('app.reconciler', 'on', true)`;
      return await tx<{ id: string }[]>`select id from users where login = 'sim-backup-owner'`;
    });
    const hits = await withOwner(target, owner?.id ?? "", async (tx) => {
      return await tx<{ count: string }[]>`
        select count(*) as count from document_chunks where search @@ plainto_tsquery('heron')`;
    });
    expect(Number(hits[0]?.count)).toBeGreaterThan(0);
  });

  it("refuses a target that already holds data, and leaves it unchanged", async () => {
    const { archive } = await createBackup({ db: source, key, now });
    const before = await dump(target);
    await expect(restoreBackup({ db: target, key, sealed: archive })).rejects.toThrow(
      RestoreRefusedError,
    );
    expect(await dump(target)).toEqual(before);
  });

  it("refuses a wrong key or a changed byte, writing nothing", async () => {
    const { archive } = await createBackup({ db: source, key, now });
    await resetDatabase(target);
    await runMigrations(RESTORE_TEST_DATABASE_URL);
    const changed = Buffer.from(archive);
    const at = changed.length - 20;
    changed.writeUInt8((changed.readUInt8(at) + 1) % 256, at);
    for (const [sealed, secret] of [
      [archive, `${key}-wrong`],
      [changed, key],
    ] as const) {
      await expect(restoreBackup({ db: target, key: secret, sealed })).rejects.toThrow(
        BackupUnreadableError,
      );
    }
    const counts = await dump(target);
    expect(Object.values(counts).every((rows) => rows.length === 0)).toBe(true);
  });
});
