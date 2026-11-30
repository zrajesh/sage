/** Saves the project's current status report to its documents. */
import { ownerOf } from "@/server/modules/access/endpoints";
import { saveReportResponse } from "@/server/modules/projects/endpoints";
import { projectTaskReader } from "@/server/modules/tasks/service";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export const POST = (request: Request, { params }: Context) =>
  route(
    async () =>
      await saveReportResponse({
        request,
        userId: await ownerOf(request),
        id: (await params).id,
        tasks: projectTaskReader,
      }),
  )(request);
