"use client";
/**
 * "Create task from recommendation" (design 04, section 8, Overview): opens New task with the
 * recommended action as the title and the project set. No due date is filled in (TSK-7).
 */
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { createTask } from "./api";
import { NewTaskDialog } from "./new-task-dialog";
import { useProjectOptions } from "./use-project-options";

export function TaskFromRecommendation(props: { projectId: string; text: string }) {
  const { projectId, text } = props;
  const router = useRouter();
  const toast = useToast();
  const projects = useProjectOptions();
  const [isOpen, setOpen] = useState(false);
  return (
    <>
      <Button
        size="sm"
        onClick={() => {
          setOpen(true);
        }}
      >
        Create task from recommendation
      </Button>
      <NewTaskDialog
        open={isOpen}
        projects={projects}
        defaults={{ title: text.slice(0, 300), projectId, status: "planned" }}
        onClose={() => {
          setOpen(false);
        }}
        onCreate={async (body) => {
          const result = await createTask(body);
          if (result.kind === "failed") {
            const { message } = result;
            toast({ tone: "danger", title: message });
            return undefined;
          }
          const { id } = result;
          toast({
            tone: "success",
            title: "Task created",
            action: {
              label: "View",
              run: () => {
                router.push(`/projects/${projectId}?tab=tasks`);
              },
            },
          });
          return id;
        }}
      />
    </>
  );
}
