"use client";
/**
 * The editor's "If" section (design 04 section 15; AUT-2, ADR-118): optional conditions, added
 * with "Add condition". A planned run goes ahead only when every condition holds as it starts;
 * otherwise it is skipped with that reason. Run now and Retry ignore them. Public: IfFields.
 */
import { Button } from "@/components/ui/button";
import { Field, Select, TextInput } from "@/components/ui/field";
import { describeIfCondition, MAX_AUTOMATION_CONDITIONS } from "@/contracts/automations";
import { ifConditionOf, NEW_IF_ROW, type EditorForm, type IfRow } from "./editor-form";
import { CONDITIONS } from "./trigger-fields";

type RowProps = {
  row: IfRow;
  index: number;
  onChange: (row: IfRow) => void;
  onRemove: () => void;
};

function ConditionRow({ row, index, onChange, onRemove }: RowProps) {
  const { condition, days } = row;
  const number = String(index + 1);
  const selectId = `automation-if-${number}`;
  const daysId = `automation-if-${number}-days`;
  const isDaysValid = ifConditionOf(row) !== undefined;
  return (
    <li className="flex flex-col gap-3 rounded-sm border border-border p-3">
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1 basis-56">
          <Field id={selectId} label={`Condition ${number}`}>
            <Select
              id={selectId}
              value={condition}
              options={CONDITIONS}
              onChange={(choice) => {
                onChange({ ...row, condition: choice });
              }}
            />
          </Field>
        </div>
        {condition === "project_inactive" ? (
          <div className="w-[160px]">
            <Field
              id={daysId}
              label="Days without activity"
              {...(isDaysValid ? {} : { error: "Choose 1 to 90 days." })}
            >
              <TextInput
                id={daysId}
                type="number"
                inputMode="numeric"
                min={1}
                max={90}
                value={days}
                invalid={!isDaysValid}
                onChange={(event) => {
                  onChange({ ...row, days: event.target.value });
                }}
              />
            </Field>
          </div>
        ) : null}
        <Button
          variant="ghost"
          size="sm"
          aria-label={`Remove condition ${number}`}
          onClick={onRemove}
        >
          Remove
        </Button>
      </div>
    </li>
  );
}

/** "Runs only if a task is overdue and …", or the reason the section is incomplete. */
function preview(rows: readonly IfRow[]): string {
  const parts = rows.map(ifConditionOf);
  if (parts.some((part) => part === undefined)) return "Choose the number of days.";
  const words = parts.flatMap((part) => (part === undefined ? [] : [describeIfCondition(part)]));
  return `Runs only if ${words.join(" and ")}.`;
}

export function IfFields(props: {
  form: EditorForm;
  onChange: (change: Partial<EditorForm>) => void;
}) {
  const { form, onChange } = props;
  const { ifConditions } = form;
  const update = (rows: readonly IfRow[]) => {
    onChange({ ifConditions: rows });
  };
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted">
        Optional. A planned run goes ahead only when every condition holds as it starts; otherwise
        it is skipped and the Runs tab says why. Run now ignores them.
      </p>
      {ifConditions.length === 0 ? null : (
        <>
          <ul className="flex flex-col gap-3" aria-label="Conditions">
            {ifConditions.map((row, index) => (
              <ConditionRow
                // Rows have no identity of their own and every field is controlled, so the
                // place is the key.
                key={index}
                row={row}
                index={index}
                onChange={(next) => {
                  update(ifConditions.map((was, at) => (at === index ? next : was)));
                }}
                onRemove={() => {
                  update(ifConditions.filter((_, at) => at !== index));
                }}
              />
            ))}
          </ul>
          <p className="text-sm font-medium" aria-live="polite">
            {preview(ifConditions)}
          </p>
        </>
      )}
      {ifConditions.length >= MAX_AUTOMATION_CONDITIONS ? (
        <p className="text-sm text-muted">You can add up to 3 conditions.</p>
      ) : (
        <div>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              update([...ifConditions, NEW_IF_ROW]);
            }}
          >
            Add condition
          </Button>
        </div>
      )}
    </div>
  );
}
