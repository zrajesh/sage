/** Accepts (optionally edited) or rejects one memory candidate. */
import { ownerOf } from "@/server/modules/access/endpoints";
import { decideCandidateResponse } from "@/server/modules/memory/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

export const POST = (request: Request, { params }: { params: Promise<{ id: string }> }) =>
  route(
    async () =>
      await decideCandidateResponse({
        request,
        userId: await ownerOf(request),
        id: (await params).id,
      }),
  )(request);
