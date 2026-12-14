"use client";
/**
 * Settings tool switches (design 04 section 16): the owner's mode for each tool of one list, as in
 * an integration's Manage sheet. Background tools, code, browser and delegation (ADV-2, ADV-3, ADV-4;
 * ADR-088, ADR-135): off means the tool is never offered; submitting a form always asks. Chat tools (TSK-6, CHAT-6; ADR-130): off means a
 * reply never creates a task; ask every time shows an approval card in the chat first. Each change
 * saves at once. Public: SandboxToolsCard, ChatToolsCard.
 */
import { useCallback } from "react";
import { Card } from "@/components/ui/surface";
import type { ToolPermissionMode } from "@/contracts/integrations";
import { ToolRow } from "@/features/integrations/tool-row";
import { useRowSaves, useSaveFailureToast } from "@/features/integrations/use-row-saves";
import { LoadView } from "@/features/shell/load-view";
import { useLoad } from "@/features/shell/use-load";
import {
  CHAT_TOOLS_URL,
  fetchToolSwitches,
  saveToolSwitch,
  SANDBOX_TOOLS_URL,
} from "./browser-api";

type ToolList = { url: string; title: string; description: string; empty: string };

function ToolSwitchesCard({ list }: { list: ToolList }) {
  const { url, title, description, empty } = list;
  const load = useCallback(() => fetchToolSwitches(url), [url]);
  const { view, reload } = useLoad(load);
  const onFailure = useSaveFailureToast();
  const save = useCallback(
    (toolId: string, mode: ToolPermissionMode) => saveToolSwitch(url, toolId, mode),
    [url],
  );
  const { pending, change } = useRowSaves({ save, reload, onFailure });
  return (
    <Card title={title} description={description}>
      <div className="mt-3">
        <LoadView view={view} what="tools" onRetry={() => void reload()}>
          {({ tools }) =>
            tools.length === 0 ? (
              <p className="text-sm text-muted">{empty}</p>
            ) : (
              <ul aria-label={title}>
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

const SANDBOX_TOOLS: ToolList = {
  url: SANDBOX_TOOLS_URL,
  title: "Background tools",
  description:
    "What Sage may use during background work. Off means it never offers the tool; submitting a form always asks you first.",
  empty: "No background tools are available.",
};

const CHAT_TOOLS: ToolList = {
  url: CHAT_TOOLS_URL,
  title: "Chat tools",
  description:
    "What Sage may do for you during a chat. Off means it never does it; Ask every time shows a card to approve in the chat first.",
  empty: "No chat tools are available.",
};

export function SandboxToolsCard() {
  return <ToolSwitchesCard list={SANDBOX_TOOLS} />;
}

export function ChatToolsCard() {
  return <ToolSwitchesCard list={CHAT_TOOLS} />;
}
