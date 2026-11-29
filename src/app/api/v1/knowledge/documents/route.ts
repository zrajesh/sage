/** Knowledge documents: list and upload. */
import { ownerOf } from "@/server/modules/access/endpoints";
import {
  listDocumentsResponse,
  uploadDocumentResponse,
} from "@/server/modules/knowledge/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

export const GET = route(
  async (request) => await listDocumentsResponse({ request, userId: await ownerOf(request) }),
);

export const POST = route(
  async (request) => await uploadDocumentResponse({ request, userId: await ownerOf(request) }),
);
