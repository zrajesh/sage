import { describe, expect, it } from "vitest";
import { createCalendarTools } from "@/server/modules/calendar/tools";
import { createGithubTools } from "@/server/modules/github/tools";
import { createGmailTools } from "@/server/modules/gmail/tools";
import { TOOL_CATALOG } from "@/server/modules/integrations/catalog";
import { canAllow } from "@/server/modules/tools/service";

/** The factories only read their dependencies when a tool runs, which never happens here. */
function unused(): never {
  throw new Error("tool dependencies are not needed to read definitions");
}

const definitions = {
  github: createGithubTools(unused),
  google: [...createGmailTools(unused), ...createCalendarTools(unused)],
};

describe("integration tool catalog", () => {
  it.each(["github", "google"] as const)(
    "matches the %s tool definitions (IDs, risk and acting)",
    (provider) => {
      const fromDefinitions = definitions[provider].map(({ id, risk, effect }) => ({
        id,
        risk,
        isActing: effect === "act",
      }));
      const fromCatalog = TOOL_CATALOG[provider].map(({ id, risk, isActing }) => ({
        id,
        risk,
        isActing,
      }));
      expect(fromCatalog).toEqual(fromDefinitions);
    },
  );

  it("never lets a sensitive or acting tool run automatically", () => {
    const automatic = Object.values(TOOL_CATALOG)
      .flat()
      .filter((tool) => canAllow(tool))
      .map(({ risk, isActing }) => ({ risk, isActing }));
    expect(automatic.every(({ risk, isActing }) => risk !== "sensitive" && !isActing)).toBe(true);
    expect(canAllow({ risk: "external_write", isActing: true })).toBe(false);
    expect(canAllow({ risk: "read", isActing: false })).toBe(true);
  });
});
