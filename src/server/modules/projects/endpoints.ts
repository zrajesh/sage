/**
 * Project endpoints (architecture 02, section 4: `/projects`, milestones, decisions, risks). The
 * caller has already resolved the owner. Creating writes need an Idempotency-Key, so a retried
 * request returns the first result instead of a second record. Public: listProjectsResponse,
 * projectOverviewResponse,
 * createProjectResponse, getProjectResponse, updateProjectResponse, deleteProjectResponse,
 * addMilestoneResponse, updateMilestoneResponse, deleteMilestoneResponse, addDecisionResponse,
 * addRiskResponse, updateRiskResponse, statusReportResponse, projectDocumentsResponse,
 * projectCollectionResponse, saveReportResponse.
 */
import {
  createProjectBodySchema,
  decisionBodySchema,
  milestoneBodySchema,
  PROJECT_STATUS_VALUES,
  riskBodySchema,
  updateMilestoneBodySchema,
  updateProjectBodySchema,
  updateRiskBodySchema,
} from "@/contracts/projects";
import type * as z from "zod/mini";
import { getConfig } from "@/server/platform/config/config";
import { getDb } from "@/server/platform/db/client";
import type { Tx } from "@/server/platform/db/tx";
import { withOwner } from "@/server/platform/db/with-owner";
import {
  beginIdempotent,
  completeIdempotent,
  hashRequest,
  requireIdempotencyKey,
} from "@/server/platform/http/idempotency";
import { errors } from "@/server/platform/http/api-error";
import { assertSameOrigin } from "@/server/platform/http/origin";
import { enforceRateLimit } from "@/server/platform/http/rate-limit";
import {
  addMilestone,
  addRisk,
  changeMilestone,
  changeRisk,
  recordDecision,
  removeMilestone,
} from "./items";
import {
  projectCollectionOf,
  projectDocumentsOf,
  saveToProject,
} from "@/server/modules/knowledge/service";
import { reportFileName, reportMarkdown } from "./report";
import {
  createProject,
  getProjectDetail,
  projectStatusReport,
  listProjectItems,
  projectName,
  projectOverview,
  removeProject,
  updateProjectFields,
  validId,
  type ProjectTaskReader,
} from "./service";
import { readJsonBody } from "@/server/platform/http/limited-form";

type Owner = { request: Request; userId: string };
type InProject = Owner & { projectId: string };
/** Reads that show task counts get the tasks module's reader from the route (composition root). */
type WithTasks = { tasks: ProjectTaskReader };

async function jsonBody(request: Request): Promise<unknown> {
  return await readJsonBody(request);
}

/** Same-origin check plus a per-owner limit on project writes (security section 7). */
async function guardWrite(request: Request, userId: string): Promise<void> {
  assertSameOrigin(request, getConfig().appUrl);
  await enforceRateLimit(getDb(), {
    bucket: `projects:write:${userId}`,
    limit: 300,
    windowSeconds: 600,
  });
}

/** Parses the body and runs `work` once per Idempotency-Key; a repeat replays the stored answer. */
async function createOnce<S extends z.ZodMiniType>(
  owner: Owner,
  input: { schema: S; scope: string; work: (tx: Tx, body: z.output<S>) => Promise<string> },
): Promise<Response> {
  const { request, userId } = owner;
  const { schema, scope, work } = input;
  await guardWrite(request, userId);
  const key = requireIdempotencyKey(request);
  const raw = await jsonBody(request);
  const body = schema.parse(raw);
  const requestHash = hashRequest([scope, JSON.stringify(raw ?? null)]);
  return await withOwner(getDb(), userId, async (tx) => {
    const start = await beginIdempotent(tx, { userId, key, requestHash });
    if (start.kind === "replay") {
      const { statusCode, response } = start;
      return Response.json(response, { status: statusCode });
    }
    const response = { id: await work(tx, body) };
    await completeIdempotent(tx, { userId, key, requestHash, statusCode: 201, response });
    return Response.json(response, { status: 201 });
  });
}

export async function listProjectsResponse(input: Owner & WithTasks): Promise<Response> {
  const { request, userId, tasks } = input;
  const requested = new URL(request.url).searchParams.get("status");
  const status = PROJECT_STATUS_VALUES.find((value) => value === requested);
  const items = await withOwner(getDb(), userId, (tx) => listProjectItems(tx, { status, tasks }));
  return Response.json({ items });
}

/** Home's Project health card: active projects with health and next action. */
export async function projectOverviewResponse(input: Owner & WithTasks): Promise<Response> {
  const { userId, tasks } = input;
  return Response.json(await withOwner(getDb(), userId, (tx) => projectOverview(tx, tasks)));
}

export async function createProjectResponse(input: Owner): Promise<Response> {
  const { userId } = input;
  return await createOnce(input, {
    schema: createProjectBodySchema,
    scope: "projects.create",
    work: (tx, body) => createProject(tx, { userId, body }),
  });
}

export async function getProjectResponse(
  input: { userId: string; id: string } & WithTasks,
): Promise<Response> {
  const { userId, id, tasks } = input;
  const detail = await withOwner(getDb(), userId, (tx) =>
    getProjectDetail(tx, { id: validId(id), tasks }),
  );
  return Response.json(detail);
}

