"use client";
/**
 * The editor's "When" section (design 04 section 15): the trigger type, then its fields. A schedule
 * runs at a time; an event runs a lead time before a task's due day ends (ADR-114) or a meeting
 * starts (ADR-115); a condition is checked once a day by the daily check (AUT-1, ADR-113). Research
 * monitors and price watches keep their schedule, so they see only the schedule fields.
 * Public: TriggerFields, CONDITIONS.
 */
import { SegmentedControl } from "@/components/ui/controls";
import { Field, Select, TextInput } from "@/components/ui/field";
import {
  describeTrigger,
  isArrivalEvent,
  type AutomationCondition,
  type AutomationEvent,
} from "@/contracts/automations";
import type { EditorForm, FormErrors, TriggerChoice } from "./editor-form";
import { conditionOfForm, eventOfForm } from "./editor-form";
import { ScheduleFields } from "./schedule-fields";

const TRIGGERS: readonly { value: TriggerChoice; label: string }[] = [
  { value: "schedule", label: "Schedule" },
  { value: "event", label: "Event" },
  { value: "condition", label: "Condition" },
];

const EVENTS: readonly { value: AutomationEvent; label: string }[] = [
  { value: "task_deadline", label: "A task's due day is ending" },
  { value: "upcoming_meeting", label: "A meeting is about to start" },
  { value: "github_activity", label: "Something happens on GitHub" },
  { value: "important_mail", label: "Important mail arrives" },
];

const EVENT_NOTES: Record<AutomationEvent, string> = {
  task_deadline:
    "A due date has no time, so the deadline is the end of that day. Tasks due the same day share one run, planned by the daily check.",
  github_activity:
    "Runs when a repository you chose on the Integrations page has a new pull request or issue, or a check fails. Several in one hour share one run. The details stay on GitHub; the action does not read them.",
  important_mail:
    "Reads your Gmail, so Gmail must be connected and on. Important means a message from a person that waits for your reply; newsletters and automated mail are left out. Sage checks each hour while it is open and once a day, so a run can start up to a day after the message arrives. Several in one hour share one run. The message stays in Gmail; the action does not read it.",
  upcoming_meeting:
    "Reads your Google Calendar, so Calendar must be connected and on. Meetings you declined, all-day and free events are left out; meetings starting together share one run. Runs are planned by the daily check, so a meeting added later may be missed until the next check.",
};

export const CONDITIONS: readonly { value: AutomationCondition; label: string }[] = [
  { value: "project_inactive", label: "A project has had no activity" },
  { value: "task_overdue", label: "A task is overdue" },
  { value: "repeated_failure", label: "Background work keeps failing" },
];

type FieldsProps = {
  form: EditorForm;
  errors: FormErrors;
  onChange: (change: Partial<EditorForm>) => void;
};

function ConditionFields({ form, errors, onChange }: FieldsProps) {
  const { condition, inactiveDays } = form;
  const { inactiveDays: daysError } = errors;
  const trigger = conditionOfForm(form);
  return (
    <div className="flex flex-col gap-4">
      <Field id="automation-condition" label="Condition">
        <Select
          id="automation-condition"
          value={condition}
          options={CONDITIONS}
          onChange={(choice) => {
            onChange({ condition: choice });
          }}
        />
      </Field>
      {condition === "project_inactive" ? (
        <div className="max-w-[200px]">
          <Field
            id="automation-inactive-days"
            label="Days without activity"
            help="1 to 90 days."
            {...(daysError === undefined ? {} : { error: daysError })}
          >
            <TextInput
              id="automation-inactive-days"
              type="number"
              inputMode="numeric"
              min={1}
              max={90}
              value={inactiveDays}
              invalid={daysError !== undefined}
              onChange={(event) => {
                onChange({ inactiveDays: event.target.value });
              }}
            />
          </Field>
        </div>
      ) : null}
      <p className="text-sm font-medium" aria-live="polite">
        {trigger === undefined ? "Choose the number of days." : describeTrigger(trigger)}
      </p>
      <p className="text-sm text-muted">
        It runs at most once a day, when the daily check finds the condition.
      </p>
    </div>
  );
}

function EventFields({ form, errors, onChange }: FieldsProps) {
  const { event, leadMinutes } = form;
  const { leadMinutes: leadError } = errors;
  const trigger = eventOfForm(form);
  return (
    <div className="flex flex-col gap-4">
      <Field id="automation-event" label="Event">
        <Select
          id="automation-event"
          value={event}
          options={EVENTS}
          onChange={(chosen) => {
            onChange({ event: chosen });
          }}
        />
      </Field>
      {isArrivalEvent(event) ? null : (
        <div className="max-w-[200px]">
          <Field
            id="automation-lead-minutes"
            label="Minutes before"
            help="5 to 1,440 minutes."
            {...(leadError === undefined ? {} : { error: leadError })}
          >
            <TextInput
              id="automation-lead-minutes"
              type="number"
              inputMode="numeric"
              min={5}
              max={1440}
              value={leadMinutes}
              invalid={leadError !== undefined}
              onChange={(event) => {
                onChange({ leadMinutes: event.target.value });
              }}
            />
          </Field>
        </div>
      )}
      <p className="text-sm font-medium" aria-live="polite">
        {trigger === undefined ? "Choose how many minutes before." : describeTrigger(trigger)}
      </p>
      <p className="text-sm text-muted">{EVENT_NOTES[event]}</p>
    </div>
  );
}

function FieldsFor(props: FieldsProps) {
  const { triggerType } = props.form;
  if (triggerType === "event") return <EventFields {...props} />;
  return <ConditionFields {...props} />;
}

export function TriggerFields(
  props: FieldsProps & {
    /** The saved schedule's next runs, or undefined when the form differs from it. */
    nextRuns: readonly string[] | undefined;
  },
) {
  const { form, errors, nextRuns, onChange } = props;
  const { triggerType, fixed } = form;
  const schedule = (
    <ScheduleFields form={form} errors={errors} nextRuns={nextRuns} onChange={onChange} />
  );
  if (fixed !== undefined) return schedule;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <span aria-hidden="true" className="text-sm font-medium">
          Trigger
        </span>
        <SegmentedControl
          label="Trigger"
          options={TRIGGERS}
          value={triggerType}
          onChange={(value) => {
            onChange({ triggerType: value });
          }}
        />
      </div>
      {triggerType === "schedule" ? (
        schedule
      ) : (
        <FieldsFor form={form} errors={errors} onChange={onChange} />
      )}
    </div>
  );
}
