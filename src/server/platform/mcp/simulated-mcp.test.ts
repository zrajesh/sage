import { describe, expect, it } from "vitest";
import { createSimulatedMcp, SIMULATED_MCP_URL } from "./simulated-mcp";

describe("simulated MCP", () => {
  it("lists a server's tools and calls one", async () => {
    const mcp = createSimulatedMcp();
    const tools = await mcp.listTools({ url: SIMULATED_MCP_URL });
    expect(tools.map(({ name }) => name)).toEqual(["search_notes", "append_note"]);
    const result = await mcp.callTool({
      url: SIMULATED_MCP_URL,
      name: "search_notes",
      arguments: { q: "plan" },
    });
    expect(result.isError).toBe(false);
  });

  it("refuses a secured server without its credential and an unknown server or tool", async () => {
    const mcp = createSimulatedMcp();
    const secured = "https://mcp.example.test/secured";
    await expect(mcp.listTools({ url: secured })).rejects.toMatchObject({ code: "revoked" });
    await expect(
      mcp.listTools({ url: secured, credential: "sim-mcp-token" }),
    ).resolves.toHaveLength(1);
    await expect(mcp.listTools({ url: "https://other.example.test" })).rejects.toMatchObject({
      code: "unavailable",
    });
    await expect(
      mcp.callTool({ url: SIMULATED_MCP_URL, name: "missing", arguments: {} }),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("serves replaced tools, so tests can simulate a change", async () => {
    const mcp = createSimulatedMcp();
    mcp.setTools(SIMULATED_MCP_URL, []);
    expect(await mcp.listTools({ url: SIMULATED_MCP_URL })).toEqual([]);
  });
});
