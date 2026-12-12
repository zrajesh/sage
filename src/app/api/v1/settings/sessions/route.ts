/** The owner's active sessions, the current one marked. */
import { listSessionsResponse } from "@/server/modules/access/sessions-endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

export const GET = route((request) => listSessionsResponse(request));
