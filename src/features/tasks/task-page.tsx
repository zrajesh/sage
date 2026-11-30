"use client";
/**
 * Full task page (`/tasks/[id]`, design 04 section 6 "Open in full page"): the sheet's detail on a
 * page of its own, with a way back to Tasks. A deleted or converted task returns to the Tasks
 * screen; a task that is gone or not the owner's shows a not-found state. Public: TaskPage.
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback } from "react";
import { EmptyState } from "@/components/ui/surface";
import { LoadView } from "@/features/shell/load-view";
import { TaskDetailBody } from "./task-detail";
import { useProjectOptions } from "./use-project-options";
import { useTask } from "./use-task";

const noop = () => undefined;

/** A 404 means the task is gone or was never the owner's; there is nothing to retry. */
function isMissing(view: ReturnType<typeof useTask>["view"]): boolean {
  if (view.kind !== "failed") return false;
  const { failure } = view;
  return failure.status === 404;
}

function NotFound() {
  return (
    <EmptyState
      title="This task does not exist"
      description="It may have been deleted."
      action={
        <Link href="/tasks" className="font-medium underline">
          All tasks
        </Link>
      }
    />
  );
}

export function TaskPage({ taskId }: { taskId: string }) {
  const router = useRouter();
  const projects = useProjectOptions();
  const { view, actions, reload } = useTask(taskId, noop);
  const leave = useCallback(() => {
    router.push("/tasks");
  }, [router]);
  return (
    <div className="mx-auto flex w-full max-w-[720px] flex-col gap-4">
      <Link href="/tasks" className="self-start text-sm text-muted hover:text-text">
        ← Tasks
      </Link>
      {isMissing(view) ? (
        <NotFound />
      ) : (
        <>
          <h1 className="text-2xl font-semibold">Task</h1>
          {/* The detail's sections are level 3, as under the sheet's own heading. */}
          <h2 className="sr-only">Task details</h2>
          <LoadView view={view} what="this task" onRetry={() => void reload()}>
            {(detail) => (
              <TaskDetailBody
                detail={detail}
                projects={projects}
                actions={actions}
                onGone={leave}
                onChanged={noop}
              />
            )}
          </LoadView>
        </>
      )}
    </div>
  );
}
