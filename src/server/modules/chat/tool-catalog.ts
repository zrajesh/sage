/**
 * The chat tools the owner can switch in Settings (TSK-6, CHAT-6; ADR-130). A unit test keeps this
 * list equal to the tool definitions (IDs, risk and effect). Off means a chat reply never creates a
 * task; ask every time shows an approval card in the conversation first.
 * Public: CHAT_TOOL_CATALOG, getChatToolsResponse, setChatToolModeResponse.
 */
import { CHAT_TASK_TOOL_ID } from "@/server/modules/tasks/service";
import {
  setToolSwitchResponse,
  toolSwitchesResponse,
  type SwitchCatalogTool,
} from "@/server/modules/tools/service";

export const CHAT_TOOL_CATALOG: readonly SwitchCatalogTool[] = [
  {
    id: CHAT_TASK_TOOL_ID,
    label: "Create tasks you ask for",
    risk: "internal_write",
    isActing: false,
  },
];

export async function getChatToolsResponse(input: { userId: string }): Promise<Response> {
  const { userId } = input;
  return await toolSwitchesResponse({ userId, catalog: CHAT_TOOL_CATALOG });
}

export async function setChatToolModeResponse(input: {
  request: Request;
  userId: string;
  toolId: string;
}): Promise<Response> {
  return await setToolSwitchResponse({
    ...input,
    catalog: CHAT_TOOL_CATALOG,
    bucket: "chat-tools:write",
  });
}
