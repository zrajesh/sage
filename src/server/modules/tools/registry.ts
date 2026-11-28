/** Tool registry: tools register once by ID. Public: createRegistry(tools), type ToolRegistry. */
import type { Tool } from "./define-tool";

export type ToolRegistry = {
  get(toolId: string): Tool | undefined;
  list(): Tool[];
};

export function createRegistry(tools: readonly Tool[]): ToolRegistry {
  const byId = new Map<string, Tool>();
  for (const tool of tools) {
    const { id } = tool;
    if (byId.has(id)) {
      throw new Error(`Tool registered twice: ${id}`);
    }
    byId.set(id, tool);
  }
  return { get: (toolId) => byId.get(toolId), list: () => [...byId.values()] };
}
