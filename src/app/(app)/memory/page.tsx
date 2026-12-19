/**
 * Memory screen. The active memories (the first view without filters) and the review count are
 * loaded on the server (ADR-146).
 */
import { candidateItems, memoryItems } from "@/features/memory/api";
import { MemoryScreen } from "@/features/memory/memory-screen";
import { requirePageSession } from "@/server/modules/access/page-guard";
import { listCandidatesResponse, listMemoriesResponse } from "@/server/modules/memory/endpoints";
import { initialData, pageRequest } from "@/server/platform/http/initial-data";

export default async function MemoryPage() {
  const userId = await requirePageSession();
  const [memories, candidates] = await Promise.all([
    initialData(
      () =>
        listMemoriesResponse({ request: pageRequest("/api/v1/memories?status=active"), userId }),
      memoryItems,
    ),
    initialData(() => listCandidatesResponse(userId), candidateItems),
  ]);
  return <MemoryScreen initial={{ memories, waiting: candidates?.length }} />;
}
