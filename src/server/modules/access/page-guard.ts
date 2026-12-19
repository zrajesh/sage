/**
 * Page-level session check for server-rendered routes. Responsibility: send visitors without a
 * valid session to the sign-in screen, and give the page the owner's id. Any other failure (the
 * database is unreachable) is logged with a reference and goes to the error page instead, so the
 * owner is not told to sign in again when nothing is wrong with the session (design 04, section
 * 23); its "Try again" returns to the page that failed. The check runs once per request: the
 * layout and the page share its answer (React cache). Public: requirePageSession.
 */
import { randomUUID } from "node:crypto";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { getConfig } from "@/server/platform/config/config";
import { getDb } from "@/server/platform/db/client";
import { ApiError, toApiError } from "@/server/platform/http/api-error";
import { causeOf } from "@/server/platform/http/handler";
import { log } from "@/server/platform/http/logger";
import { PAGE_PATH_HEADER, safeReturnPath } from "@/server/platform/http/page-path";
import { requireSession } from "./web";

async function checkPageSession(): Promise<string> {
  const config = getConfig();
  const jar = await cookies();
  const cookie = jar
    .getAll()
    .map(({ name, value }) => `${name}=${value}`)
    .join("; ");
  const request = new Request(config.appUrl, { headers: { cookie } });
  try {
    const { userId } = await requireSession({ sql: getDb(), config, request, now: new Date() });
    return userId;
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      redirect("/sign-in");
    }
    const reference = randomUUID();
    const { status, code } = toApiError(error);
    log("error", "page.failed", { requestId: reference, status, code, ...causeOf(error) });
    const from = safeReturnPath((await headers()).get(PAGE_PATH_HEADER));
    redirect(`/error?${new URLSearchParams({ ref: reference, from }).toString()}`);
  }
}

export const requirePageSession = cache(checkPageSession);
