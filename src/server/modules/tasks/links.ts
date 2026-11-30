/**
 * Task dependencies and comments (TSK-3, TSK-4). Responsibility: links between the owner's tasks,
 * with cycles refused, and comments, each change written with an event row in the same
 * transaction. Public: addDependency, removeDependency, addComment.
 */
import type { Tx } from "@/server/platform/db/tx";
import { errors } from "@/server/platform/http/api-error";
import * as repository from "./repository";

const CYCLE = "That would make these tasks wait for each other. Remove a dependency first.";

/**
 * Makes `taskId` wait for `dependsOnId`. Adding an existing dependency changes nothing, so a retry
 * is safe without an Idempotency-Key. Throws 404 when either task is not the owner's and 409
 * dependency_cycle when the new link would close a loop.
 */
export async function addDependency(
  tx: Tx,
  input: { userId: string; taskId: string; dependsOnId: string },
): Promise<"added" | "unchanged"> {
  const { userId, taskId, dependsOnId } = input;
  if (taskId === dependsOnId) throw errors.conflict("dependency_cycle", CYCLE);
  await repository.lockDependencies(tx, userId);
  const [task, dependency] = await Promise.all([
    repository.findTask(tx, taskId),
    repository.findTask(tx, dependsOnId),
  ]);
  if (task === undefined) throw errors.notFound();
  if (dependency === undefined) {
    throw errors.invalidInput("That task was not found.", { fields: ["dependsOnId"] });
  }
  if (await repository.reaches(tx, { from: dependsOnId, to: taskId })) {
    throw errors.conflict("dependency_cycle", CYCLE);
  }
  if (!(await repository.insertDependency(tx, { userId, taskId, dependsOnId }))) {
    return "unchanged";
  }
  await repository.insertEvent(tx, {
    userId,
    taskId,
    kind: "dependency_added",
    summary: `Now waits for "${dependency.title}".`,
  });
  return "added";
}

/** Removes the dependency; throws 404 when there is no such dependency. */
export async function removeDependency(
  tx: Tx,
  input: { userId: string; taskId: string; dependsOnId: string },
): Promise<void> {
  const { userId, taskId, dependsOnId } = input;
  await repository.lockDependencies(tx, userId);
  const dependency = await repository.findTask(tx, dependsOnId);
  if (!(await repository.deleteDependency(tx, { taskId, dependsOnId }))) throw errors.notFound();
  const title = dependency?.title ?? "a task";
  await repository.insertEvent(tx, {
    userId,
    taskId,
    kind: "dependency_removed",
    summary: `No longer waits for "${title}".`,
  });
}

export async function addComment(
  tx: Tx,
  input: { userId: string; taskId: string; body: string },
): Promise<string> {
  const { userId, taskId, body } = input;
  if ((await repository.findTask(tx, taskId)) === undefined) throw errors.notFound();
  const id = await repository.insertComment(tx, { userId, taskId, body });
  await repository.insertEvent(tx, {
    userId,
    taskId,
    kind: "comment_added",
    summary: "Comment added.",
  });
  return id;
}
