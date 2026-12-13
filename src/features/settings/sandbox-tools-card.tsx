"use client";
/**
 * Settings > Code and browser tools (ADV-3, ADV-4; ADR-088): the owner's switch for each sandbox
 * and browser tool, as in an integration's Manage sheet. Off means the tool is never offered;
 * submitting a form always asks. Each change saves at once. Public: SandboxToolsCard.
 */
import { useCallback } from "react";
import { Card } from "@/components/ui/surface";
import { useToast } from "@/components/ui/toast";
import type { ToolPermissionMode } from "@/contracts/integrations";
import { ToolRow } from "@/features/integrations/tool-row";
import { useRowSaves } from "@/features/integrations/use-row-saves";
import { LoadView } from "@/features/shell/load-view";
import { useLoad } from "@/features/shell/use-load";
import { fetchSandboxTools, saveSandboxToolMode } from "./browser-api";

export function SandboxToolsCard() {
  const toast = useToast();
  const { view, reload } = useLoad(fetchSandboxTools);
  const onFailure = useCallback(() => {
    toast({ tone: "danger", title: "Could not save. Try again." });
  }, [toast]);
  const save = useCallback(
    (toolId: string, mode: ToolPermissionMode) => saveSandboxToolMode(toolId, mode),
    [],
  );
  const { pending, change } = useRowSaves({ save, reload, onFailure });
  return (
    <Card
      title="Code and browser tools"
      description="What Sage may use during background work. Off means it never offers the tool; submitting a form always asks you first."
    >
      <div className="mt-3">
        <LoadView view={view} what="tools" onRetry={() => void reload()}>
          {({ tools }) =>
            tools.length === 0 ? (
              <p className="text-sm text-muted">No code or browser tools are available.</p>
            ) : (
              <ul aria-label="Code and browser tools">
                {tools.map((tool) => (
                  <ToolRow
                    key={tool.id}
                    tool={tool}
                    pendingMode={pending.get(tool.id)}
                    onChange={(mode) => {
                      change(tool.id, mode);
                    }}
                  />
                ))}
              </ul>
            )
          }
        </LoadView>
      </div>
    </Card>
  );
}
