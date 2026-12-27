import { mkdtemp, readdir, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ingestUpload, type KnowledgeDeps, type Owner } from "@/server/modules/knowledge/ingest";
import {
  collectionsOf,
  createCollection,
  documentsOf,
  removeDocument,
} from "@/server/modules/knowledge/library";
import { retryDocument } from "@/server/modules/knowledge/retry";
import { ingestUrl } from "@/server/modules/knowledge/url-ingest";
import { uuidv7 } from "@/server/platform/db/ids";
import { runMigrations } from "@/server/platform/db/migrate";
import { withOwner } from "@/server/platform/db/with-owner";
import { createSimulatedEmbeddings } from "@/server/platform/embeddings/simulated-embeddings";
import type { EmbeddingProvider } from "@/server/platform/embeddings/types";
import { createSimulatedFileStore } from "@/server/platform/files/simulated-file-store";
import type { PageFetcher } from "@/server/platform/net/guarded-fetch";
import { createSimulatedWeb } from "@/server/platform/net/simulated-web";
import { TEST_DATABASE_URL } from "../helpers/test-db";

const sql = postgres(TEST_DATABASE_URL, { max: 4 });
const ownerId = uuidv7();
const strangerId = uuidv7();
const directory = await mkdtemp(path.join(os.tmpdir(), "sage-knowledge-"));
const workingEmbeddings = createSimulatedEmbeddings();
let isEmbeddingDown = false;
const { id: embeddingModel, dimensions } = workingEmbeddings;
const embeddings: EmbeddingProvider = {
  id: embeddingModel,
  dimensions,
  embed: (texts) =>
    isEmbeddingDown
      ? Promise.reject(new Error("embedding outage"))
      : workingEmbeddings.embed(texts),
};
const deps: KnowledgeDeps = {
  db: sql,
  files: createSimulatedFileStore(directory),
  embeddings,
  fetcher: createSimulatedWeb(),
};
const owner: Owner = { deps, userId: ownerId };
const stranger: Owner = { deps, userId: strangerId };
const bytes = (text: string) => new TextEncoder().encode(text);
const upload = (
  fileName: string,
  text: string,
  options: { who?: Owner; collectionId?: string | null } = {},
) => {
  const { who = owner, collectionId = null } = options;
  return ingestUpload(who, { fileName, bytes: bytes(text), collectionId });
};
const storedFiles = async () => (await readdir(directory).catch(() => [])).length;
const count = (table: string, userId = ownerId) =>
  withOwner(sql, userId, async (tx) => {
    const [row] = await tx<{ n: number }[]>`select count(*)::int as n from ${tx(table)}`;
    return row?.n ?? 0;
  });

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  await sql`truncate users cascade`;
  for (const [id, github] of [
    [ownerId, "9501"],
    [strangerId, "9502"],
  ] as const) {
    await withOwner(
      sql,
      id,
      (tx) =>
        tx`insert into users (id, github_id, login) values (${id}, ${github}, ${`sim-${github}`})`,
    );
  }
});
afterAll(async () => {
  await sql`truncate users cascade`;
  await sql.end();
  await rm(directory, { recursive: true, force: true });
});

