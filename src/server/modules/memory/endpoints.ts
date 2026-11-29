/** Memory endpoints. Public: listMemoriesResponse, createMemoryResponse, deleteMemoryResponse. */
import { z } from "zod";
import { createMemoryBodySchema, decideCandidateBodySchema } from "@/contracts/memory";
import { getConfig } from "@/server/platform/config/config";
import { getDb } from "@/server/platform/db/client";
import { withOwner } from "@/server/platform/db/with-owner";
import { errors } from "@/server/platform/http/api-error";
import { assertSameOrigin } from "@/server/platform/http/origin";
import { decideCandidate } from "./lifecycle";
import { addMemory, listMemories, removeMemory, reviewQueue } from "./service";

export async function listMemoriesResponse(userId: string): Promise<Response> {
  const items = await withOwner(getDb(), userId, (tx) => listMemories(tx));
  return Response.json({ items });
}

export async function createMemoryResponse(input: {
  request: Request;
  userId: string;
}): Promise<Response> {
  const { request, userId } = input;
  assertSameOrigin(request, getConfig().appUrl);
  const { success, data } = createMemoryBodySchema.safeParse(
    await request.json().catch(() => undefined),
  );
  if (!success) {
    throw errors.invalidInput("The memory is empty or too long.");
  }
  const { content, memoryType } = data;
  const id = await withOwner(getDb(), userId, (tx) =>
    addMemory(tx, { userId, content, memoryType }),
  );
  return Response.json({ id }, { status: 201 });
}

export async function deleteMemoryResponse(input: {
  request: Request;
  userId: string;
  id: string;
}): Promise<Response> {
  const { request, userId, id } = input;
  assertSameOrigin(request, getConfig().appUrl);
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
  assertSameOrigin(request, getConfig().appUrl);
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
