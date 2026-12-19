/**
 * Calls task and project endpoints through the real route wrapper for integration tests, so errors
 * arrive as HTTP responses. Import after the environment is stubbed.
 */
import * as z from "zod/mini";
import { projectDetailSchema } from "@/contracts/projects";
import { taskDetailSchema, taskListSchema } from "@/contracts/tasks";

export const APP_URL = "http://localhost:3000";

const tasks = await import("@/server/modules/tasks/endpoints");
const projects = await import("@/server/modules/projects/endpoints");
const { projectTaskReader: taskReader } = await import("@/server/modules/tasks/service");
const { route } = await import("@/server/platform/http/handler");
const { uuidv7 } = await import("@/server/platform/db/ids");

type Call = { method?: string; body?: unknown; key?: string | null | undefined; query?: string };
export type Result = { status: number; json: unknown };

function requestFor(call: Call): Request {
  const { method = "GET", body, key = uuidv7(), query = "" } = call;
  const headers = new Headers({ origin: APP_URL, "content-type": "application/json" });
  if (key !== null && method === "POST") headers.set("idempotency-key", key);
  const init: RequestInit = { method, headers };
  if (body !== undefined) init.body = JSON.stringify(body);
  return new Request(`${APP_URL}/api/v1/tasks${query}`, init);
}

export async function send(
  call: Call,
  handler: (request: Request) => Promise<Response>,
): Promise<Result> {
  const response = await route(handler)(requestFor(call));
  return { status: response.status, json: await response.json() };
}

const created = z.object({ id: z.uuid() });
export const idOf = (result: Result) => created.parse(result.json).id;

export const createTask = (userId: string, body: unknown, key?: string | null) =>
  send({ method: "POST", body, key }, (request) => tasks.createTaskResponse({ request, userId }));

export const createTaskId = async (userId: string, body: unknown) =>
  idOf(await createTask(userId, body));

export const createProjectId = async (userId: string, name: string) =>
  idOf(
    await send({ method: "POST", body: { name } }, (request) =>
      projects.createProjectResponse({ request, userId }),
    ),
  );

export const deleteProject = (userId: string, id: string) =>
  send({ method: "DELETE" }, (request) => projects.deleteProjectResponse({ request, userId, id }));

export const taskStatus = async (userId: string, id: string) =>
  (await send({}, () => tasks.getTaskResponse({ userId, id }))).status;

export const taskDetail = async (userId: string, id: string) =>
  taskDetailSchema.parse((await send({}, () => tasks.getTaskResponse({ userId, id }))).json);

export const listView = async (userId: string, query: string) =>
  taskListSchema.parse(
    (await send({ query }, (request) => tasks.listTasksResponse({ request, userId }))).json,
  );

export const listIds = async (userId: string, query: string) =>
  (await listView(userId, query)).items.map(({ id }) => id);

export const patchTask = (userId: string, id: string, body: unknown) =>
  send({ method: "PATCH", body }, (request) => tasks.updateTaskResponse({ request, userId, id }));

export const deleteTask = (userId: string, id: string) =>
  send({ method: "DELETE" }, (request) => tasks.deleteTaskResponse({ request, userId, id }));

export const addDependency = (userId: string, id: string, dependsOnId: string) =>
  send({ method: "POST", body: { dependsOnId }, key: null }, (request) =>
    tasks.addDependencyResponse({ request, userId, id }),
  );

export const removeDependency = (userId: string, id: string, dependsOnId: string) =>
  send({ method: "DELETE" }, (request) =>
    tasks.removeDependencyResponse({ request, userId, id, dependsOnId }),
  );

export const addComment = (
  userId: string,
  comment: { id: string; body: unknown; key?: string | null },
) => {
  const { id, body, key } = comment;
  return send({ method: "POST", body, key }, (request) =>
    tasks.addCommentResponse({ request, userId, id }),
  );
};

/** A calendar day `offset` days from today in UTC, the time zone of an owner without a profile. */
export const day = (offset: number) =>
  new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

export const listRaw = (userId: string, query: string) =>
  send({ query }, (request) => tasks.listTasksResponse({ request, userId }));

const projectList = z.object({
  items: z.array(z.object({ id: z.uuid(), openTaskCount: z.number() })),
});

/** Each project's open task count, over projects of every status. */
export const openTaskCounts = async (userId: string) =>
  new Map(
    projectList
      .parse(
        (
          await send({ query: "?status=all" }, (request) =>
            projects.listProjectsResponse({ request, userId, tasks: taskReader }),
          )
        ).json,
      )
      .items.map(({ id, openTaskCount }) => [id, openTaskCount]),
  );

export const bulkTasks = (userId: string, body: unknown) =>
  send({ method: "POST", body, key: null }, (request) =>
    tasks.bulkTasksResponse({ request, userId }),
  );

export const convertTask = (userId: string, id: string, body: unknown) =>
  send({ method: "POST", body, key: null }, (request) =>
    tasks.convertTaskResponse({ request, userId, id }),
  );

export const projectDetail = async (userId: string, id: string) =>
  projectDetailSchema.parse(
    (await send({}, () => projects.getProjectResponse({ userId, id, tasks: taskReader }))).json,
  );
