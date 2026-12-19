/**
 * First data for a server-rendered screen (architecture 05, section 4: server components load
 * initial data). Responsibility: run the same endpoint function the API route runs, for the signed-in
 * owner, and validate its JSON body with the schema the interface uses for that route, so the first
 * paint shows exactly what the browser would have loaded. Any failure is logged and gives undefined:
 * the screen then loads in the browser and shows its own loading and error states.
 * Public: initialData, pageRequest.
 */
import type * as z from "zod/mini";
import { getConfig } from "@/server/platform/config/config";
import { causeOf } from "./handler";
import { log } from "./logger";

/** A GET request for an API path, as the endpoint functions read it (path and query only). */
export function pageRequest(path: string): Request {
  return new Request(new URL(path, getConfig().appUrl));
}

export async function initialData<T>(
  answer: () => Promise<Response>,
  schema: z.ZodMiniType<T>,
): Promise<T | undefined> {
  try {
    const response = await answer();
    const { ok, status } = response;
    if (!ok) {
      log("warn", "page.initial_data_refused", { status });
      return undefined;
    }
    const { success, data } = schema.safeParse(await response.json());
    if (!success) log("warn", "page.initial_data_invalid", {});
    return success ? data : undefined;
  } catch (error) {
    log("warn", "page.initial_data_failed", causeOf(error));
    return undefined;
  }
}
