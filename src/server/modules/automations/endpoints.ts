/**
 * Automation endpoints (AUT-2 to AUT-4, AUT-6; architecture 02). Writes need the same origin and
 * share a per-owner limit; creating and Run now take an Idempotency-Key, so a repeated submit adds
 * one draft or one run.
 * Public: one `...Response` function per route.
 */
import {
  automationStatusBodySchema,
  createAutomationBodySchema,
  updateAutomationBodySchema,
  type AutomationTrigger,
} from "@/contracts/automations";
import * as z from "zod/mini";
import { getConfig } from "@/server/platform/config/config";
import { getDb } from "@/server/platform/db/client";
import { withOwner } from "@/server/platform/db/with-owner";
import {
  beginIdempotent,
  completeIdempotent,
  hashRequest,
  requireIdempotencyKey,
} from "@/server/platform/http/idempotency";
import { runWorkflowNow, type WorkflowHandler } from "@/server/modules/workflows/service";
import { kickDispatcher } from "@/workflows/dispatcher";
import { assertSameOrigin } from "@/server/platform/http/origin";
import { enforceRateLimit } from "@/server/platform/http/rate-limit";
import {
  createAutomation,
  deleteAutomation,
  followsMailById,
  followsMeetingsById,
  getAutomation,
  listAutomationRuns,
  listAutomations,
  runStatus,
  setAutomationStatus,
  startManualRun,
  testRunAutomation,
  updateAutomation,
  validAutomationId,
} from "./manage";
import { readMailArrivals } from "./mail-reader";
import { readMeetingStarts } from "./meeting-reader";
import { meetingWindow } from "./meeting-runs";
import { PLANNING_HORIZON_HOURS } from "./service";
import { isMeetingTrigger, type MeetingStarts } from "./meetings";
import { readJsonBody } from "@/server/platform/http/limited-form";

type Owner = { request: Request; userId: string };
type OneAutomation = Owner & { id: string };

/** The stored answer of a Run now request: the run it queued. */
const runIdSchema = z.object({ runId: z.uuid() });

async function jsonBody(request: Request): Promise<unknown> {
  return await readJsonBody(request);
}

async function guardWrite(request: Request, userId: string): Promise<void> {
  assertSameOrigin(request, getConfig().appUrl);
  await enforceRateLimit(getDb(), {
    bucket: `automations:write:${userId}`,
    limit: 120,
    windowSeconds: 600,
  });
}

export async function listAutomationsResponse(input: { userId: string }): Promise<Response> {
  const { userId } = input;
  const items = await withOwner(getDb(), userId, (tx) => listAutomations(tx));
  return Response.json({ items });
}

export async function createAutomationResponse(input: Owner): Promise<Response> {
  const { request, userId } = input;
  await guardWrite(request, userId);
  const key = requireIdempotencyKey(request);
  const raw = await jsonBody(request);
  const body = createAutomationBodySchema.parse(raw);
  const requestHash = hashRequest(["automations.create", JSON.stringify(raw ?? null)]);
  return await withOwner(getDb(), userId, async (tx) => {
    const start = await beginIdempotent(tx, { userId, key, requestHash });
    if (start.kind === "replay") {
      const { statusCode, response } = start;
      return Response.json(response, { status: statusCode });
    }
    const response = { id: await createAutomation(tx, { userId, body }) };
    await completeIdempotent(tx, { userId, key, requestHash, statusCode: 201, response });
    return Response.json(response, { status: 201 });
  });
}

const OUTLOOK_MS = 30 * 86_400_000;

/**
 * The calendar's meeting starts for an automation that follows meetings, read before its transaction
 * (ADR-115); undefined for any other automation. `alsoNew` is a trigger about to be saved.
 */
async function meetingsFor(input: {
  userId: string;
  id: string;
  range: { from: Date; to: Date };
  alsoNew?: AutomationTrigger | undefined;
}): Promise<{ meetings?: MeetingStarts }> {
  const { userId, id, range, alsoNew } = input;
  const isNewMeeting = alsoNew !== undefined && isMeetingTrigger(alsoNew);
  const isStored = await withOwner(getDb(), userId, (tx) => followsMeetingsById(tx, id));
  if (!isNewMeeting && !isStored) return {};
  return { meetings: await readMeetingStarts(userId, range) };
}

