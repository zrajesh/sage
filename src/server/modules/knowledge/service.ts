/**
 * Knowledge module's surface for other modules (the lint rule allows only this file to be imported
 * from outside). Public: documentLabel, and the chat citation functions from citations.ts:
 * knowledgeSources, knowledgeRules, knowledgeData, resolveCitations, citationsIn, type KnowledgeSource.
 */
import type { Tx } from "@/server/platform/db/tx";
import { findDocument } from "./repository";

export {
  citationsIn,
  knowledgeData,
  knowledgeRules,
  knowledgeSources,
  resolveCitations,
  type KnowledgeSource,
} from "./citations";

/** The id and title of one of the owner's documents, for links from other screens. */
export async function documentLabel(
  tx: Tx,
  id: string,
): Promise<{ id: string; title: string } | undefined> {
  const found = await findDocument(tx, id);
  return found === undefined ? undefined : { id, title: found.title };
}
