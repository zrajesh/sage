/** One research run: its progress, or its report when done. */
import { ownerOf } from "@/server/modules/access/endpoints";
import { getResearchResponse } from "@/server/modules/research/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export const GET = (request: Request, { params }: Context) =>
  route(
    async () =>
      await getResearchResponse({ userId: await ownerOf(request), id: (await params).id }),
  )(request);
