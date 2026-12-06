/**
 * Suggestion endpoints (PRO-1, PRO-2; architecture 02 `/suggestions`): the owner's open
 * suggestions, most urgent first. Public: listSuggestionsResponse.
 */
import { getDb } from "@/server/platform/db/client";
import { withOwner } from "@/server/platform/db/with-owner";
import { listOpenSuggestions } from "./service";

export async function listSuggestionsResponse(input: { userId: string }): Promise<Response> {
  const { userId } = input;
  const items = await withOwner(getDb(), userId, listOpenSuggestions);
  return Response.json({ items });
}
