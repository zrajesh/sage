import { describe, expect, it } from "vitest";
import { requiredPermissions } from "@/contracts/automation-permissions";
import {
  activationError,
  checkForm,
  EMPTY_FORM,
  permissionsNeeded,
  type EditorForm,
} from "./editor-form";

const filled: EditorForm = { ...EMPTY_FORM, name: "Morning plan", taskTitle: "Plan the day" };

describe("automation editor form: required permissions (AUT-2, ADR-119)", () => {
  it("derives what the trigger and action need, in the editor's order", () => {
    const daily = { type: "schedule", schedule: { frequency: "daily", time: "07:00" } } as const;
    expect(
      requiredPermissions({ trigger: daily, action: { type: "briefing", kind: "weekly" } }),
    ).toEqual([]);
    expect(
      requiredPermissions({
        trigger: { type: "event", event: "important_mail" },
        action: { type: "briefing", kind: "daily" },
      }),
    ).toEqual(["read_mail", "read_calendar"]);
    expect(
      requiredPermissions({
        trigger: { type: "event", event: "github_activity" },
        action: { type: "research", topic: "Heat pumps", depth: "quick" },
      }),
    ).toEqual(["read_github", "read_web", "save_to_knowledge"]);
  });

  it("sends only granted permissions the form still needs and refuses activation without them", () => {
    const mail = { ...filled, triggerType: "event", event: "important_mail" } as const;
    expect(permissionsNeeded(mail)).toEqual(["read_mail", "create_tasks"]);
    expect(activationError(mail)).toBe("Turn on Read your mail, Create tasks to activate it.");
    const granted = { ...mail, permissions: ["create_tasks", "read_mail"] } as const;
    expect(activationError(granted)).toBeUndefined();
    expect(checkForm(granted)).toMatchObject({
      kind: "valid",
      body: { permissions: ["read_mail", "create_tasks"] },
    });
    // Switching to a schedule drops the mail permission it no longer needs.
    expect(checkForm({ ...granted, triggerType: "schedule" })).toMatchObject({
      kind: "valid",
      body: { permissions: ["create_tasks"] },
    });
  });
});
