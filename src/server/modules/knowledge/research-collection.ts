/**
 * The "Research reports" collection (design 04 section 11). Responsibility: file a finished research
 * report as an ordinary Markdown document, in the collection the owner chose or else in "Research
 * reports", made on first use. Public: RESEARCH_COLLECTION, saveResearchText.
 * Saving the same text again finds the same document (KB-2), so a repeated save after a crash or
 * retry is harmless.
 */
import type { IngestResult } from "@/contracts/knowledge";
import { withOwner } from "@/server/platform/db/with-owner";
import { ingest, type Owner } from "./ingest";
import * as repository from "./repository";

export const RESEARCH_COLLECTION = "Research reports";

async function researchCollection(owner: Owner): Promise<string> {
  const { deps, userId } = owner;
  return await withOwner(deps.db, userId, async (tx) => {
    const found = await repository.collectionIdByName(tx, RESEARCH_COLLECTION);
    if (found !== undefined) return found;
    const made = await repository.insertCollection(tx, { userId, name: RESEARCH_COLLECTION });
    if (made !== undefined) return made;
    // A concurrent save made it first: read the one that won.
    const winner = await repository.collectionIdByName(tx, RESEARCH_COLLECTION);
    if (winner === undefined) throw new Error("The research collection could not be made.");
    return winner;
  });
}

/** Files the report; a chosen collection that was deleted meanwhile falls back to the default. */
export async function saveResearchText(
  owner: Owner,
  input: { fileName: string; text: string; collectionId: string | null },
): Promise<IngestResult> {
  const { deps, userId } = owner;
  const { fileName, text, collectionId: chosen } = input;
  const isChosenKept =
    chosen !== null &&
    (await withOwner(deps.db, userId, (tx) => repository.collectionExists(tx, chosen)));
  const collectionId = isChosenKept ? chosen : await researchCollection(owner);
  return await ingest(owner, {
    incoming: {
      fileName,
      bytes: new TextEncoder().encode(text),
      declaredType: "text/markdown",
      source: "upload",
      sourceUrl: null,
      collectionId,
    },
  });
}
