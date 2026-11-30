/** Onboarding API calls from the browser, with validated responses. */
import { proposalListSchema, type OnboardingAnswers, type Proposal } from "@/contracts/onboarding";
import { apiFetch } from "@/features/shell/api-fetch";

const JSON_HEADERS = { "content-type": "application/json" };

async function readProposals(response: Response | undefined): Promise<Proposal[] | undefined> {
  if (response?.ok !== true) return undefined;
  const { success, data } = proposalListSchema.safeParse(
    await response.json().catch(() => undefined),
  );
  return success ? data.items : undefined;
}

export async function fetchAnswerProposals(
  answers: OnboardingAnswers,
): Promise<Proposal[] | undefined> {
  const response = await apiFetch("/api/v1/onboarding/proposals", {
    method: "POST",
    headers: JSON_HEADERS,
    body: JSON.stringify(answers),
  }).catch(() => undefined);
  return await readProposals(response);
}

export type NoteOutcome = { items: Proposal[] } | { error: string };

export async function importNote(file: File): Promise<NoteOutcome> {
  const body = new FormData();
  body.set("file", file);
  const response = await apiFetch("/api/v1/onboarding/notes", { method: "POST", body }).catch(
    () => undefined,
  );
  const items = await readProposals(response);
  if (items !== undefined) return { items };
  return { error: "This file could not be read." };
}

export async function finishSetup(input: {
  displayName: string;
  timeZone: string;
  memories: Pick<Proposal, "content" | "memoryType" | "project">[];
}): Promise<boolean> {
  const response = await apiFetch("/api/v1/onboarding/finish", {
    method: "POST",
    headers: JSON_HEADERS,
    body: JSON.stringify(input),
  }).catch(() => undefined);
  return response?.ok === true;
}
