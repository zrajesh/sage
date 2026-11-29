import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ingestUpload, type KnowledgeDeps, type Owner } from "@/server/modules/knowledge/ingest";
import { createCollection } from "@/server/modules/knowledge/library";
import { searchPassages } from "@/server/modules/knowledge/search";
import { uuidv7 } from "@/server/platform/db/ids";
import { runMigrations } from "@/server/platform/db/migrate";
import { withOwner } from "@/server/platform/db/with-owner";
import type { EmbeddingProvider } from "@/server/platform/embeddings/types";
import { createSimulatedFileStore } from "@/server/platform/files/simulated-file-store";
import { createSimulatedWeb } from "@/server/platform/net/simulated-web";
import { TEST_DATABASE_URL } from "../helpers/test-db";

// More near neighbours than the HNSW scan returns by default (ef_search 40), all outside the filter.
const NEIGHBOURS = 60;
const DIMENSIONS = 1024;

function axisVector(weights: Record<number, number>): number[] {
  const vector = new Array<number>(DIMENSIONS).fill(0);
  for (const [axis, weight] of Object.entries(weights)) {
    vector[Number(axis)] = weight;
  }
  return vector;
}

/** Fixed geometry: the query points along axis 0; "near" passages almost too, "target" at 37 degrees. */
const geometric: EmbeddingProvider = {
  id: "fixed-geometry",
  dimensions: DIMENSIONS,
  embed: (texts) =>
    Promise.resolve(
      texts.map((text) => {
        const near = /near(\d+)/.exec(text);
        if (near !== null) {
          return axisVector({ 0: 1, [2 + Number(near[1])]: 0.01 });
        }
        return text.includes("target") ? axisVector({ 0: 0.8, 1: 0.6 }) : axisVector({ 0: 1 });
      }),
    ),
};

const sql = postgres(TEST_DATABASE_URL, { max: 4 });
const ownerId = uuidv7();
const directory = await mkdtemp(path.join(os.tmpdir(), "sage-vector-index-"));
const deps: KnowledgeDeps = {
  db: sql,
  files: createSimulatedFileStore(directory),
  embeddings: geometric,
  fetcher: createSimulatedWeb(),
};
const owner: Owner = { deps, userId: ownerId };
let targetCollection = "";

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  await sql`truncate users cascade`;
  await withOwner(
    sql,
    ownerId,
    (tx) => tx`insert into users (id, github_id, login) values (${ownerId}, '9701', 'sim-9701')`,
  );
  const { id: crowdCollection } = await createCollection(owner, "Crowd");
  ({ id: targetCollection } = await createCollection(owner, "Target"));
  for (let index = 0; index < NEIGHBOURS; index += 1) {
    const text = `Passage near${index} in the crowd.`;
    await ingestUpload(owner, {
      fileName: `near-${index}.txt`,
      bytes: new TextEncoder().encode(text),
      collectionId: crowdCollection,
    });
  }
  await ingestUpload(owner, {
    fileName: "target.txt",
    bytes: new TextEncoder().encode("The target passage."),
    collectionId: targetCollection,
  });
}, 60_000);

afterAll(async () => {
  await sql.end();
  await rm(directory, { recursive: true, force: true });
});

// Small tables plan a sequential scan; the index plan itself was checked on 20 000 rows (ADR-023).
describe("vector search with the index-shaped query", () => {
  it("still finds a filtered passage when every nearer neighbour is filtered out", async () => {
    const hits = await withOwner(sql, ownerId, async (tx) => {
      return await searchPassages(tx, {
        // A word no passage contains, so only the vector ranking can answer.
        query: "zzqx",
        embeddings: geometric,
        filter: { collectionId: targetCollection },
      });
    });
    expect(hits.map(({ content }) => content)).toEqual(["The target passage."]);
  });

  it("orders unfiltered neighbours by distance", async () => {
    const hits = await withOwner(sql, ownerId, async (tx) => {
      return await searchPassages(tx, { query: "zzqx", embeddings: geometric, limit: 30 });
    });
    expect(hits).toHaveLength(30);
    expect(hits.some(({ content }) => content.includes("target"))).toBe(false);
  });
});
