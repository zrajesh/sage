import { describe, expect, it } from "vitest";
import { createCalendarTools } from "@/server/modules/calendar/tools";
import { CHAT_TOOL_CATALOG } from "@/server/modules/chat/tool-catalog";
import { createGithubTools } from "@/server/modules/github/tools";
import { createGmailTools } from "@/server/modules/gmail/tools";
import { TOOL_CATALOG } from "@/server/modules/integrations/catalog";
import { createBrowserTools } from "@/server/modules/sandbox/browser-tools";
import { DELEGATE_TOOL_ID, SANDBOX_TOOL_CATALOG } from "@/server/modules/sandbox/tool-catalog";
import { createSandboxTools } from "@/server/modules/sandbox/tools";
import { chatTaskTool } from "@/server/modules/tasks/service";
import { canAllow } from "@/server/modules/tools/service";
import type { Browser } from "@/server/platform/sandbox/browser-types";
import type { Sandbox } from "@/server/platform/sandbox/types";
import { DELEGATE_TOOL } from "@/workflows/agent-delegation";

/** The factories only read their dependencies when a tool runs, which never happens here. */
function unused(): never {
  throw new Error("tool dependencies are not needed to read definitions");
}

const unusedSandbox: Sandbox = { runCode: unused };
const unusedBrowser: Browser = { open: unused, submitForm: unused };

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

describe("sandbox and browser tool catalog", () => {
  it("matches the tool definitions (IDs, risk and acting)", () => {
    const tools = [
      ...createSandboxTools(unusedSandbox),
      ...createBrowserTools({ browser: unusedBrowser, allowedHostsFor: unused }),
    ];
    const fromDefinitions = tools.map(({ id, risk, effect }) => ({
      id,
      risk,
      isActing: effect === "act",
    }));
    // The delegate tool runs outside the executor, so it has no tool definition to compare with.
    const fromCatalog = SANDBOX_TOOL_CATALOG.filter(({ id }) => id !== DELEGATE_TOOL_ID).map(
      ({ id, risk, isActing }) => ({ id, risk, isActing }),
    );
    expect(fromCatalog).toEqual(fromDefinitions);
  });

  it("lists the delegate tool as a read tool that may run automatically", () => {
    const delegateEntry = SANDBOX_TOOL_CATALOG.find(({ id }) => id === DELEGATE_TOOL.name);
    expect(delegateEntry).toMatchObject({ risk: "read", isActing: false });
    expect(delegateEntry !== undefined && canAllow(delegateEntry)).toBe(true);
  });
});

describe("chat tool catalog", () => {
  it("matches the tool definitions (IDs, risk and acting) and every tool may run automatically", () => {
    const fromDefinitions = [chatTaskTool(unused)].map(({ id, risk, effect }) => ({
      id,
      risk,
      isActing: effect === "act",
    }));
    const fromCatalog = CHAT_TOOL_CATALOG.map(({ id, risk, isActing }) => ({ id, risk, isActing }));
    expect(fromCatalog).toEqual(fromDefinitions);
    expect(CHAT_TOOL_CATALOG.every((tool) => canAllow(tool))).toBe(true);
  });
});
