/** Knowledge screen. All documents and the collections are loaded on the server (ADR-146). */
import { collectionItems, documentItems } from "@/features/knowledge/api";
import { KnowledgeScreen } from "@/features/knowledge/knowledge-screen";
import { requirePageSession } from "@/server/modules/access/page-guard";
import {
  listCollectionsResponse,
  listDocumentsResponse,
} from "@/server/modules/knowledge/endpoints";
import { initialData, pageRequest } from "@/server/platform/http/initial-data";

export default async function KnowledgePage() {
  const userId = await requirePageSession();
  const [documents, collections] = await Promise.all([
    initialData(
      () => listDocumentsResponse({ request: pageRequest("/api/v1/knowledge/documents"), userId }),
      documentItems,
    ),
    initialData(
      () =>
        listCollectionsResponse({ request: pageRequest("/api/v1/knowledge/collections"), userId }),
      collectionItems,
    ),
  ]);
  return <KnowledgeScreen initial={{ documents, collections }} />;
}
