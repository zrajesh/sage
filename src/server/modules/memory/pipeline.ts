/**
 * Memory pipeline runner (MEM-2). Responsibility: run extraction after a conversation turn, an
 * outside document or outside events (mail and calendar items), off the reply path. Public: runExtraction(input), called by the
 * memory extraction workflow (src/workflows/memory-extraction.ts), which retries it on failure.
 */
import { getChatModel } from "@/server/platform/llm/chat-model";
import { getDb } from "@/server/platform/db/client";
import { withOwner } from "@/server/platform/db/with-owner";
import { knownMemories, requestExtraction, saveExtracted } from "./extraction";

export type PipelineInput = {
  userId: string;
  text: string;
  origin: "owner" | "outside";
  source?: {
    conversationId?: string | undefined;
    messageId?: string | undefined;
    referenceId?: string | undefined;
  };
  sourceKind?: "event" | undefined;
};

export async function runExtraction(input: PipelineInput): Promise<number> {
  const { userId, text, origin, source, sourceKind } = input;
  const db = getDb();
  const known = await withOwner(db, userId, (tx) => knownMemories(tx));
  const items = await requestExtraction(getChatModel(), { userId, text, origin, known });
  if (items === undefined || items.length === 0) {
    return 0;
  }
  const outcomes = await withOwner(db, userId, (tx) =>
    saveExtracted(tx, { userId, text, origin, known, items, source, sourceKind }),
  );
  return outcomes.length;
}
