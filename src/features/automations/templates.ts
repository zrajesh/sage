/**
 * Automation templates (design 04 section 14, the templates strip): ready-made forms the editor
 * opens with, so the owner only reviews and activates. "Watch a topic" is not a form: research
 * monitors are made from the research dialog (ADR-069). A pull request digest needs an action that
 * does not exist yet, so it is not offered (ADR-075). Public: TEMPLATES, templateForm, TemplateId,
 * FEW_AUTOMATIONS.
 */
import { EMPTY_FORM, type EditorForm } from "./editor-form";

export type TemplateId = "daily-briefing" | "weekly-review" | "overdue-reminder" | "watch-topic";

type Template = { id: TemplateId; label: string; description: string };

/** The strip shows while the owner has fewer automations than this. */
export const FEW_AUTOMATIONS = 3;

export const TEMPLATES: readonly Template[] = [
  {
    id: "daily-briefing",
    label: "Daily briefing",
    description: "Your day on Home every weekday at 07:30.",
  },
  {
    id: "weekly-review",
    label: "Weekly review",
    description: "The week's work and next week's priorities, Fridays at 16:00.",
  },
  {
    id: "watch-topic",
    label: "Watch a topic",
    description: "Research a topic and check it again every week.",
  },
  {
    id: "overdue-reminder",
    label: "Overdue task reminder",
    description: "A task to review what is overdue, every weekday at 09:00.",
  },
];

const FORMS: Readonly<Record<Exclude<TemplateId, "watch-topic">, EditorForm>> = {
  "daily-briefing": {
    ...EMPTY_FORM,
    name: "Daily briefing",
    frequency: "weekdays",
    time: "07:30",
    actionType: "briefing",
    briefingKind: "daily",
  },
  "weekly-review": {
    ...EMPTY_FORM,
    name: "Weekly review",
    frequency: "weekly",
    time: "16:00",
    days: [5],
    actionType: "briefing",
    briefingKind: "weekly",
  },
  "overdue-reminder": {
    ...EMPTY_FORM,
    name: "Overdue task reminder",
    frequency: "weekdays",
    time: "09:00",
    actionType: "create_task",
    taskTitle: "Review overdue tasks",
  },
};

/** The form a template opens with; the empty form for an unknown or missing template. */
export function templateForm(id: string | undefined): EditorForm {
  const found = Object.entries(FORMS).find(([key]) => key === id);
  return found === undefined ? EMPTY_FORM : found[1];
}
