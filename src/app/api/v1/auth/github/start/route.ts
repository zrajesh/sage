/** Starts GitHub sign-in: sets the state cookie and redirects to the authorisation page. */
import { startGithub } from "@/server/modules/access/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

export const GET = route((request) => startGithub(request));