/** The status report for one project, written from its stored records (PRJ-4). */
export async function statusReportResponse(
  input: { userId: string; id: string } & WithTasks,
): Promise<Response> {
  const { userId, id, tasks } = input;
  const report = await withOwner(getDb(), userId, (tx) =>
    projectStatusReport(tx, { id: validId(id), tasks, now: new Date() }),
  );
  return Response.json(report);
}

export async function updateProjectResponse(input: Owner & { id: string }): Promise<Response> {
  const { request, userId, id } = input;
  await guardWrite(request, userId);
  const body = updateProjectBodySchema.parse(await jsonBody(request));
  await withOwner(getDb(), userId, (tx) =>
    updateProjectFields(tx, { userId, id: validId(id), body }),
  );
  return Response.json({ status: "updated" });
}

export async function deleteProjectResponse(input: Owner & { id: string }): Promise<Response> {
  const { request, userId, id } = input;
  await guardWrite(request, userId);
  await withOwner(getDb(), userId, (tx) => removeProject(tx, validId(id)));
  return Response.json({ status: "deleted" });
}

export async function addMilestoneResponse(input: InProject): Promise<Response> {
  const { userId, projectId } = input;
  return await createOnce(input, {
    schema: milestoneBodySchema,
    scope: `projects.${projectId}.milestones.create`,
    work: (tx, body) => addMilestone(tx, { userId, projectId: validId(projectId), body }),
  });
}

export async function updateMilestoneResponse(
  input: InProject & { milestoneId: string },
): Promise<Response> {
  const { request, userId, projectId, milestoneId } = input;
  await guardWrite(request, userId);
  const body = updateMilestoneBodySchema.parse(await jsonBody(request));
  await withOwner(getDb(), userId, (tx) =>
    changeMilestone(tx, {
      userId,
      projectId: validId(projectId),
      milestoneId: validId(milestoneId),
      body,
      now: new Date(),
    }),
  );
  return Response.json({ status: "updated" });
}

export async function deleteMilestoneResponse(
  input: InProject & { milestoneId: string },
): Promise<Response> {
  const { request, userId, projectId, milestoneId } = input;
  await guardWrite(request, userId);
  await withOwner(getDb(), userId, (tx) =>
    removeMilestone(tx, {
      userId,
      projectId: validId(projectId),
      milestoneId: validId(milestoneId),
    }),
  );
  return Response.json({ status: "deleted" });
}

export async function addDecisionResponse(input: InProject): Promise<Response> {
  const { userId, projectId } = input;
  return await createOnce(input, {
    schema: decisionBodySchema,
    scope: `projects.${projectId}.decisions.create`,
    work: (tx, body) => recordDecision(tx, { userId, projectId: validId(projectId), body }),
  });
}

export async function addRiskResponse(input: InProject): Promise<Response> {
  const { userId, projectId } = input;
  return await createOnce(input, {
    schema: riskBodySchema,
    scope: `projects.${projectId}.risks.create`,
    work: (tx, body) => addRisk(tx, { userId, projectId: validId(projectId), body }),
  });
}

export async function updateRiskResponse(input: InProject & { riskId: string }): Promise<Response> {
  const { request, userId, projectId, riskId } = input;
  await guardWrite(request, userId);
  const body = updateRiskBodySchema.parse(await jsonBody(request));
  await withOwner(getDb(), userId, (tx) =>
    changeRisk(tx, { userId, projectId: validId(projectId), riskId: validId(riskId), body }),
  );
  return Response.json({ status: "updated" });
}

/** The owner's project name, or a 404 when there is no such project. */
async function namedProject(userId: string, id: string) {
  const projectId = validId(id);
  const name = await withOwner(getDb(), userId, (tx) => projectName(tx, projectId));
  if (name === undefined) throw errors.notFound();
  return { projectId, projectName: name };
}

/** The Documents tab: the project's collection (null before the first document) and its files. */
export async function projectDocumentsResponse(input: {
  userId: string;
  id: string;
}): Promise<Response> {
  const { userId, id } = input;
  const { projectId } = await namedProject(userId, id);
  return Response.json(await projectDocumentsOf(userId, projectId));
}

/**
 * Finds or makes the project's collection before an upload into it. Repeating it returns the same
 * collection, so it needs no Idempotency-Key.
 */
export async function projectCollectionResponse(input: Owner & { id: string }): Promise<Response> {
  const { request, userId, id } = input;
  await guardWrite(request, userId);
  return Response.json(await projectCollectionOf(userId, await namedProject(userId, id)));
}

/**
 * Saves the current status report as a document in the project's collection. The same report
 * saved twice is one document (exact duplicates are skipped), so a retry creates nothing new.
 */
export async function saveReportResponse(
  input: Owner & WithTasks & { id: string },
): Promise<Response> {
  const { request, userId, id, tasks } = input;
  await guardWrite(request, userId);
  const project = await namedProject(userId, id);
  const { projectId } = project;
  const report = await withOwner(getDb(), userId, (tx) =>
    projectStatusReport(tx, { id: projectId, tasks, now: new Date() }),
  );
  const result = await saveToProject(userId, {
    ...project,
    fileName: reportFileName(report),
    text: reportMarkdown(report),
  });
  return Response.json(result, { status: result.outcome === "duplicate" ? 200 : 201 });
}
