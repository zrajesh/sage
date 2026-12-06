import { describe, expect, it } from "vitest";
import { checkForm, EMPTY_FORM } from "./editor-form";
import { TEMPLATES, templateForm } from "./templates";

describe("automation templates", () => {
  it("every form template is valid as it stands, so the owner can activate it unchanged", () => {
    const formIds = TEMPLATES.map(({ id }) => id).filter((id) => id !== "watch-topic");
    expect(formIds).toEqual(["daily-briefing", "weekly-review", "overdue-reminder"]);
    for (const id of formIds) {
      expect(checkForm(templateForm(id)).kind).toBe("valid");
    }
  });

  it("briefing templates send the matching briefing on their schedule", () => {
    const daily = checkForm(templateForm("daily-briefing"));
    const weekly = checkForm(templateForm("weekly-review"));
    expect(daily).toMatchObject({
      kind: "valid",
      body: {
        trigger: { type: "schedule", schedule: { frequency: "weekdays", time: "07:30" } },
        action: { type: "briefing", kind: "daily" },
      },
    });
    expect(weekly).toMatchObject({
      kind: "valid",
      body: {
        trigger: { schedule: { frequency: "weekly", time: "16:00", days: [5] } },
        action: { type: "briefing", kind: "weekly" },
      },
    });
  });

  it("an unknown, missing or inherited name opens the empty form", () => {
    expect(templateForm(undefined)).toBe(EMPTY_FORM);
    expect(templateForm("watch-topic")).toBe(EMPTY_FORM);
    expect(templateForm("toString")).toBe(EMPTY_FORM);
  });
});
