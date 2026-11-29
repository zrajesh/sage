import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ingestUpload, type KnowledgeDeps, type Owner } from "@/server/modules/knowledge/ingest";
import {
  createCollection,
  documentsOf,
  moveDocument,
  removeDocument,
  searchKnowledge,
} from "@/server/modules/knowledge/library";
import { documentLabel } from "@/server/modules/knowledge/service";
import { createConversation, getConversation } from "@/server/modules/conversations/service";
import { loadDocumentText } from "@/server/modules/knowledge/reading";
import { knowledgeSources } from "@/server/modules/knowledge/service";
import { uuidv7 } from "@/server/platform/db/ids";
import { runMigrations } from "@/server/platform/db/migrate";
import { withOwner } from "@/server/platform/db/with-owner";
import { createSimulatedEmbeddings } from "@/server/platform/embeddings/simulated-embeddings";
import type { EmbeddingProvider } from "@/server/platform/embeddings/types";
import { createSimulatedFileStore } from "@/server/platform/files/simulated-file-store";
import { createSimulatedWeb } from "@/server/platform/net/simulated-web";
import { TEST_DATABASE_URL } from "../helpers/test-db";

const sql = postgres(TEST_DATABASE_URL, { max: 4 });
const ownerId = uuidv7();
const strangerId = uuidv7();
const directory = await mkdtemp(path.join(os.tmpdir(), "sage-knowledge-search-"));
const working = createSimulatedEmbeddings();
let isEmbeddingDown = false;
const { id: model, dimensions } = working;
const embeddings: EmbeddingProvider = {
  id: model,
  dimensions,
  embed: (texts) =>
    isEmbeddingDown ? Promise.reject(new Error("embedding outage")) : working.embed(texts),
};
const deps: KnowledgeDeps = {
  db: sql,
  files: createSimulatedFileStore(directory),
  embeddings,
  fetcher: createSimulatedWeb(),
};
const owner: Owner = { deps, userId: ownerId };
const stranger: Owner = { deps, userId: strangerId };
const upload = (who: Owner, input: { fileName: string; text: string; collectionId?: string }) => {
  const { fileName, text, collectionId = null } = input;
  return ingestUpload(who, { fileName, bytes: new TextEncoder().encode(text), collectionId });
};
const search = (who: Owner, query: string, collectionId?: string) =>
  searchKnowledge(who, { query, filter: { collectionId } });

let projectCollection = "";

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  await sql`truncate users cascade`;
  for (const [id, github] of [
    [ownerId, "9601"],
    [strangerId, "9602"],
  ] as const) {
    await withOwner(
      sql,
      id,
      (tx) =>
        tx`insert into users (id, github_id, login) values (${id}, ${github}, ${`sim-${github}`})`,
    );
  }
  ({ id: projectCollection } = await createCollection(owner, "Orchard project"));
  await upload(owner, {
    fileName: "orchard.md",
    text: "# Orchard plan\n\nIntro text about apples.\n\n## Irrigation\n\nThe pump schedule is every Tuesday at dawn.",
    collectionId: projectCollection,
  });
  await upload(owner, {
    fileName: "travel.md",
    text: "# Travel\n\nThe ferry to the island leaves at noon.",
  });
  await upload(stranger, {
    fileName: "secret.md",
    text: "# Stranger notes\n\nThe pump schedule of the stranger is Friday.",
  });
});
afterAll(async () => {
  await sql`truncate users cascade`;
  await sql.end();
  await rm(directory, { recursive: true, force: true });
});

describe("knowledge search", () => {
  it("finds the passage holding a fact, with its document, heading and snippet", async () => {
    const { items, terms } = await search(owner, "pump schedule");
    expect(terms).toEqual(["pump", "schedule"]);
    const [first] = items;
    expect(first).toMatchObject({ title: "Orchard plan", heading: "Irrigation" });
    expect(first?.snippet).toContain("every Tuesday at dawn");
    expect(items.some(({ snippet }) => snippet.includes("Friday"))).toBe(false);
  });

  it("filters by collection", async () => {
    const inProject = await search(owner, "ferry pump", projectCollection);
    expect(inProject.items.map(({ title }) => title)).toEqual(["Orchard plan"]);
  });

  it("returns nothing when the knowledge base does not hold the answer", async () => {
    expect((await search(owner, "volcano eruption")).items).toEqual([]);
    expect((await search(owner, "?? !!")).items).toEqual([]);
  });

  it("treats query punctuation as text, never as search syntax", async () => {
    const { items } = await search(owner, "ferry') | !(& noon:*");
    expect(items[0]?.title).toBe("Travel");
  });

  it("still answers from keywords when embeddings are down", async () => {
    isEmbeddingDown = true;
    try {
      const { items } = await search(owner, "ferry island");
      expect(items[0]?.title).toBe("Travel");
    } finally {
      isEmbeddingDown = false;
    }
  });

  it("only searches the current version of ready documents", async () => {
    const { document } = await upload(owner, {
      fileName: "draft.md",
      text: "# Draft\n\nThe lantern festival is in May.",
    });
    await withOwner(
      sql,
      ownerId,
      (tx) => tx`update documents set status = 'failed' where id = ${document.id}`,
    );
    expect((await search(owner, "lantern festival")).items).toEqual([]);
  });

  it("never returns another owner's passages", async () => {
    const { items } = await search(stranger, "ferry island noon");
    expect(items).toEqual([]);
  });
});

