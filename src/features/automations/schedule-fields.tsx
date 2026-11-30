"use client";
/**
 * The editor's "When" section (design 04 section 15): how often, the time and, for chosen days,
 * which days; a readable preview of the schedule and the next three run times. Run times come from
 * the server and are shown only while the form still matches the saved schedule.
 * Public: ScheduleFields.
 */
import { Checkbox, SegmentedControl } from "@/components/ui/controls";
import { Field, TextInput } from "@/components/ui/field";
import { describeSchedule, WEEKDAY_NAMES } from "@/contracts/automations";
import type { EditorForm, FormErrors, Frequency } from "./editor-form";
import { scheduleOfForm } from "./editor-form";
import { formatRunTime } from "./format";

const FREQUENCIES: readonly { value: Frequency; label: string }[] = [
  { value: "daily", label: "Every day" },
  { value: "weekdays", label: "Weekdays" },
  { value: "weekly", label: "Chosen days" },
];

/** Monday first, as people read a week. */
const WEEK = [1, 2, 3, 4, 5, 6, 0] as const;

function toggleDay(days: readonly number[], day: number, isOn: boolean): number[] {
  const rest = days.filter((chosen) => chosen !== day);
  return isOn ? [...rest, day].toSorted((a, b) => a - b) : rest;
}

function NextRuns({ nextRuns }: { nextRuns: readonly string[] | undefined }) {
  if (nextRuns === undefined) {
    return <p className="text-sm text-muted">Run times appear when you save.</p>;
  }
  if (nextRuns.length === 0) return null;
  return (
    <div className="text-sm">
      <p className="font-medium">Next runs</p>
      <ul className="mt-1 flex flex-col gap-0.5 text-muted">
        {nextRuns.map((at) => (
          <li key={at}>{formatRunTime(at)}</li>
        ))}
      </ul>
    </div>
  );
}

export function ScheduleFields(props: {
  form: EditorForm;
  errors: FormErrors;
  /** The saved schedule's next runs, or undefined when the form differs from it. */
  nextRuns: readonly string[] | undefined;
  onChange: (change: Partial<EditorForm>) => void;
}) {
  const { form, errors, nextRuns, onChange } = props;
  const { frequency, time, days } = form;
  const { time: timeError, days: daysError } = errors;
  const schedule = scheduleOfForm(form);
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <span aria-hidden="true" className="text-sm font-medium">
          How often
        </span>
        <SegmentedControl
          label="How often"
          options={FREQUENCIES}
          value={frequency}
          onChange={(value) => {
            onChange({ frequency: value });
          }}
        />
      </div>
      {frequency === "weekly" ? (
        <fieldset className="flex flex-col gap-1">
          <legend className="text-sm font-medium">Days</legend>
          <div className="flex flex-wrap gap-x-4">
            {WEEK.map((day) => (
              <Checkbox
                key={day}
                id={`automation-day-${String(day)}`}
                label={WEEKDAY_NAMES[day]}
                checked={days.includes(day)}
                onChange={(isOn) => {
                  onChange({ days: toggleDay(days, day, isOn) });
                }}
              />
            ))}
          </div>
          {daysError === undefined ? null : (
            <p role="alert" className="text-sm text-danger-soft-fg">
              {daysError}
            </p>
          )}
        </fieldset>
      ) : null}
      <div className="max-w-[200px]">
        <Field
          id="automation-time"
          label="Time"
          {...(timeError === undefined ? {} : { error: timeError })}
        >
          <TextInput
            id="automation-time"
            type="time"
            value={time}
            invalid={timeError !== undefined}
            onChange={(event) => {
              onChange({ time: event.target.value });
            }}
          />
        </Field>
      </div>
      <p className="text-sm font-medium" aria-live="polite">
        {schedule === undefined ? "Choose when it runs." : describeSchedule(schedule)}
      </p>
      <NextRuns nextRuns={nextRuns} />
    </div>
  );
}
