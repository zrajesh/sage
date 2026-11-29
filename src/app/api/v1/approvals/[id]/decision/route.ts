/** Records the owner's decision on one approval request. */
import { ownerOf } from "@/server/modules/access/endpoints";
import { decideApprovalResponse } from "@/server/modules/approvals/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Params): Promise<Response> {
  const { id } = await params;
  return await route(async (incoming) => {
    const userId = await ownerOf(incoming);
    return await decideApprovalResponse({ request: incoming, userId, id });
  })(request);
}
