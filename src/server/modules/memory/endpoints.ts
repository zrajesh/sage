/** Memory endpoints. Public: listMemoriesResponse, createMemoryResponse, deleteMemoryResponse. */
import { z } from "zod";
import {
  createMemoryBodySchema,
  decideCandidateBodySchema,
  editMemoryBodySchema,
  MEMORY_TYPE_VALUES,
} from "@/contracts/memory";
import { getConfig } from "@/server/platform/config/config";
import { getDb } from "@/server/platform/db/client";
import { withOwner } from "@/server/platform/db/with-owner";
import { errors } from "@/server/platform/http/api-error";
import { assertSameOrigin } from "@/server/platform/http/origin";
import { enforceRateLimit } from "@/server/platform/http/rate-limit";
import { decideCandidate } from "./lifecycle";
import { correctMemory, expireMemory, exploreMemories, memoryWithHistory } from "./explorer";
import { addMemory, removeMemory, reviewQueue } from "./service";

const TRUSTS = ["owner_stated", "observed", "inferred"] as const;
const STATUSES = ["active", "expired"] as const;
const MAX_QUERY = 100;

function memoryFilter(url: URL): Parameters<typeof exploreMemories>[1] {
  const { searchParams } = url;
  const type = searchParams.get("type");
  const trust = searchParams.get("trust");
  const status = STATUSES.find((value) => value === searchParams.get("status"));
  const text = searchParams.get("q")?.trim().slice(0, MAX_QUERY);
  const filter: Parameters<typeof exploreMemories>[1] = status === undefined ? {} : { status };
  if (MEMORY_TYPE_VALUES.some((value) => value === type) && type !== null) filter.memoryType = type;
  if (TRUSTS.some((value) => value === trust) && trust !== null) filter.trust = trust;
  if (text !== undefined && text !== "") filter.text = text;
  const { success, data: projectId } = z.uuid().safeParse(searchParams.get("project"));
  if (success) filter.projectId = projectId;
  return filter;
}

/** Same-origin check plus a per-owner limit on memory writes (security section 7). */
async function guardWrite(request: Request, userId: string): Promise<void> {
  assertSameOrigin(request, getConfig().appUrl);
  await enforceRateLimit(getDb(), {
    bucket: `memory:write:${userId}`,
    limit: 120,
    windowSeconds: 600,
  });
}

export async function listMemoriesResponse(input: {
  request: Request;
  userId: string;
}): Promise<Response> {
  const { request, userId } = input;
  const filter = memoryFilter(new URL(request.url));
  const items = await withOwner(getDb(), userId, (tx) => exploreMemories(tx, filter));
  return Response.json({ items });
}

export async function memoryHistoryResponse(input: {
  userId: string;
  id: string;
}): Promise<Response> {
  const { userId, id } = input;
  if (!z.uuid().safeParse(id).success) {
    throw errors.notFound();
  }
  return Response.json(await withOwner(getDb(), userId, (tx) => memoryWithHistory(tx, id)));
}

export async function editMemoryResponse(input: {
  request: Request;
  userId: string;
  id: string;
}): Promise<Response> {
  const { request, userId, id } = input;
  await guardWrite(request, userId);
  if (!z.uuid().safeParse(id).success) {
    throw errors.notFound();
  }
  const { success, data } = editMemoryBodySchema.safeParse(
    await request.json().catch(() => undefined),
  );
  if (!success) {
    throw errors.invalidInput("The memory is empty or too long.");
  }
  const { content } = data;
  const newId = await withOwner(getDb(), userId, (tx) =>
    correctMemory(tx, { userId, id, content }),
  );
  return Response.json({ id: newId });
}

export async function expireMemoryResponse(input: {
  request: Request;
  userId: string;
  id: string;
}): Promise<Response> {
  const { request, userId, id } = input;
  await guardWrite(request, userId);
  if (!z.uuid().safeParse(id).success) {
    throw errors.notFound();
  }
  await withOwner(getDb(), userId, (tx) => expireMemory(tx, id));
  return Response.json({ status: "expired" });
}

export async function createMemoryResponse(input: {
  request: Request;
  userId: string;
}): Promise<Response> {
  const { request, userId } = input;
  await guardWrite(request, userId);
  const { success, data } = createMemoryBodySchema.safeParse(
    await request.json().catch(() => undefined),
  );
  if (!success) {
    throw errors.invalidInput("The memory is empty or too long, or its dates are out of order.");
  }
  const { content, memoryType, validFrom, validUntil } = data;
  const result = await withOwner(getDb(), userId, (tx) =>
    addMemory(tx, {
      ...{ userId, content, memoryType },
      validFrom: validFrom === undefined ? undefined : new Date(validFrom),
      validUntil: validUntil === undefined ? undefined : new Date(validUntil),
    }),
  );
  return Response.json(result, { status: result.outcome === "created" ? 201 : 200 });
}

export async function deleteMemoryResponse(input: {
  request: Request;
  userId: string;
  id: string;
}): Promise<Response> {
  const { request, userId, id } = input;
  await guardWrite(request, userId);
  if (!z.uuid().safeParse(id).success) {
    throw errors.notFound();
  }
  await withOwner(getDb(), userId, (tx) => removeMemory(tx, id));
  return Response.json({ status: "deleted" });
}

export async function listCandidatesResponse(userId: string): Promise<Response> {
  const items = await withOwner(getDb(), userId, (tx) => reviewQueue(tx));
  return Response.json({ items });
}

export async function decideCandidateResponse(input: {
  request: Request;
  userId: string;
  id: string;
}): Promise<Response> {
  const { request, userId, id } = input;
  await guardWrite(request, userId);
  if (!z.uuid().safeParse(id).success) {
    throw errors.notFound();
  }
  const { success, data } = decideCandidateBodySchema.safeParse(
    await request.json().catch(() => undefined),
  );
  if (!success) {
    throw errors.invalidInput("Choose accept or reject.");
  }
  await withOwner(getDb(), userId, (tx) => decideCandidate(tx, { id, ...data }));
  return Response.json({ status: data.decision === "accept" ? "accepted" : "rejected" });
}
