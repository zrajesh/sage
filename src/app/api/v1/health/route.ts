/** Liveness probe. Returns no private data. */
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

export const GET = route(() => Response.json({ status: "ok" }));
