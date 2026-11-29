/** Lists the approvals waiting for the owner. */
import { ownerOf } from "@/server/modules/access/endpoints";
import { listApprovalsResponse } from "@/server/modules/approvals/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

export const GET = route(async (request) => await listApprovalsResponse(await ownerOf(request)));
