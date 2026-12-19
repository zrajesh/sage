import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as z from "zod/mini";
import {
  collectionSchema,
  ingestResultSchema,
  projectDocumentsSchema,
} from "@/contracts/knowledge";
import { TEST_DATABASE_URL } from "../helpers/test-db";

const APP_URL = "http://localhost:3000";
const fileDir = await mkdtemp(path.join(os.tmpdir(), "sage-project-docs-"));
vi.stubEnv("DATABASE_URL", TEST_DATABASE_URL);
vi.stubEnv("APP_URL", APP_URL);
vi.stubEnv("AUTH_SECRET", "integration-only-secret-integration-only");
vi.stubEnv("FILE_STORE_DIR", fileDir);

const endpoints = await import("@/server/modules/projects/endpoints");
const { projectTaskReader: taskReader } = await import("@/server/modules/tasks/service");
const { route } = await import("@/server/platform/http/handler");
const { uuidv7 } = await import("@/server/platform/db/ids");
const { runMigrations } = await import("@/server/platform/db/migrate");
const { withOwner } = await import("@/server/platform/db/with-owner");

const sql = postgres(TEST_DATABASE_URL, { max: 4 });
const owner = uuidv7();
const stranger = uuidv7();
const busy = uuidv7();

type Handler = (request: Request) => Promise<Response>;

async function send(
  input: { method?: string; origin?: string | undefined },
  handler: Handler,
): Promise<{ status: number; json: unknown }> {
  const { method = "GET", origin = APP_URL } = input;
  const headers = new Headers({ origin, "content-type": "application/json" });
  if (method === "POST") headers.set("idempotency-key", uuidv7());
  const response = await route(handler)(
    new Request(`${APP_URL}/api/v1/projects`, {
      method,
      headers,
      body: method === "POST" ? "{}" : null,
    }),
  );
  return { status: response.status, json: await response.json() };
}

async function newProject(userId: string, name: string): Promise<string> {
  const body = {
    name,
    description: "",
    objective: "Ship it",
    priority: "medium",
    startDate: null,
    targetDate: null,
  };
  const response = await route((request) => endpoints.createProjectResponse({ request, userId }))(
    new Request(`${APP_URL}/api/v1/projects`, {
      method: "POST",
      headers: { origin: APP_URL, "content-type": "application/json", "idempotency-key": uuidv7() },
      body: JSON.stringify(body),
    }),
  );
  return z.object({ id: z.uuid() }).parse(await response.json()).id;
}

const documentsOf = async (userId: string, id: string) =>
  await send({}, () => endpoints.projectDocumentsResponse({ userId, id }));
const ensure = async (userId: string, id: string, origin?: string) =>
  await send({ method: "POST", origin }, (request) =>
    endpoints.projectCollectionResponse({ request, userId, id }),
  );
const saveReport = async (userId: string, id: string) =>
  await send({ method: "POST" }, (request) =>
    endpoints.saveReportResponse({ request, userId, id, tasks: taskReader }),
  );

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  await sql`truncate users cascade`;
  for (const [id, github] of [
    [owner, "9801"],
    [stranger, "9802"],
    [busy, "9803"],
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
  await rm(fileDir, { recursive: true, force: true });
});

describe("project documents", () => {
  it("has no collection until one is needed, then makes exactly one named after the project", async () => {
    const id = await newProject(owner, "Garden");
    expect(projectDocumentsSchema.parse((await documentsOf(owner, id)).json)).toEqual({
      collection: null,
      items: [],
    });
    const results = await Promise.all(Array.from({ length: 5 }, () => ensure(owner, id)));
    const ids = new Set(results.map(({ json }) => collectionSchema.parse(json).id));
    expect(results.map(({ status }) => status)).toEqual([200, 200, 200, 200, 200]);
    expect(ids.size).toBe(1);
    const shown = projectDocumentsSchema.parse((await documentsOf(owner, id)).json);
    expect(shown.collection?.name).toBe("Garden");
  });

  it("never takes over a collection the owner made by hand with the same name", async () => {
    const handMade = uuidv7();
    await withOwner(
      sql,
      owner,
      (tx) =>
        tx`insert into knowledge_collections (id, user_id, name) values (${handMade}, ${owner}, 'Kitchen')`,
    );
    const id = await newProject(owner, "Kitchen");
    const { id: collectionId, name } = collectionSchema.parse((await ensure(owner, id)).json);
    expect(collectionId).not.toBe(handMade);
    expect(name).toBe("Kitchen (project)");
  });

  it("saves the status report as a ready document once, and lists it in the project", async () => {
    const id = await newProject(owner, "Roof");
    const { status, json } = await saveReport(owner, id);
    expect(status).toBe(201);
    const { outcome, document } = ingestResultSchema.parse(json);
    const { status: documentStatus, title, id: documentId } = document;
    expect(outcome).toBe("created");
    expect(documentStatus).toBe("ready");
    expect(title).toMatch(/^Status report: Roof \(\d{4}-\d{2}-\d{2}\)$/);
    const { status: againStatus, json: againJson } = await saveReport(owner, id);
    expect(againStatus).toBe(200);
    expect(ingestResultSchema.parse(againJson).outcome).toBe("duplicate");
    const { collection, items } = projectDocumentsSchema.parse((await documentsOf(owner, id)).json);
    expect(items.map(({ id: itemId }) => itemId)).toEqual([documentId]);
    expect(items[0]?.collectionId).toBe(collection?.id);
  });

  it("spends the owner's knowledge collection budget, like the Knowledge screen does", async () => {
    const id = await newProject(busy, "Busy");
    const statuses: number[] = [];
    for (let call = 0; call < 31; call += 1) {
      statuses.push((await ensure(busy, id)).status);
    }
    expect(statuses.slice(0, 30).every((status) => status === 200)).toBe(true);
    expect(statuses[30]).toBe(429);
  });

  it("keeps another owner out, and refuses writes from another origin", async () => {
    const id = await newProject(owner, "Private");
    expect((await documentsOf(stranger, id)).status).toBe(404);
    expect((await ensure(stranger, id)).status).toBe(404);
    expect((await saveReport(stranger, id)).status).toBe(404);
    expect((await ensure(owner, id, "https://evil.example")).status).toBe(403);
    expect((await documentsOf(owner, "not-a-uuid")).status).toBe(404);
    const [row] = await withOwner(
      sql,
      owner,
      (tx) => tx`select count(*)::int as count from knowledge_collections where project_id = ${id}`,
    );
    expect(row?.count).toBe(0);
  });
});
