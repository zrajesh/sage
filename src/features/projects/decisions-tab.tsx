"use client";
/** Decisions tab (design 04, section 8): the decision log with date, decision, reason, alternatives. */
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, Textarea, TextInput } from "@/components/ui/field";
import type { ProjectDetail } from "@/contracts/projects";
import { useDayFormat } from "./use-day-format";
import { NoneYet, TabSection } from "./item-list";
import type { ProjectActions } from "./use-project";

type Decision = ProjectDetail["decisions"][number];

const today = () => new Date().toISOString().slice(0, 10);

function DecisionForm(props: { actions: ProjectActions; onDone: () => void }) {
  const { actions, onDone } = props;
  const [draft, setDraft] = useState({
    decidedOn: today(),
    decision: "",
    reason: "",
    alternatives: "",
  });
  const { decidedOn, decision, reason, alternatives } = draft;
  const text = (key: "decision" | "reason" | "alternatives", label: string, optional: boolean) => (
    <Field id={`decision-${key}`} label={label} optional={optional}>
      <Textarea
        id={`decision-${key}`}
        rows={2}
        maxLength={key === "decision" ? 1000 : 2000}
        value={draft[key]}
        onChange={(event) => {
          setDraft({ ...draft, [key]: event.target.value });
        }}
      />
    </Field>
  );
  return (
    <form
      className="flex flex-col gap-3 rounded-md border border-border p-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (decision.trim() === "" || decidedOn === "") return;
        void actions
          .add("decisions", {
            decidedOn,
            decision: decision.trim(),
            reason: reason.trim(),
            alternatives: alternatives.trim(),
          })
          .then((isSaved) => {
            if (isSaved) onDone();
          });
      }}
    >
      <Field id="decision-date" label="Date">
        <TextInput
          id="decision-date"
          type="date"
          required
          value={decidedOn}
          onChange={(event) => {
            setDraft({ ...draft, decidedOn: event.target.value });
          }}
        />
      </Field>
      {text("decision", "Decision", false)}
      {text("reason", "Reason", true)}
      {text("alternatives", "Alternatives considered", true)}
      <div className="flex justify-end gap-2">
        <Button variant="secondary" onClick={onDone}>
          Cancel
        </Button>
        <Button variant="primary" type="submit" loading={actions.isBusy}>
          Record decision
        </Button>
      </div>
    </form>
  );
}

function DecisionRow({ item }: { item: Decision }) {
  const { decidedOn, decision, reason, alternatives } = item;
  const formatDay = useDayFormat();
  return (
    <li className="flex flex-col gap-1 border-b border-border py-3 last:border-b-0">
      <span className="text-sm text-muted">{formatDay(decidedOn)}</span>
      <span className="font-medium break-words whitespace-pre-wrap">{decision}</span>
      {reason === "" ? null : <span className="text-sm break-words">Why: {reason}</span>}
      {alternatives === "" ? null : (
        <span className="text-sm break-words text-muted">Alternatives: {alternatives}</span>
      )}
    </li>
  );
}

export function DecisionsTab(props: { decisions: readonly Decision[]; actions: ProjectActions }) {
  const { decisions, actions } = props;
  const [isAdding, setAdding] = useState(false);
  return (
    <TabSection
      title="Decisions"
      action={
        <Button
          variant="primary"
          size="sm"
          onClick={() => {
            setAdding(true);
          }}
        >
          Record decision
        </Button>
      }
    >
      {isAdding ? (
        <DecisionForm
          actions={actions}
          onDone={() => {
            setAdding(false);
          }}
        />
      ) : null}
      {decisions.length === 0 ? (
        <NoneYet>
          No decisions recorded. Note what was chosen and why, so it is not argued twice.
        </NoneYet>
      ) : (
        <ul aria-label="Decisions">
          {decisions.map((item) => (
            <DecisionRow key={item.id} item={item} />
          ))}
        </ul>
      )}
    </TabSection>
  );
}
