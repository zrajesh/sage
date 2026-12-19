/**
 * Engineering endpoints (ENG, ADR-070). One request answers one task about a chosen repository with
 * one model call in the interactive lane. Same origin only, with a per-owner limit because each
 * task spends model quota. Public: engineeringResponse.
 */
import { engineeringInputSchema, type EngineeringResult } from "@/contracts/engineering";
import { githubDepsFor } from "@/server/modules/github/deps";
import { getConfig } from "@/server/platform/config/config";
import { getDb } from "@/server/platform/db/client";
import { errors } from "@/server/platform/http/api-error";
import { assertSameOrigin } from "@/server/platform/http/origin";
import { enforceRateLimit } from "@/server/platform/http/rate-limit";
import { getChatModel } from "@/server/platform/llm/chat-model";
import { answerEngineeringTask, type EngineeringTask } from "./service";
import { readJsonBody } from "@/server/platform/http/limited-form";

const TASK_LIMIT = 20;
const WINDOW_SECONDS = 3_600;

export async function engineeringResponse(input: {
  request: Request;
  userId: string;
}): Promise<Response> {
  const { request, userId } = input;
  assertSameOrigin(request, getConfig().appUrl);
  await enforceRateLimit(getDb(), {
    bucket: `engineering:${userId}`,
    limit: TASK_LIMIT,
    windowSeconds: WINDOW_SECONDS,
  });
  const body: unknown = await readJsonBody(request);
  const { success, data } = engineeringInputSchema.safeParse(body);
  if (!success) {
    throw errors.invalidInput("Choose a repository, a task and, for a pull request, its number.");
  }
  const { repository, ...rest } = data;
  const task: EngineeringTask = rest;
  const deps = {
    github: githubDepsFor(userId),
    model: getChatModel(),
    lane: "interactive" as const,
  };
  const outcome = await answerEngineeringTask(deps, { repository, task });
  const { status } = outcome;
  const result: EngineeringResult =
    status === "waiting" ? { status, resetAt: outcome.resetAt.toISOString() } : outcome;
  return Response.json(result);
}
