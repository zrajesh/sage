/** Builds and downloads the owner's data export archive. */
import { exportDataResponse } from "@/server/modules/access/data-endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

export const POST = route((request) => exportDataResponse(request));
