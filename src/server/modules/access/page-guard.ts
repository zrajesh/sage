/**
 * Page-level session check for server-rendered routes. Responsibility: send visitors without a
 * valid session to the sign-in screen, and give the page the owner's id. Public: requirePageSession.
 */
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getConfig } from "@/server/platform/config/config";
import { getDb } from "@/server/platform/db/client";
import { requireSession } from "./web";

export async function requirePageSession(): Promise<string> {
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
  } catch {
    redirect("/sign-in");
  }
}
