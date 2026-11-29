/**
 * Memory pipeline runner (MEM-2). Responsibility: run extraction after a conversation turn or an
 * outside document, off the reply path. Public: extractInBackground(input).
 * A failure never touches the conversation: it is logged by name only and the turn stays as it is.
 */
import { getChatModel } from "@/server/platform/llm/chat-model";
import { getDb } from "@/server/platform/db/client";
import { withOwner } from "@/server/platform/db/with-owner";
import { log } from "@/server/platform/http/logger";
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
};

export async function runExtraction(input: PipelineInput): Promise<number> {
  const { userId, text, origin, source } = input;
  const db = getDb();
  const known = await withOwner(db, userId, (tx) => knownMemories(tx));
  const items = await requestExtraction(getChatModel(), { userId, text, origin, known });
  if (items === undefined || items.length === 0) {
    return 0;
  }
  const outcomes = await withOwner(db, userId, (tx) =>
    saveExtracted(tx, { userId, text, origin, known, items, source }),
  );
  return outcomes.length;
}

/** Starts extraction without waiting for it. */
export function extractInBackground(input: PipelineInput): void {
  void runExtraction(input).catch((error: unknown) => {
    log("error", "memory.extraction_failed", {
      causeName: error instanceof Error ? error.name : typeof error,
    });
  });
}
