/** The status report for one project. */
import { ownerOf } from "@/server/modules/access/endpoints";
import { statusReportResponse } from "@/server/modules/projects/endpoints";
import { projectTaskReader } from "@/server/modules/tasks/service";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export const GET = (request: Request, { params }: Context) =>
  route(
    async () =>
      await statusReportResponse({
        userId: await ownerOf(request),
        id: (await params).id,
        tasks: projectTaskReader,
      }),
  )(request);
