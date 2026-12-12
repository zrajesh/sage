import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildDataExport } from "@/server/modules/access/data-export";
import { EXPORT_TABLES, LEFT_OUT_TABLES } from "@/server/modules/access/data-tables";
import { signInWithGithub } from "@/server/modules/access/service";
import { ingestUpload, type KnowledgeDeps } from "@/server/modules/knowledge/ingest";
import { addMemory } from "@/server/modules/memory/service";
import { runMigrations } from "@/server/platform/db/migrate";
import { withOwner } from "@/server/platform/db/with-owner";
import { createSimulatedEmbeddings } from "@/server/platform/embeddings/simulated-embeddings";
import { createSimulatedFileStore } from "@/server/platform/files/simulated-file-store";
import { createSimulatedWeb } from "@/server/platform/net/simulated-web";
import { readZip } from "../helpers/read-zip";
import { TEST_DATABASE_URL } from "../helpers/test-db";

const sql = postgres(TEST_DATABASE_URL, { max: 4 });
const directory = await mkdtemp(path.join(os.tmpdir(), "sage-export-"));
const files = createSimulatedFileStore(directory);
const deps: KnowledgeDeps = {
  db: sql,
  files,
  embeddings: createSimulatedEmbeddings(),
  fetcher: createSimulatedWeb(),
};
const now = new Date("2026-12-12T09:00:00Z");
const owner = { id: "9701", login: "sim-export-owner" };
const stranger = { id: "9702", login: "sim-export-stranger" };
const text = new TextDecoder();

async function prepare(identity: typeof owner, secret: string) {
  const { userId } = await signInWithGithub(sql, { identity, userAgent: null, now });
  await withOwner(sql, userId, (tx) =>
    addMemory(tx, { userId, content: `Remember ${secret}`, memoryType: "semantic" }),
  );
  await ingestUpload(
    { deps, userId },
    {
      fileName: `${secret}.md`,
      bytes: new TextEncoder().encode(`# ${secret}`),
      collectionId: null,
    },
  );
  return userId;
}

let ownerId = "";

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  await sql`truncate users cascade`;
  for (const { id } of [owner, stranger]) {
    await sql`insert into allowed_identities (id, provider, external_id)
      values (gen_random_uuid(), 'github', ${id}) on conflict do nothing`;
  }
  ownerId = await prepare(owner, "heron");
  await prepare(stranger, "osprey");
});

afterAll(async () => {
  await sql`truncate users cascade`;
  await sql`delete from allowed_identities where external_id in (${owner.id}, ${stranger.id})`;
  await sql.end();
  await rm(directory, { recursive: true, force: true });
});

describe("data export", () => {
  it("names every table that holds owner rows as exported or deliberately left out", async () => {
    const rows = await sql<{ table_name: string }[]>`
      select distinct table_name from information_schema.columns
      where table_schema = 'public' and column_name = 'user_id' order by table_name`;
    const listed = [
      ...EXPORT_TABLES.map(({ name }) => name),
      ...LEFT_OUT_TABLES.map(({ name }) => name),
    ];
    expect(new Set(listed).size).toBe(listed.length);
    expect([...listed].sort()).toEqual(rows.map(({ table_name }) => table_name));
  });

  it("holds the owner's records and original files, nothing of another owner, and no secrets", async () => {
    const { archive, fileName } = await buildDataExport({ db: sql, files, userId: ownerId, now });
    expect(fileName).toBe("sage-export-2026-12-12.zip");
    const entries = readZip(archive);
    const everything = [...entries.values()].map((bytes) => text.decode(bytes)).join("\n");
    expect(everything).toContain("Remember heron");
    expect(everything).not.toContain("osprey");
    expect(everything).not.toContain("token_hash");

    const manifest: unknown = JSON.parse(text.decode(entries.get("manifest.json")));
    expect(manifest).toMatchObject({
      format: "sage-export",
      version: 1,
      exportedAt: now.toISOString(),
      files: 1,
      tables: { memories: 1, documents: 1, sessions: 1 },
    });
    const original = [...entries].find(([name]) => name.startsWith("files/"));
    expect(original?.[0]).toMatch(/^files\/[0-9a-f-]{36}\/heron\.md$/u);
    expect(text.decode(original?.[1])).toBe("# heron");
    for (const { name } of EXPORT_TABLES) expect(entries.has(`data/${name}.json`)).toBe(true);
    expect(entries.has("data/integration_credentials.json")).toBe(false);
  });

  it("records the export in the audit log", async () => {
    const rows = await withOwner(
      sql,
      ownerId,
      (tx) => tx`select action from audit_logs where action = 'data.exported'`,
    );
    expect(rows.length).toBeGreaterThan(0);
  });
});
