import { describe, expect, it } from "vitest";
import { addMcpServerInputSchema, mcpServerUrlSchema } from "./mcp";

describe("MCP server input", () => {
  it("accepts an https address with a path and port", () => {
    expect(mcpServerUrlSchema.safeParse("https://mcp.example.test:8443/v1/mcp").success).toBe(true);
  });

  it.each([
    "http://mcp.example.test/mcp",
    "https://user:secret@mcp.example.test/mcp",
    "https://mcp.example.test/mcp#tools",
    "https://localhost/mcp",
    "https://api.localhost/mcp",
    "ftp://mcp.example.test",
    "not a url",
  ])("refuses %s", (url) => {
    expect(mcpServerUrlSchema.safeParse(url).success).toBe(false);
  });

  it("needs a name and keeps the credential optional", () => {
    const { success } = addMcpServerInputSchema.safeParse({
      name: "Notes",
      url: "https://mcp.example.test/mcp",
    });
    expect(success).toBe(true);
    expect(addMcpServerInputSchema.safeParse({ name: " ", url: "https://x.test" }).success).toBe(
      false,
    );
  });
});
