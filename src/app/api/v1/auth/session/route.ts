/** Reports whether the request carries a valid session. Returns no personal data. */
import { sessionStatus } from "@/server/modules/access/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

export const GET = route((request) => sessionStatus(request));
