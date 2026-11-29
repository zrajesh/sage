/** Activity API calls from the browser, with validated responses. */
import { runPageSchema } from "@/contracts/activity";
import { apiFetch } from "@/features/shell/api-fetch";

export type RunPage = ReturnType<typeof runPageSchema.parse>;

export async function fetchRuns(input: {
  isErrorsOnly: boolean;
  cursor: string | null;
}): Promise<RunPage | undefined> {
  const { isErrorsOnly, cursor } = input;
  const params = new URLSearchParams({ limit: "25" });
  if (isErrorsOnly) params.set("filter", "errors");
  if (cursor !== null) params.set("cursor", cursor);
  const response = await apiFetch(`/api/v1/activity?${params.toString()}`, {
    cache: "no-store",
  }).catch(() => undefined);
  if (response?.ok !== true) return undefined;
  const { success, data } = runPageSchema.safeParse(await response.json().catch(() => undefined));
  return success ? data : undefined;
}