describe("uploading documents", () => {
  it("stores the original, chunks and indexes a Markdown file", async () => {
    const { outcome, document } = await upload(
      "atlas.md",
      "# Atlas plan\n\nThe launch code word is heron.",
    );
    expect(outcome).toBe("created");
    expect(document).toMatchObject({
      title: "Atlas plan",
      status: "ready",
      mediaType: "text/markdown",
      version: 1,
    });
    expect(document.chunkCount).toBe(1);
    expect(await count("document_embeddings")).toBe(1);
    expect(await storedFiles()).toBe(1);
  });

  it("skips an exact duplicate, even when two uploads race", async () => {
    const first = await upload("same.txt", "Exactly the same synthetic bytes.");
    const again = await upload("renamed.txt", "Exactly the same synthetic bytes.");
    expect(again).toMatchObject({ outcome: "duplicate", document: { id: first.document.id } });
    const raced = await Promise.all(
      Array.from({ length: 5 }, () => upload("race.txt", "Raced synthetic content.")),
    );
    expect(new Set(raced.map(({ document }) => document.id)).size).toBe(1);
    expect(raced.filter(({ outcome }) => outcome === "created")).toHaveLength(1);
    const titles = (await documentsOf(owner, {})).map(({ title }) => title);
    expect(titles.filter((title) => title === "race")).toHaveLength(1);
  });

  it("reports unsupported files with a reason and keeps no original", async () => {
    const before = await storedFiles();
    const { document } = await upload("tool.exe", "MZ not a document");
    expect(document).toMatchObject({
      title: "tool.exe",
      status: "unsupported",
      chunkCount: 0,
      mediaType: null,
    });
    expect(document.statusReason).toContain("supported");
    const scanned = await ingestUpload(owner, {
      fileName: "scan.pdf",
      bytes: bytes("%PDF-1.4 broken"),
      collectionId: null,
    });
    expect(scanned.document.status).toBe("unsupported");
    expect(await storedFiles()).toBe(before);
  });

  it("refuses empty and oversized files", async () => {
    await expect(upload("empty.txt", "")).rejects.toMatchObject({ status: 400 });
    await expect(
      ingestUpload(owner, {
        fileName: "big.txt",
        bytes: new Uint8Array(10 * 1024 * 1024 + 1),
        collectionId: null,
      }),
    ).rejects.toMatchObject({ status: 400 });
  });

  it("marks a document failed when indexing fails, and Retry recovers it", async () => {
    isEmbeddingDown = true;
    const { document } = await upload("outage.md", "Indexed later, after the outage.");
    isEmbeddingDown = false;
    expect(document).toMatchObject({ status: "failed", chunkCount: 1 });
    const { document: retried } = await retryDocument(owner, document.id);
    expect(retried.status).toBe("ready");
    await expect(retryDocument(owner, document.id)).rejects.toMatchObject({ status: 409 });
  });

  it("lets a document interrupted while processing be retried after ten minutes", async () => {
    const { document } = await upload("interrupted.md", "Indexing stopped part way.");
    const setProcessing = (age: string) =>
      withOwner(sql, ownerId, (tx) =>
        tx`update documents set status = 'processing', updated_at = now() - ${age}::interval
          where id = ${document.id}`.then(() => undefined),
      );
    await setProcessing("1 minute");
    await expect(retryDocument(owner, document.id)).rejects.toMatchObject({ status: 409 });
    await setProcessing("11 minutes");
    const { document: retried } = await retryDocument(owner, document.id);
    expect(retried.status).toBe("ready");
  });
});

describe("adding web pages", () => {
  it("fetches a public page, keeps its title and indexes its sections", async () => {
    const { document } = await ingestUrl(owner, {
      url: "https://docs.example/handbook",
      collectionId: null,
    });
    expect(document).toMatchObject({
      title: "Team handbook",
      status: "ready",
      source: "url",
      sourceUrl: "https://docs.example/handbook",
      mediaType: "text/html",
    });
  });

  it.each([
    "http://docs.example/handbook",
    "https://internal.example/",
    "https://127.0.0.1/",
    "https://docs.example/redirect-internal",
  ])("refuses %s without creating anything", async (url) => {
    const before = await count("documents");
    await expect(ingestUrl(owner, { url, collectionId: null })).rejects.toMatchObject({
      status: 400,
    });
    expect(await count("documents")).toBe(before);
  });

  it("records an unavailable page as failed with its reason, retry tries again", async () => {
    const { document } = await ingestUrl(owner, {
      url: "https://docs.example/missing",
      collectionId: null,
    });
    expect(document).toMatchObject({
      status: "failed",
      statusReason: "The page answered with status 404.",
    });
    await expect(retryDocument(owner, document.id)).rejects.toMatchObject({ status: 400 });
  });

  it("adds a new version when a page changed and skips it when it did not", async () => {
    let body = "First synthetic edition.";
    const fetcher: PageFetcher = {
      id: "scripted",
      fetch: (url) => Promise.resolve({ url, mediaType: "text/plain", bytes: bytes(body) }),
    };
    const scripted: Owner = { deps: { ...deps, fetcher }, userId: ownerId };
    const url = "https://docs.example/changing";
    const first = await ingestUrl(scripted, { url, collectionId: null });
    expect((await ingestUrl(scripted, { url, collectionId: null })).outcome).toBe("duplicate");
    body = "Second synthetic edition.";
    const second = await ingestUrl(scripted, { url, collectionId: null });
    expect(second).toMatchObject({
      outcome: "new_version",
      document: { id: first.document.id, version: 2 },
    });
  });
});

