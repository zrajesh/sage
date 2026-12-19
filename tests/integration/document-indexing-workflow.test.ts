import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as z from "zod/mini";
import {
  indexDocument,
  ingestUpload,
  type KnowledgeDeps,
  type Owner,
} from "@/server/modules/knowledge/ingest";
import {
  dispatchDue,
  enqueueWorkflow,
  runWorkflowNow,
  type WorkflowHandler,
} from "@/server/modules/workflows/service";
import { uuidv7 } from "@/server/platform/db/ids";
import { runMigrations } from "@/server/platform/db/migrate";
import { withOwner } from "@/server/platform/db/with-owner";
import { createSimulatedEmbeddings } from "@/server/platform/embeddings/simulated-embeddings";
import { createSimulatedFileStore } from "@/server/platform/files/simulated-file-store";
import { createSimulatedWeb } from "@/server/platform/net/simulated-web";
import { nudgeDispatcher } from "@/workflows/dispatcher";
import { indexDocumentVersion } from "@/workflows/document-indexing";
import { TEST_DATABASE_URL } from "../helpers/test-db";

const JOB_CONTROLS = { renewLease: () => Promise.resolve(true), resumeAt: () => undefined };

vi.stubEnv("DATABASE_URL", TEST_DATABASE_URL);

const sql = postgres(TEST_DATABASE_URL, { max: 4 });
const ownerId = uuidv7();
const directory = await mkdtemp(path.join(os.tmpdir(), "sage-indexing-"));
const deps: KnowledgeDeps = {
  db: sql,
  files: createSimulatedFileStore(directory),
  embeddings: createSimulatedEmbeddings(),
  fetcher: createSimulatedWeb(),
};
const owner: Owner = { deps, userId: ownerId };
const as = <T>(work: Parameters<typeof withOwner<T>>[2]) => withOwner(sql, ownerId, work);

type Record = { status: string; attempts: number; subject_id: string };

const recordsFor = (documentId: string) =>
  as(
    (tx) => tx<Record[]>`
      select status, attempts, subject_id from workflow_records
      where kind = 'document_indexing' and input->>'documentId' = ${documentId}`,
  );

const documentStatus = async (documentId: string) => {
  const [row] = await as(
    (tx) => tx<{ status: string }[]>`select status from documents where id = ${documentId}`,
  );
  return row?.status;
};

const vectorCount = async (documentId: string) => {
  const [row] = await as(
    (tx) => tx<{ n: number }[]>`
      select count(*)::int as n from document_embeddings e
      join document_chunks c on c.id = e.chunk_id
      join document_versions v on v.id = c.version_id
      where v.document_id = ${documentId}`,
  );
  return row?.n ?? 0;
};

/** The dispatcher, with the test's knowledge dependencies in place of the app's. */
const dispatch = () =>
  dispatchDue(sql, {
    handlers: {
      memory_extraction: () => Promise.resolve(),
      automation_run: () => Promise.resolve(),
      notification_delivery: () => Promise.resolve(),
      agent_run: () => Promise.resolve(),
      research_run: () => Promise.resolve(),
      briefing: () => Promise.resolve(),
      shopping_run: () => Promise.resolve(),
      price_check: () => Promise.resolve(),
      suggestion_scan: () => Promise.resolve(),
      evaluation_run: () => Promise.resolve(),
      conversation_summary: () => Promise.resolve(),
      document_indexing: async ({ input }) => {
        await indexDocument(owner, z.object({ documentId: z.string() }).parse(input).documentId);
      },
    },
  });

const upload = (text: string) =>
  ingestUpload(owner, {
    fileName: `${uuidv7()}.txt`,
    bytes: new TextEncoder().encode(text),
    collectionId: null,
  });

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  await sql`truncate users cascade`;
  await as((tx) => tx`insert into users (id, github_id, login) values (${ownerId}, '9601', 'sim')`);
});

afterAll(async () => {
  await sql.end();
  await rm(directory, { recursive: true, force: true });
});

