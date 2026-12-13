import { describe, expect, it } from "vitest";
import {
  describeIfCondition,
  describeLead,
  describeTrigger,
  type AutomationDetail,
} from "@/contracts/automations";
import {
  checkForm,
  conditionOfForm,
  EMPTY_FORM,
  eventOfForm,
  formFromDetail,
  ifConditionOf,
  scheduleOfForm,
  type EditorForm,
} from "./editor-form";

const filled: EditorForm = { ...EMPTY_FORM, name: "Morning plan", taskTitle: "Plan the day" };

describe("automation editor form", () => {
  it("turns a filled form into a draft body with a schedule trigger and a task action", () => {
    expect(checkForm(filled)).toEqual({
      kind: "valid",
      body: {
        name: "Morning plan",
        trigger: { type: "schedule", schedule: { frequency: "weekdays", time: "08:00" } },
        action: { type: "create_task", title: "Plan the day" },
        conditions: [],
        permissions: [],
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

  it("keeps a research monitor's action and edits only its name and schedule", () => {
    const action = { type: "research", topic: "Heat pumps", depth: "deep" } as const;
    const schedule = { frequency: "weekly", time: "09:30", days: [2] } as const;
    const detail: AutomationDetail = {
      ...{ id: "a1", name: "Watch: Heat pumps", status: "active", pausedReason: null },
      ...{ schedulePreview: "", actionPreview: "", nextRunAt: null, lastRun: null },
      ...{ trigger: { type: "schedule", schedule: { ...schedule, days: [2] } }, action },
      ...{ nextRuns: [], consecutiveFailures: 0, createdAt: "", updatedAt: "", conditions: [] },
      ...{ requiredPermissions: ["read_web", "save_to_knowledge"] },
      permissions: ["save_to_knowledge", "read_web"],
      estimate: { runsPerMonth: 4, workflowEventsPerMonth: 12, modelTokensPerRun: 1 },
    };
    const form = formFromDetail(detail);
    expect(form).toMatchObject({ taskTitle: "", fixed: action, days: [2], time: "09:30" });
    expect(checkForm({ ...form, name: "Heat pump watch", time: "10:00" })).toEqual({
      kind: "valid",
      body: {
        name: "Heat pump watch",
        trigger: { type: "schedule", schedule: { ...schedule, days: [2], time: "10:00" } },
        action,
        conditions: [],
        permissions: ["read_web", "save_to_knowledge"],
      },
    });
  });
});

describe("automation editor form with a briefing action", () => {
  it("sends a briefing without a task title and reads one back", () => {
    const form = { ...EMPTY_FORM, name: "Friday review", actionType: "briefing" as const };
    const check = checkForm({ ...form, briefingKind: "weekly", frequency: "weekly", days: [5] });
    expect(check).toEqual({
      kind: "valid",
      body: {
        name: "Friday review",
        trigger: { type: "schedule", schedule: { frequency: "weekly", time: "08:00", days: [5] } },
        action: { type: "briefing", kind: "weekly" },
        conditions: [],
        permissions: [],
      },
    });
    const detail: AutomationDetail = {
      ...{ id: "a2", name: "Friday review", status: "draft", pausedReason: null },
      ...{ schedulePreview: "", actionPreview: "", nextRunAt: null, lastRun: null },
      ...{ trigger: { type: "schedule", schedule: { frequency: "daily", time: "07:30" } } },
      action: { type: "briefing", kind: "weekly" },
      ...{ nextRuns: [], consecutiveFailures: 0, createdAt: "", updatedAt: "", conditions: [] },
      ...{ requiredPermissions: [], permissions: [] },
      estimate: { runsPerMonth: 30, workflowEventsPerMonth: 90, modelTokensPerRun: 0 },
    };
    expect(formFromDetail(detail)).toMatchObject({
      actionType: "briefing",
      briefingKind: "weekly",
      taskTitle: "",
    });
  });
});

describe("automation editor form with a condition trigger (ADR-113)", () => {
  it("keeps a condition trigger, needing no time or days (ADR-113)", () => {
    const condition = { type: "condition", condition: "task_overdue" } as const;
    const form: EditorForm = {
      ...filled,
      time: "",
      days: [],
      frequency: "weekly",
      triggerType: "condition",
      condition: "task_overdue",
      inactiveDays: "",
    };
    expect(checkForm(form)).toMatchObject({ kind: "valid", body: { trigger: condition } });
    expect(describeTrigger(condition)).toBe("When a task is overdue, checked once a day");
    expect(describeTrigger({ type: "condition", condition: "project_inactive", days: 1 })).toBe(
      "When a project has had no activity for 1 day, checked once a day",
    );
  });

  it("needs 1 to 90 whole days for an inactive project", () => {
    const form: EditorForm = { ...filled, triggerType: "condition", condition: "project_inactive" };
    expect(conditionOfForm({ ...form, inactiveDays: " 30 " })).toEqual({
      type: "condition",
      condition: "project_inactive",
      days: 30,
    });
    for (const inactiveDays of ["0", "91", "2.5", "", "x", "-3"]) {
      expect(conditionOfForm({ ...form, inactiveDays })).toBeUndefined();
      expect(checkForm({ ...form, inactiveDays })).toEqual({
        kind: "invalid",
        errors: { inactiveDays: "Choose 1 to 90 days." },
      });
    }
  });

  it("reads a saved condition back into the form, with the default days", () => {
    const detail: AutomationDetail = {
      ...{ id: "a2", name: "Stale projects", status: "draft", pausedReason: null },
      ...{ schedulePreview: "", actionPreview: "", nextRunAt: null, lastRun: null },
      trigger: { type: "condition", condition: "project_inactive" },
      action: { type: "create_task", title: "Review stale projects" },
      ...{ nextRuns: [], consecutiveFailures: 0, createdAt: "", updatedAt: "", conditions: [] },
      ...{ requiredPermissions: [], permissions: [] },
      estimate: { runsPerMonth: 30, workflowEventsPerMonth: 90, modelTokensPerRun: 1 },
    };
    expect(formFromDetail(detail)).toMatchObject({
      triggerType: "condition",
      condition: "project_inactive",
      inactiveDays: "14",
    });
  });
});

describe("automation editor form with a deadline event (ADR-114)", () => {
  const form: EditorForm = { ...filled, triggerType: "event", time: "", days: [] };

  it("sends the lead time and reads it back", () => {
    const trigger = { type: "event", event: "task_deadline", leadMinutes: 90 } as const;
    expect(checkForm({ ...form, leadMinutes: "90" })).toMatchObject({
      kind: "valid",
      body: { trigger },
    });
    expect(describeTrigger(trigger)).toBe("1 hour 30 minutes before an open task's due day ends");
    expect(formFromDetail({ ...detailWith(trigger) })).toMatchObject({
      triggerType: "event",
      leadMinutes: "90",
    });
  });

  it("sends a meeting event and reads it back (ADR-115)", () => {
    const trigger = { type: "event", event: "upcoming_meeting", leadMinutes: 15 } as const;
    expect(checkForm({ ...form, event: "upcoming_meeting", leadMinutes: "15" })).toMatchObject({
      kind: "valid",
      body: { trigger },
    });
    expect(describeTrigger(trigger)).toBe("15 minutes before a meeting on your calendar starts");
    expect(formFromDetail({ ...detailWith(trigger) })).toMatchObject({
      triggerType: "event",
      event: "upcoming_meeting",
      leadMinutes: "15",
    });
  });

  it("sends a GitHub event without a lead time, whatever the lead field holds (ADR-116)", () => {
    const github = { ...form, event: "github_activity", leadMinutes: "" } as const;
    expect(checkForm(github)).toMatchObject({
      kind: "valid",
      body: { trigger: { type: "event", event: "github_activity" } },
    });
    expect(
      formFromDetail({ ...detailWith({ type: "event", event: "github_activity" }) }),
    ).toMatchObject({ triggerType: "event", event: "github_activity" });
  });

  it("sends an important mail event without a lead time (ADR-117)", () => {
    const mail = { ...form, event: "important_mail", leadMinutes: "" } as const;
    expect(checkForm(mail)).toMatchObject({
      kind: "valid",
      body: { trigger: { type: "event", event: "important_mail" } },
    });
  });

  it("needs 5 to 1,440 whole minutes", () => {
    for (const leadMinutes of ["4", "1441", "", "7.5", "ten"]) {
      expect(eventOfForm({ ...form, leadMinutes })).toBeUndefined();
      expect(checkForm({ ...form, leadMinutes })).toEqual({
        kind: "invalid",
        errors: { leadMinutes: "Choose 5 to 1,440 minutes." },
      });
    }
  });

  it("says lead times in hours and minutes", () => {
    expect(describeLead(5)).toBe("5 minutes");
    expect(describeLead(60)).toBe("1 hour");
    expect(describeLead(61)).toBe("1 hour 1 minute");
    expect(describeLead(1440)).toBe("24 hours");
  });
});

function detailWith(trigger: AutomationDetail["trigger"]): AutomationDetail {
  return {
    ...{ id: "a3", name: "Deadlines", status: "draft", pausedReason: null },
    ...{ schedulePreview: "", actionPreview: "", nextRunAt: null, lastRun: null },
    trigger,
    action: { type: "create_task", title: "Finish it" },
    ...{ nextRuns: [], consecutiveFailures: 0, createdAt: "", updatedAt: "", conditions: [] },
    ...{ requiredPermissions: [], permissions: [] },
    estimate: { runsPerMonth: 1, workflowEventsPerMonth: 3, modelTokensPerRun: 1 },
  };
}

describe("automation editor form: If conditions (AUT-2)", () => {
  it("sends the If conditions and refuses invalid days in any of them", () => {
    const ifConditions = [
      { condition: "task_overdue", days: "14" },
      { condition: "project_inactive", days: "5" },
    ] as const;
    expect(checkForm({ ...filled, ifConditions })).toMatchObject({
      kind: "valid",
      body: {
        conditions: [{ condition: "task_overdue" }, { condition: "project_inactive", days: 5 }],
      },
    });
    const bad = checkForm({
      ...filled,
      ifConditions: [{ condition: "project_inactive", days: "91" }],
    });
    expect(bad).toEqual({ kind: "invalid", errors: { ifConditions: "Choose 1 to 90 days." } });
    expect(ifConditionOf({ condition: "repeated_failure", days: "" })).toEqual({
      condition: "repeated_failure",
    });
  });

  it("reads saved If conditions back into the form", () => {
    const detail = {
      ...detailWith({ type: "schedule", schedule: { frequency: "daily", time: "07:00" } }),
      conditions: [{ condition: "project_inactive", days: 3 }, { condition: "task_overdue" }],
    } satisfies AutomationDetail;
    expect(formFromDetail(detail).ifConditions).toEqual([
      { condition: "project_inactive", days: "3" },
      { condition: "task_overdue", days: "14" },
    ]);
    expect(describeIfCondition({ condition: "project_inactive", days: 1 })).toBe(
      "a project has had no activity for 1 day",
    );
  });
});
