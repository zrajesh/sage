/** Automation API calls from the browser, with validated responses. */
import * as z from "zod/mini";
import {
  automationDetailSchema,
  automationListSchema,
  automationRunListSchema,
  type AutomationDetail,
  type AutomationRunItem,
  type AutomationSummary,
  type CreateAutomationBody,
  type UpdateAutomationBody,
} from "@/contracts/automations";
import { apiFetch } from "@/features/shell/api-fetch";
import { loadJson, type LoadResult } from "@/features/shell/load-result";

const BASE = "/api/v1/automations";
const urlOf = (id: string, rest = "") => `${BASE}/${encodeURIComponent(id)}${rest}`;

const listItems = z.pipe(
  automationListSchema,
  z.transform(({ items }) => items),
);
const runItems = z.pipe(
  automationRunListSchema,
  z.transform(({ items }) => items),
);

export async function fetchAutomations(): Promise<LoadResult<AutomationSummary[]>> {
  return await loadJson(BASE, listItems);
}

export async function fetchAutomation(id: string): Promise<LoadResult<AutomationDetail>> {
  return await loadJson(urlOf(id), automationDetailSchema);
}

export async function fetchAutomationRuns(id: string): Promise<LoadResult<AutomationRunItem[]>> {
  return await loadJson(urlOf(id, "/runs"), runItems);
}

/** The outcome of a write: an id or a preview, or a plain reason it failed. */
export type WriteResult = { kind: "saved"; value: string } | { kind: "failed"; message: string };

const UNREACHABLE: WriteResult = {
  kind: "failed",
  message: "Sage could not be reached. Try again.",
};

async function send(
  url: string,
  init: { method: "POST" | "PATCH" | "DELETE"; body?: unknown; isCreate?: boolean },
): Promise<{ ok: boolean; body: unknown } | undefined> {
  const { method, body, isCreate = false } = init;
  const headers: Record<string, string> = {};
  if (body !== undefined) headers["content-type"] = "application/json";
  if (isCreate) headers["idempotency-key"] = crypto.randomUUID();
  const response = await apiFetch(url, {
    method,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  }).catch(() => undefined);
  if (response === undefined) return undefined;
  return { ok: response.ok, body: await response.json().catch(() => undefined) };
}

const fieldsSchema = z.record(z.string(), z.unknown());

function fieldOf(body: unknown, field: string): string {
  const { success, data } = fieldsSchema.safeParse(body);
  const value = success ? data[field] : undefined;
  return typeof value === "string" ? value : "";
}

/** Refusals whose own words tell the owner what to do (ADR-119); others get the action's message. */
const OWN_WORDS = new Set(["permission_required"]);
const errorSchema = z.object({ error: z.object({ code: z.string(), message: z.string() }) });

function reasonOf(body: unknown, failure: string): string {
  const { success, data } = errorSchema.safeParse(body);
  if (!success) return failure;
  const { code, message } = data.error;
  return OWN_WORDS.has(code) ? message : failure;
}

async function write(
  url: string,
  init: Parameters<typeof send>[1] & { field?: string; failure: string },
): Promise<WriteResult> {
  const { field = "id", failure, ...request } = init;
  const answer = await send(url, request);
  if (answer === undefined) return UNREACHABLE;
  const { ok, body } = answer;
  if (ok) return { kind: "saved", value: fieldOf(body, field) };
  return { kind: "failed", message: reasonOf(body, failure) };
}

const SAVE_FAILED = "Could not save. Check the fields and try again.";

export async function createAutomation(body: CreateAutomationBody): Promise<WriteResult> {
  return await write(BASE, { method: "POST", body, isCreate: true, failure: SAVE_FAILED });
}

export async function updateAutomation(
  id: string,
  body: UpdateAutomationBody,
): Promise<WriteResult> {
  return await write(urlOf(id), { method: "PATCH", body, field: "status", failure: SAVE_FAILED });
}

export async function setAutomationStatus(
  id: string,
  status: "active" | "paused",
): Promise<WriteResult> {
  const failure = status === "active" ? "Could not turn it on." : "Could not pause it.";
  return await write(urlOf(id, "/status"), {
    method: "POST",
    body: { status },
    field: "status",
    failure,
  });
}

export async function deleteAutomation(id: string): Promise<WriteResult> {
  return await write(urlOf(id), {
    method: "DELETE",
    field: "status",
    failure: "Could not delete.",
  });
}

/** Records a test run and answers with what the action would do. */
export async function testRunAutomation(id: string): Promise<WriteResult> {
  return await write(urlOf(id, "/test-run"), {
    method: "POST",
    field: "preview",
    failure: "The test run could not start.",
  });
}

/** Runs the action for real now (Run now, Retry); answers with the run's status. */
export async function runAutomationNow(id: string): Promise<WriteResult> {
  return await write(urlOf(id, "/run"), {
    method: "POST",
    isCreate: true,
    field: "status",
    failure: "The run could not start. Try again.",
  });
}