export async function getAutomationResponse(input: {
  userId: string;
  id: string;
}): Promise<Response> {
  const { userId } = input;
  const id = validAutomationId(input.id);
  const now = new Date();
  const range = { from: now, to: new Date(now.getTime() + OUTLOOK_MS) };
  const meetings = await meetingsFor({ userId, id, range });
  // The estimate of an important mail trigger counts recent important mail (ADR-117).
  const isMail = await withOwner(getDb(), userId, (tx) => followsMailById(tx, id));
  const mail = isMail ? { mail: await readMailArrivals(userId) } : {};
  const detail = await withOwner(getDb(), userId, (tx) =>
    getAutomation(tx, { id, now, ...meetings, ...mail }),
  );
  return Response.json(detail);
}

export async function updateAutomationResponse(input: OneAutomation): Promise<Response> {
  const { request, userId, id } = input;
  await guardWrite(request, userId);
  const body = updateAutomationBodySchema.parse(await jsonBody(request));
  const automationId = validAutomationId(id);
  const range = meetingWindow(new Date(), PLANNING_HORIZON_HOURS);
  const meetings = await meetingsFor({ userId, id: automationId, range, alsoNew: body.trigger });
  await withOwner(getDb(), userId, (tx) =>
    updateAutomation(tx, { userId, id: automationId, body, ...meetings }),
  );
  return Response.json({ status: "updated" });
}

export async function deleteAutomationResponse(input: OneAutomation): Promise<Response> {
  const { request, userId, id } = input;
  await guardWrite(request, userId);
  await withOwner(getDb(), userId, (tx) => deleteAutomation(tx, validAutomationId(id)));
  return Response.json({ status: "deleted" });
}

/** Activate, pause or resume. */
export async function setAutomationStatusResponse(input: OneAutomation): Promise<Response> {
  const { request, userId, id } = input;
  await guardWrite(request, userId);
  const { status } = automationStatusBodySchema.parse(await jsonBody(request));
  const automationId = validAutomationId(id);
  // Only activation plans runs, so only activation reads the calendar.
  const meetings =
    status === "active"
      ? await meetingsFor({
          userId,
          id: automationId,
          range: meetingWindow(new Date(), PLANNING_HORIZON_HOURS),
        })
      : {};
  await withOwner(getDb(), userId, (tx) =>
    setAutomationStatus(tx, { userId, id: automationId, status, ...meetings }),
  );
  return Response.json({ status });
}

export async function listAutomationRunsResponse(input: {
  userId: string;
  id: string;
}): Promise<Response> {
  const { userId, id } = input;
  const items = await withOwner(getDb(), userId, (tx) =>
    listAutomationRuns(tx, validAutomationId(id)),
  );
  return Response.json({ items });
}

export async function testRunAutomationResponse(input: OneAutomation): Promise<Response> {
  const { request, userId, id } = input;
  await guardWrite(request, userId);
  const result = await withOwner(getDb(), userId, (tx) =>
    testRunAutomation(tx, { userId, id: validAutomationId(id) }),
  );
  return Response.json(result, { status: 201 });
}

/**
 * Run now and Retry: queues a real run and carries it out in this request with the run workflow's
 * handler (passed in, so this module does not depend on the workflow wiring). Answers with the
 * run's status: completed, failed, or still scheduled when another process took it. Takes an
 * Idempotency-Key: a repeated request queues no second run; it answers with the first run's
 * current status (and runs it, if the first request stopped before doing so).
 */
export async function runAutomationNowResponse(
  input: OneAutomation & { handler: WorkflowHandler },
): Promise<Response> {
  const { request, userId, id, handler } = input;
  await guardWrite(request, userId);
  const key = requireIdempotencyKey(request);
  const db = getDb();
  const automationId = validAutomationId(id);
  const requestHash = hashRequest(["automations.run", automationId]);
  const runId = await withOwner(db, userId, async (tx) => {
    const start = await beginIdempotent(tx, { userId, key, requestHash });
    if (start.kind === "replay") {
      const { response: stored } = start;
      return runIdSchema.parse(stored).runId;
    }
    const newRunId = await startManualRun(tx, { userId, id: automationId });
    const response = { runId: newRunId };
    await completeIdempotent(tx, { userId, key, requestHash, statusCode: 201, response });
    return newRunId;
  });
  await runWorkflowNow(db, { userId, kind: "automation_run", subjectId: runId, handler });
  // The action may have queued work of its own (a briefing, a research run).
  kickDispatcher();
  const status = await withOwner(db, userId, (tx) => runStatus(tx, runId));
  return Response.json({ runId, status }, { status: 201 });
}