describe("document text", () => {
  it("returns the current version's passages in order with metadata, for the owner only", async () => {
    const { items } = await search(owner, "pump schedule");
    const documentId = items[0]?.documentId ?? "";
    const text = await withOwner(sql, ownerId, (tx) => loadDocumentText(tx, documentId));
    const { fileName, embeddingModel, passages } = text ?? {};
    expect(fileName).toBe("orchard.md");
    expect(embeddingModel).toBe(model);
    expect(passages?.map(({ chunkId }) => chunkId)).toContain(items[0]?.chunkId);
    expect(passages?.at(-1)?.text).toContain("every Tuesday at dawn");
    const hidden = await withOwner(sql, strangerId, (tx) => loadDocumentText(tx, documentId));
    expect(hidden).toBeUndefined();
  });
});

describe("chat knowledge sources", () => {
  const sourcesFor = (userId: string, message: string) =>
    withOwner(sql, userId, (tx) => knowledgeSources(tx, { message, embeddings }));

  it("labels the passages that may answer a question, from the owner's documents only", async () => {
    const sources = await sourcesFor(ownerId, "When does the pump schedule run?");
    expect(sources[0]).toMatchObject({ label: "S1", title: "Orchard plan" });
    expect(sources[0]?.content).toContain("every Tuesday at dawn");
    expect(sources.map(({ label }) => label)).toEqual(sources.map((_, index) => `S${index + 1}`));
    expect(sources.some(({ content }) => content.includes("Friday"))).toBe(false);
    expect(sources.length).toBeLessThanOrEqual(4);
  });

  it("searches nothing for small talk and finds nothing for an unknown topic", async () => {
    expect(await sourcesFor(ownerId, "How are you?")).toEqual([]);
    isEmbeddingDown = true;
    try {
      expect(await sourcesFor(ownerId, "volcano telescope")).toEqual([]);
    } finally {
      isEmbeddingDown = false;
    }
  });
});

describe("ask about one document", () => {
  const titled = async (title: string) => {
    const documents = await documentsOf(owner, {});
    return documents.find((document) => document.title === title)?.id ?? "";
  };

  it("searches only the chosen document", async () => {
    const travel = await titled("Travel");
    const sources = await withOwner(sql, ownerId, (tx) =>
      knowledgeSources(tx, { message: "pump schedule or ferry", embeddings, documentId: travel }),
    );
    expect(sources.length).toBeGreaterThan(0);
    expect(sources.every(({ documentId }) => documentId === travel)).toBe(true);
  });

  it("names the owner's document only", async () => {
    const travel = await titled("Travel");
    expect(await withOwner(sql, ownerId, (tx) => documentLabel(tx, travel))).toEqual({
      id: travel,
      title: "Travel",
    });
    expect(await withOwner(sql, strangerId, (tx) => documentLabel(tx, travel))).toBeUndefined();
  });

  it("keeps the chat but drops the scope when the document is deleted", async () => {
    await upload(owner, { fileName: "brief.md", text: "# Brief\n\nThe kiln fires on Mondays." });
    const brief = await titled("Brief");
    const chat = await withOwner(sql, ownerId, (tx) =>
      createConversation(tx, { userId: ownerId, title: undefined, documentId: brief }),
    );
    const before = await withOwner(sql, ownerId, (tx) => getConversation(tx, chat));
    expect(before.documentId).toBe(brief);
    await removeDocument(owner, brief);
    const after = await withOwner(sql, ownerId, (tx) => getConversation(tx, chat));
    expect(after.documentId).toBeNull();
  });
});

describe("move to collection", () => {
  it("files a document into a collection and out again, never into another owner's", async () => {
    const documents = await documentsOf(owner, {});
    const travel = documents.find(({ title }) => title === "Travel")?.id ?? "";
    const moved = await moveDocument(owner, { id: travel, collectionId: projectCollection });
    expect(moved.collectionId).toBe(projectCollection);
    const { items } = await search(owner, "ferry island", projectCollection);
    expect(items.map(({ documentId }) => documentId)).toContain(travel);
    expect((await moveDocument(owner, { id: travel, collectionId: null })).collectionId).toBeNull();

    const { id: foreign } = await createCollection(stranger, "Stranger shelf");
    await expect(moveDocument(owner, { id: travel, collectionId: foreign })).rejects.toMatchObject({
      status: 400,
    });
    await expect(moveDocument(stranger, { id: travel, collectionId: null })).rejects.toMatchObject({
      status: 404,
    });
  });
});
