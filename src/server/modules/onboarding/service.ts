/**
 * Onboarding service (ONB-1 to ONB-3). Public: notesToProposals, finishOnboarding, isOnboarded.
 * Imported notes are outside content: the model sees them as delimited data, its output is only a
 * proposal, and nothing is saved until the owner confirms it in the review step.
 */
import { MAX_PROPOSALS, type Proposal } from "@/contracts/onboarding";
import type { ChatModel } from "@/server/modules/chat/runtime";
import { isSecret, requestExtraction } from "@/server/modules/memory/extraction";
import { proposeMemory } from "@/server/modules/memory/lifecycle";
import type { Tx } from "@/server/platform/db/tx";
import { errors } from "@/server/platform/http/api-error";

const CHUNK_CHARS = 5500;
const MAX_CHUNKS = 4;

function chunksOf(text: string): string[] {
  const chunks: string[] = [];
  for (let start = 0; start < text.length && chunks.length < MAX_CHUNKS; start += CHUNK_CHARS) {
    chunks.push(text.slice(start, start + CHUNK_CHARS));
  }
  return chunks;
}

/** Facts found in one note file. A model that is unavailable gives an empty list, never an error. */
export async function notesToProposals(
  model: ChatModel,
  input: { userId: string; fileName: string; text: string },
): Promise<Proposal[]> {
  const { userId, fileName, text } = input;
  const found: Proposal[] = [];
  for (const chunk of chunksOf(text)) {
    const items = await requestExtraction(model, {
      userId,
      text: chunk,
      origin: "outside",
      known: [],
    });
    for (const { content, memoryType } of items ?? []) {
      if (!isSecret(content)) {
        found.push({ content, memoryType, source: fileName.slice(0, 200) });
      }
    }
  }
  return found.slice(0, MAX_PROPOSALS);
}

export async function isOnboarded(tx: Tx): Promise<boolean> {
  const rows = await tx<{ done: boolean }[]>`
    select coalesce((settings ->> 'onboarded')::boolean, false) as done from user_settings`;
  return rows[0]?.done === true;
}

/** Saves what the owner confirmed as owner-stated memories and marks setup complete. */
export async function finishOnboarding(
  tx: Tx,
  input: {
    userId: string;
    displayName: string;
    timeZone: string;
    memories: Pick<Proposal, "content" | "memoryType">[];
  },
): Promise<{ saved: number }> {
  const { userId, displayName, timeZone, memories } = input;
  try {
    new Intl.DateTimeFormat("en", { timeZone });
  } catch {
    throw errors.invalidInput("That time zone is not recognised.");
  }
  await tx`
    insert into user_profiles (user_id, display_name, time_zone)
    values (${userId}, ${displayName}, ${timeZone})
    on conflict (user_id) do update
      set display_name = ${displayName}, time_zone = ${timeZone}, updated_at = now()`;
  await tx`
    insert into user_settings (user_id, settings) values (${userId}, '{"onboarded": true}'::jsonb)
    on conflict (user_id) do update
      set settings = user_settings.settings || '{"onboarded": true}'::jsonb, updated_at = now()`;
  let saved = 0;
  for (const { content, memoryType } of memories) {
    const { outcome } = await proposeMemory(tx, {
      userId,
      content,
      memoryType,
      trust: "owner_stated",
    });
    saved += outcome === "duplicate" ? 0 : 1;
  }
  return { saved };
}
