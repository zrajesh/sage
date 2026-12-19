/**
 * Task endpoints (architecture 02, section 4: `/tasks`, comments, dependencies). The caller has
 * already resolved the owner. Creating a task or comment needs an Idempotency-Key, so a retried
 * request returns the first result instead of a second record (TSK acceptance). Public:
 * listTasksResponse, createTaskResponse, getTaskResponse, updateTaskResponse, deleteTaskResponse,
 * bulkTasksResponse, convertTaskResponse, addDependencyResponse, removeDependencyResponse,
 * addCommentResponse.
 */
import type * as z from "zod/mini";
import {
  bulkTaskBodySchema,
  commentBodySchema,
  convertTaskBodySchema,
  createTaskBodySchema,
  dependencyBodySchema,
  taskListQuerySchema,
  updateTaskBodySchema,
} from "@/contracts/tasks";
import { getConfig } from "@/server/platform/config/config";
import { getDb } from "@/server/platform/db/client";
import type { Tx } from "@/server/platform/db/tx";
import { withOwner } from "@/server/platform/db/with-owner";
import {
  beginIdempotent,
  completeIdempotent,
  hashRequest,
  requireIdempotencyKey,
} from "@/server/platform/http/idempotency";
import { assertSameOrigin } from "@/server/platform/http/origin";
import { enforceRateLimit } from "@/server/platform/http/rate-limit";
import { applyBulkChange } from "./bulk";
import { convertToMilestone } from "./convert";
import { addComment, addDependency, removeDependency } from "./links";
import {
  createTask,
  getTaskDetail,
  listTaskItems,
  removeTask,
  updateTaskFields,
  validId,
} from "./service";
import { readJsonBody } from "@/server/platform/http/limited-form";

type Owner = { request: Request; userId: string };
type OnTask = Owner & { id: string };

async function jsonBody(request: Request): Promise<unknown> {
  return await readJsonBody(request);
}

/** Same-origin check plus a per-owner limit on task writes (security section 7). */
async function guardWrite(request: Request, userId: string): Promise<void> {
  assertSameOrigin(request, getConfig().appUrl);
  await enforceRateLimit(getDb(), {
    bucket: `tasks:write:${userId}`,
    limit: 600,
    windowSeconds: 600,
  });
}

/** Parses the body and runs `work` once per Idempotency-Key; a repeat replays the stored answer. */
async function createOnce<S extends z.ZodMiniType>(
  owner: Owner,
  input: { schema: S; scope: string; work: (tx: Tx, body: z.output<S>) => Promise<string> },
): Promise<Response> {
  const { request, userId } = owner;
  const { schema, scope, work } = input;
  await guardWrite(request, userId);
  const key = requireIdempotencyKey(request);
  const raw = await jsonBody(request);
  const body = schema.parse(raw);
  const requestHash = hashRequest([scope, JSON.stringify(raw ?? null)]);
  return await withOwner(getDb(), userId, async (tx) => {
    const start = await beginIdempotent(tx, { userId, key, requestHash });
    if (start.kind === "replay") {
      const { statusCode, response } = start;
      return Response.json(response, { status: statusCode });
    }
    const response = { id: await work(tx, body) };
    await completeIdempotent(tx, { userId, key, requestHash, statusCode: 201, response });
    return Response.json(response, { status: 201 });
  });
}

export async function listTasksResponse(input: Owner): Promise<Response> {
  const { request, userId } = input;
  const { searchParams } = new URL(request.url);
  const query = taskListQuerySchema.parse({
    view: searchParams.get("view") ?? undefined,
    projectId: searchParams.get("projectId") ?? undefined,
    priority: searchParams.get("priority") ?? undefined,
    search: searchParams.get("search") ?? undefined,
  });
  return Response.json(await withOwner(getDb(), userId, (tx) => listTaskItems(tx, query)));
}

export async function createTaskResponse(input: Owner): Promise<Response> {
  const { userId } = input;
  return await createOnce(input, {
    schema: createTaskBodySchema,
    scope: "tasks.create",
    work: (tx, body) => createTask(tx, { userId, body }),
  });
}

export async function getTaskResponse(input: { userId: string; id: string }): Promise<Response> {
  const { userId, id } = input;
  return Response.json(await withOwner(getDb(), userId, (tx) => getTaskDetail(tx, validId(id))));
}

export async function updateTaskResponse(input: OnTask): Promise<Response> {
  const { request, userId, id } = input;
  await guardWrite(request, userId);
  const body = updateTaskBodySchema.parse(await jsonBody(request));
  const version = await withOwner(getDb(), userId, (tx) =>
    updateTaskFields(tx, { userId, id: validId(id), body }),
  );
  return Response.json({ status: "updated", version });
}

export async function deleteTaskResponse(input: OnTask): Promise<Response> {
  const { request, userId, id } = input;
  await guardWrite(request, userId);
  await withOwner(getDb(), userId, (tx) => removeTask(tx, validId(id)));
  return Response.json({ status: "deleted" });
}

/**
 * One change to many tasks, all or nothing. Setting a value twice gives the same result and a
 * repeated delete skips tasks already gone, so it needs no Idempotency-Key (ADR-033).
 */
export async function bulkTasksResponse(input: Owner): Promise<Response> {
  const { request, userId } = input;
  await guardWrite(request, userId);
  const body = bulkTaskBodySchema.parse(await jsonBody(request));
  const count = await withOwner(getDb(), userId, (tx) => applyBulkChange(tx, { userId, body }));
  return Response.json({ count });
}

/** The task's version makes a repeated request a 409 instead of a second milestone (ADR-034). */
export async function convertTaskResponse(input: OnTask): Promise<Response> {
  const { request, userId, id } = input;
  await guardWrite(request, userId);
  const body = convertTaskBodySchema.parse(await jsonBody(request));
  const now = new Date();
  const result = await withOwner(getDb(), userId, (tx) =>
    convertToMilestone(tx, { userId, id: validId(id), body, now }),
  );
  return Response.json(result, { status: 201 });
}

/** Repeating it changes nothing, so it needs no Idempotency-Key. */
export async function addDependencyResponse(input: OnTask): Promise<Response> {
  const { request, userId, id } = input;
  await guardWrite(request, userId);
  const { dependsOnId } = dependencyBodySchema.parse(await jsonBody(request));
  const status = await withOwner(getDb(), userId, (tx) =>
    addDependency(tx, { userId, taskId: validId(id), dependsOnId }),
  );
  return Response.json({ status }, { status: status === "added" ? 201 : 200 });
}

export async function removeDependencyResponse(
  input: OnTask & { dependsOnId: string },
): Promise<Response> {
  const { request, userId, id, dependsOnId } = input;
  await guardWrite(request, userId);
  await withOwner(getDb(), userId, (tx) =>
    removeDependency(tx, { userId, taskId: validId(id), dependsOnId: validId(dependsOnId) }),
  );
  return Response.json({ status: "deleted" });
}

export async function addCommentResponse(input: OnTask): Promise<Response> {
  const { userId, id } = input;
  return await createOnce(input, {
    schema: commentBodySchema,
    scope: `tasks.${id}.comments.create`,
    work: (tx, { body }) => addComment(tx, { userId, taskId: validId(id), body }),
  });
}
