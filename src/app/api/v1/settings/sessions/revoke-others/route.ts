/** Signs out every session of the owner except this one. */
import { revokeOtherSessionsResponse } from "@/server/modules/access/sessions-endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

export const POST = route((request) => revokeOtherSessionsResponse(request));
