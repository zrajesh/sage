import { describe, expect, it } from "vitest";
import { checkForm, EMPTY_FORM, scheduleOfForm, type EditorForm } from "./editor-form";

const filled: EditorForm = { ...EMPTY_FORM, name: "Morning plan", taskTitle: "Plan the day" };

describe("automation editor form", () => {
  it("turns a filled form into a draft body with a schedule trigger and a task action", () => {
    expect(checkForm(filled)).toEqual({
      kind: "valid",
      body: {
        name: "Morning plan",
        trigger: { type: "schedule", schedule: { frequency: "weekdays", time: "08:00" } },
        action: { type: "create_task", title: "Plan the day" },
      },
    });
  });

  it("names every missing field in plain words", () => {
    const check = checkForm({ ...EMPTY_FORM, time: "", frequency: "weekly", days: [] });
    expect(check).toEqual({
      kind: "invalid",
      errors: {
        name: "Give the automation a name.",
        time: "Choose a time, such as 08:00.",
        days: "Choose at least one day.",
        taskTitle: "Say what the task should be called.",
      },
    });
  });

  it("rejects names and titles that are only spaces or too long", () => {
    const check = checkForm({ ...filled, name: "   ", taskTitle: "x".repeat(201) });
    expect(check.kind).toBe("invalid");
    expect(check).toMatchObject({
      errors: {
        name: "Give the automation a name.",
        taskTitle: "Keep the title under 200 characters.",
      },
    });
  });

  it("keeps chosen days only for a weekly schedule", () => {
    expect(scheduleOfForm({ ...filled, frequency: "daily", days: [3] })).toEqual({
      frequency: "daily",
      time: "08:00",
    });
    expect(scheduleOfForm({ ...filled, frequency: "weekly", days: [3, 5] })).toEqual({
      frequency: "weekly",
      time: "08:00",
      days: [3, 5],
    });
    expect(scheduleOfForm({ ...filled, time: "25:00" })).toBeUndefined();
  });
});
