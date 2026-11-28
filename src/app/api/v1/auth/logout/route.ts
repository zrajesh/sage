/** Signs out: revokes the current session on the server and clears the cookie. */
import { signOutResponse } from "@/server/modules/access/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

export const POST = route((request) => signOutResponse(request));
