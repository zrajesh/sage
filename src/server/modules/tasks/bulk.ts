/**
 * Bulk task changes (design 04, section 6 bulk bar). Responsibility: apply one change (status, due
 * date, project or delete) to many tasks in the caller's transaction, all or nothing, with the same
 * checks and events as editing each task alone. Public: applyBulkChange. Decisions: ADR-033.
 */
import type { BulkTaskBody, BulkTaskChange, UpdateTaskBody } from "@/contracts/tasks";
import type { Tx } from "@/server/platform/db/tx";
import { errors } from "@/server/platform/http/api-error";
import * as repository from "./repository";
import { updateTaskFields } from "./service";

/** The edit one task gets, sent at the version just locked so a bulk change never conflicts. */
function editFor(change: Exclude<BulkTaskChange, { kind: "delete" }>, version: number) {
  const { status, dueDate, projectId } = {
    status: undefined,
    dueDate: undefined,
    projectId: undefined,
    ...change,
  };
  return {
    version,
    ...(status === undefined ? {} : { status }),
    ...(dueDate === undefined ? {} : { dueDate }),
    ...(projectId === undefined ? {} : { projectId }),
  } satisfies UpdateTaskBody;
}

/**
 * Locks the tasks in id order (so two bulk changes cannot deadlock), then applies the change to
 * each. Throws 404 when an edited task does not exist and 400 when one task refuses the change
 * (a subtask moved to another project, a due date before its start date); nothing is written then.
 * A delete skips tasks that are already gone, so repeating it is harmless. Returns the count.
 */
export async function applyBulkChange(
  tx: Tx,
  input: { userId: string; body: BulkTaskBody },
): Promise<number> {
  const { userId, body } = input;
  const { ids, change } = body;
  const ordered = [...ids].sort();
  if (change.kind === "delete") {
    let count = 0;
    for (const id of ordered) if (await repository.deleteTask(tx, id)) count += 1;
    return count;
  }
  for (const id of ordered) {
    const current = await repository.lockTask(tx, id);
    if (current === undefined) throw errors.notFound();
    await updateTaskFields(tx, { userId, id, body: editFor(change, current.version) });
  }
  return ordered.length;
}
