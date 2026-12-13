import { describe, expect, it } from "vitest";
import { withSkipped } from "./mcp-servers";

describe("withSkipped", () => {
  it("keeps the message when nothing was left out", () => {
    expect(withSkipped("Tools checked", 0)).toBe("Tools checked");
  });

  it("says how many tools were left out", () => {
    expect(withSkipped("Server added", 1)).toBe(
      "Server added. 1 tool was left out: malformed or over the limits.",
    );
    expect(withSkipped("Tools checked", 3)).toBe(
      "Tools checked. 3 tools were left out: malformed or over the limits.",
    );
  });
});
