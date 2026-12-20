/** Downloads the newest daily backup, still sealed with the backup key (ADR-151). */
import { downloadBackupResponse } from "@/server/modules/access/data-endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

export const POST = route((request) => downloadBackupResponse(request));