describe("concurrent versions", () => {
  it("tells the owner when a very long document is only searchable in part", async () => {
    const paragraph = `${"Synthetic filler sentence for a long report. ".repeat(25)}\n\n`;
    const { document } = await upload("long-report.txt", paragraph.repeat(2100));
    expect(document).toMatchObject({
      status: "ready",
      statusReason: "Very long document: only the first 2000 passages can be searched.",
    });
  }, 30_000); // Indexes 2,000 passages with embeddings: 2.5 to 5 s locally, near the 5 s default.

  it("two changed editions arriving at once become two versions, not an error", async () => {
    let edition = 0;
    const fetcher: PageFetcher = {
      id: "scripted",
      fetch: (url) => {
        edition += 1;
        return Promise.resolve({
          url,
          mediaType: "text/plain",
          bytes: bytes(`Racing synthetic edition ${edition}.`),
        });
      },
    };
    const scripted: Owner = { deps: { ...deps, fetcher }, userId: ownerId };
    const url = "https://docs.example/racing";
    const { document } = await ingestUrl(scripted, { url, collectionId: null });
    const results = await Promise.all(
      [1, 2, 3].map(() => ingestUrl(scripted, { url, collectionId: null })),
    );
    expect(results.map(({ outcome }) => outcome)).toEqual([
      "new_version",
      "new_version",
      "new_version",
    ]);
    expect(results.every(({ document: { id } }) => id === document.id)).toBe(true);
    const numbers = await withOwner(
      sql,
      ownerId,
      (tx) =>
        tx<{ version: number }[]>`
        select version from document_versions where document_id = ${document.id} order by version`,
    );
    expect(numbers.map(({ version }) => version)).toEqual([1, 2, 3, 4]);
  });
});

describe("collections, deletion and isolation", () => {
  it("files documents in collections and refuses another owner's collection", async () => {
    const research = await createCollection(owner, "Research");
    await expect(createCollection(owner, "research")).rejects.toMatchObject({ status: 409 });
    await upload("filed.md", "Filed under research.", { collectionId: research.id });
    const [listed] = await collectionsOf(owner);
    expect(listed).toMatchObject({ name: "Research", documentCount: 1 });
    expect(await documentsOf(owner, { collectionId: research.id })).toHaveLength(1);
    await expect(
      upload("forged.md", "Forged collection.", { who: stranger, collectionId: research.id }),
    ).rejects.toMatchObject({
      status: 400,
    });
    // A page that cannot be fetched is still refused before it is recorded in a foreign collection.
    const before = await count("documents", strangerId);
    await expect(
      ingestUrl(stranger, { url: "https://docs.example/missing", collectionId: research.id }),
    ).rejects.toMatchObject({ status: 400 });
    expect(await count("documents", strangerId)).toBe(before);
  });

  it("never shows or deletes another owner's documents", async () => {
    const { document } = await upload("private.md", "Only for the owner.");
    expect(await documentsOf(stranger, {})).toEqual([]);
    await expect(removeDocument(stranger, document.id)).rejects.toMatchObject({ status: 404 });
    // The same bytes uploaded by someone else are their own document, not a duplicate of mine.
    const theirs = await upload("private.md", "Only for the owner.", { who: stranger });
    expect(theirs.outcome).toBe("created");
  });

  it("deletes a document with its versions, chunks, vectors and stored original", async () => {
    const { document } = await upload("gone.md", "This will be deleted completely.");
    const filesBefore = await storedFiles();
    const chunksBefore = await count("document_chunks");
    await removeDocument(owner, document.id);
    expect(await storedFiles()).toBe(filesBefore - 1);
    expect(await count("document_chunks")).toBe(chunksBefore - 1);
    await expect(removeDocument(owner, document.id)).rejects.toMatchObject({ status: 404 });
  });
});
