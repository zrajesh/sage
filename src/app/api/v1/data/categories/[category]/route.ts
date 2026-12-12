/** Permanently deletes every record in one data category. */
import { deleteCategoryResponse } from "@/server/modules/access/data-endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ category: string }> };

export const DELETE = (request: Request, { params }: Context) =>
  route(async () => await deleteCategoryResponse({ request, category: (await params).category }))(
    request,
  );
