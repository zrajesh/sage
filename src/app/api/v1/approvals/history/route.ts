/** Lists every approval request, newest first, for the Activity screen's Approvals tab. */
import { ownerOf } from "@/server/modules/access/endpoints";
import { approvalHistoryResponse } from "@/server/modules/approvals/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

export const GET = route(
  async (request) => await approvalHistoryResponse({ request, userId: await ownerOf(request) }),
);
