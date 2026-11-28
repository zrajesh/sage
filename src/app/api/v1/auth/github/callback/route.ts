/** Finishes GitHub sign-in: checks state, exchanges the code, creates the session, goes home. */
import { completeGithub } from "@/server/modules/access/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

export const GET = route((request) => completeGithub(request));
