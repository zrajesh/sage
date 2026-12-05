import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ingest, ingestUpload, type Owner } from "@/server/modules/knowledge/ingest";
import { knowledgeDataClass, knowledgeSources } from "@/server/modules/knowledge/service";
import { summarizeDocument } from "@/server/modules/knowledge/summary";
import type { ChatModel } from "@/server/platform/llm/chat-model";
import type { DataClass } from "@/server/platform/llm/types";
import { uuidv7 } from "@/server/platform/db/ids";
import { runMigrations } from "@/server/platform/db/migrate";
import { withOwner } from "@/server/platform/db/with-owner";
import { createSimulatedEmbeddings } from "@/server/platform/embeddings/simulated-embeddings";
import { createSimulatedFileStore } from "@/server/platform/files/simulated-file-store";
import { createSimulatedWeb } from "@/server/platform/net/simulated-web";
import { TEST_DATABASE_URL } from "../helpers/test-db";

const sql = postgres(TEST_DATABASE_URL, { max: 4 });
const ownerId = uuidv7();
const directory = await mkdtemp(path.join(os.tmpdir(), "sage-knowledge-sensitive-"));
const embeddings = createSimulatedEmbeddings();
const owner: Owner = {
  deps: {
    db: sql,
    files: createSimulatedFileStore(directory),
    embeddings,
    fetcher: createSimulatedWeb(),
  },
  userId: ownerId,
};
const encode = (text: string) => new TextEncoder().encode(text);
const upload = (fileName: string, text: string) =>
  ingestUpload(owner, { fileName, bytes: encode(text), collectionId: null });
const CHAT = [
  "03/02/2024, 18:01 - Sam Doe: The kayak trip moves to Saturday",
  "03/02/2024, 18:02 - Alex Roe: Fine, I will bring the paddles",
].join("\n");

function recordingModel(classes: DataClass[]): ChatModel {
  return {
    generate: ({ dataClass }) => {
      classes.push(dataClass);
      return Promise.resolve({
        status: "ok" as const,
        routeKey: "test",
        result: {
          text: "- Trip on Saturday.",
          toolCalls: [],
          usage: { inputTokens: 1, outputTokens: 1 },
          finishReason: "stop" as const,
        },
      });
    },
  };
}

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  await sql`truncate users cascade`;
  await withOwner(
    sql,
    ownerId,
    (tx) => tx`insert into users (id, github_id, login) values (${ownerId}, '9801', 'sim-9801')`,
  );
});
afterAll(async () => {
  await sql`truncate users cascade`;
  await sql.end();
  await rm(directory, { recursive: true, force: true });
});

describe("chat export documents (MSG-2)", () => {
  it("are stored as sensitive, searchable, and read by models as sensitive data", async () => {
    const { document } = await upload("WhatsApp Chat with Sam.txt", CHAT);
    expect(document).toMatchObject({ status: "ready", isSensitive: true });
    const sources = await withOwner(sql, ownerId, (tx) =>
      knowledgeSources(tx, { message: "when is the kayak trip", embeddings }),
    );
    expect(sources.map(({ documentId }) => documentId)).toContain(document.id);
    expect(knowledgeDataClass(sources)).toBe("sensitive");
    const classes: DataClass[] = [];
    await summarizeDocument(owner, { id: document.id, model: recordingModel(classes) });
    expect(classes).toEqual(["sensitive"]);
  });

  it("stay sensitive when a later version is ordinary text", async () => {
    const { document } = await upload("WhatsApp Chat with Lee.txt", CHAT.replace("Sam", "Lee"));
    const incoming = {
      fileName: "notes.txt",
      bytes: encode("Plain notes about paddles."),
      source: "upload" as const,
      sourceUrl: null,
      collectionId: null,
    };
    const { document: next } = await ingest(owner, { incoming, existingId: document.id });
    expect(next).toMatchObject({ version: 2, isSensitive: true });
  });

  it("leave ordinary documents personal", async () => {
    const { document } = await upload("rivers.md", "# Rivers\n\nThe canoe club meets on Sunday.");
    expect(document.isSensitive).toBe(false);
    const sources = await withOwner(sql, ownerId, (tx) =>
      knowledgeSources(tx, { message: "canoe club", embeddings, documentId: document.id }),
    );
    expect(sources).not.toHaveLength(0);
    expect(knowledgeDataClass(sources)).toBe("personal");
    const classes: DataClass[] = [];
    await summarizeDocument(owner, { id: document.id, model: recordingModel(classes) });
    expect(classes).toEqual(["personal"]);
  });
});
