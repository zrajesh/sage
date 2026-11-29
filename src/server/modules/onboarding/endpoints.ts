/** Onboarding endpoints. Public: proposalsResponse, notesResponse, finishResponse. */
import { readLimitedForm } from "@/server/platform/http/limited-form";
import { finishBodySchema, MAX_NOTE_BYTES, onboardingAnswersSchema } from "@/contracts/onboarding";
import { getChatModel } from "@/server/platform/llm/chat-model";
import { getConfig } from "@/server/platform/config/config";
import { getDb } from "@/server/platform/db/client";
import { withOwner } from "@/server/platform/db/with-owner";
import { errors } from "@/server/platform/http/api-error";
import { assertSameOrigin } from "@/server/platform/http/origin";
import { enforceRateLimit } from "@/server/platform/http/rate-limit";
import { readNoteText } from "./note-text";
import { answersToProposals } from "./proposals";
import { finishOnboarding, notesToProposals } from "./service";

type Input = { request: Request; userId: string };

export async function proposalsResponse({ request, userId }: Input): Promise<Response> {
  assertSameOrigin(request, getConfig().appUrl);
  await enforceRateLimit(getDb(), {
    bucket: `onboarding:proposals:${userId}`,
    limit: 20,
    windowSeconds: 600,
  });
  const { success, data } = onboardingAnswersSchema.safeParse(
    await request.json().catch(() => undefined),
  );
  if (!success) {
    throw errors.invalidInput("Some answers are missing or too long.");
  }
  return Response.json({ items: answersToProposals(data) });
}

export async function notesResponse({ request, userId }: Input): Promise<Response> {
  assertSameOrigin(request, getConfig().appUrl);
  await enforceRateLimit(getDb(), {
    bucket: `onboarding:notes:${userId}`,
    limit: 20,
    windowSeconds: 600,
  });
  const form = await readLimitedForm(request, MAX_NOTE_BYTES + 10_000).catch(() => {
    throw errors.invalidInput("That file is empty or larger than 2 MB.");
  });
  const file = form?.get("file");
  if (!(file instanceof File)) {
    throw errors.invalidInput("Choose a file to import.");
  }
  const { name } = file;
  const text = await readNoteText({ name, bytes: new Uint8Array(await file.arrayBuffer()) });
  const items = await notesToProposals(getChatModel(), { userId, fileName: name, text });
  return Response.json({ items });
}

export async function finishResponse({ request, userId }: Input): Promise<Response> {
  assertSameOrigin(request, getConfig().appUrl);
  await enforceRateLimit(getDb(), {
    bucket: `onboarding:finish:${userId}`,
    limit: 10,
    windowSeconds: 600,
  });
  const { success, data } = finishBodySchema.safeParse(await request.json().catch(() => undefined));
  if (!success) {
    throw errors.invalidInput("Some memories are empty or too long.");
  }
  const { displayName, timeZone, memories } = data;
  const result = await withOwner(getDb(), userId, (tx) =>
    finishOnboarding(tx, { userId, displayName, timeZone, memories }),
  );
  return Response.json(result);
}