describe("document indexing as background work (ADR-041)", () => {
  it("records the indexing with the upload and runs it in the request", async () => {
    const { document } = await upload("Indexing runs in the request. ".repeat(20));
    expect(document.status).toBe("ready");
    const records = await recordsFor(document.id);
    expect(records).toEqual([expect.objectContaining({ status: "succeeded", attempts: 1 })]);
  });

  it("finishes indexing that a stopped request left behind", async () => {
    const { document } = await upload("A request that stopped before indexing. ".repeat(20));
    const { id } = document;
    // Stand in for a process that saved the version and stopped before indexing it.
    await as(async (tx) => {
      await tx`delete from document_embeddings e using document_chunks c, document_versions v
               where e.chunk_id = c.id and c.version_id = v.id and v.document_id = ${id}`;
      await tx`update documents set status = 'processing' where id = ${id}`;
      await tx`update workflow_records set status = 'queued', attempts = 0,
                 next_attempt_at = now() + interval '5 minutes'
               where input->>'documentId' = ${id}`;
    });
    // Not due yet: the dispatcher leaves it to the request that queued it.
    await dispatch();
    expect(await documentStatus(id)).toBe("processing");
    await as(
      (tx) => tx`update workflow_records set next_attempt_at = now() - interval '1 second'
                 where input->>'documentId' = ${id}`,
    );
    await dispatch();
    expect(await documentStatus(id)).toBe("ready");
    expect(await vectorCount(id)).toBeGreaterThan(0);
    expect(await recordsFor(id)).toEqual([expect.objectContaining({ status: "succeeded" })]);
  });

  it("takes over a request that stopped while indexing once its lease lapses", async () => {
    const { document } = await upload("A request that stopped while indexing. ".repeat(20));
    const { id } = document;
    await as(async (tx) => {
      await tx`delete from document_embeddings e using document_chunks c, document_versions v
               where e.chunk_id = c.id and c.version_id = v.id and v.document_id = ${id}`;
      await tx`update documents set status = 'processing' where id = ${id}`;
      await tx`update workflow_records set status = 'running', attempts = 1,
                 lease_until = now() - interval '1 second'
               where input->>'documentId' = ${id}`;
    });
    await dispatch();
    expect(await documentStatus(id)).toBe("ready");
    expect(await recordsFor(id)).toEqual([
      expect.objectContaining({ status: "succeeded", attempts: 2 }),
    ]);
  });
});

describe("running queued work in the request", () => {
  it("runs queued work only once when the request and a retry race", async () => {
    const subjectId = uuidv7();
    await as((tx) =>
      enqueueWorkflow(tx, {
        userId: ownerId,
        kind: "document_indexing",
        subjectId,
        input: { documentId: subjectId, versionId: subjectId },
        delaySeconds: 300,
      }),
    );
    let runs = 0;
    const handler: WorkflowHandler = async () => {
      runs += 1;
      await new Promise((resolve) => setTimeout(resolve, 20));
    };
    const results = await Promise.all(
      [1, 2, 3].map(() =>
        runWorkflowNow(sql, { userId: ownerId, kind: "document_indexing", subjectId, handler }),
      ),
    );
    expect(runs).toBe(1);
    expect(results.toSorted()).toEqual(["skipped", "skipped", "succeeded"]);
  });

  it("refuses malformed input for good", async () => {
    await expect(
      indexDocumentVersion({
        ...JOB_CONTROLS,
        userId: ownerId,
        input: { documentId: "not-an-id" },
      }),
    ).rejects.toMatchObject({ name: "PermanentWorkflowError", code: "invalid_input" });
  });

  it("ends quietly for a document that is gone", async () => {
    const gone = uuidv7();
    await expect(
      indexDocumentVersion({
        ...JOB_CONTROLS,
        userId: ownerId,
        input: { documentId: gone, versionId: gone },
      }),
    ).resolves.toBeUndefined();
  });
});

describe("a signed-in visit runs due work", () => {
  it("nudges the dispatcher at most once a minute and finishes left-behind indexing", async () => {
    const { document } = await upload("Indexing that a signed-in visit finishes. ".repeat(20));
    const { id } = document;
    await as(async (tx) => {
      await tx`delete from document_embeddings e using document_chunks c, document_versions v
               where e.chunk_id = c.id and c.version_id = v.id and v.document_id = ${id}`;
      await tx`update documents set status = 'processing' where id = ${id}`;
      await tx`update workflow_records set status = 'queued', attempts = 0,
                 next_attempt_at = now() - interval '1 second'
               where input->>'documentId' = ${id}`;
    });
    const now = Date.now();
    expect(nudgeDispatcher(now)).toBe(true);
    expect(nudgeDispatcher(now + 30_000)).toBe(false);
    await vi.waitFor(
      async () => {
        expect(await documentStatus(id)).toBe("ready");
      },
      { timeout: 5000, interval: 100 },
    );
    expect(nudgeDispatcher(now + 61_000)).toBe(true);
  });
});
