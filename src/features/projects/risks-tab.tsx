"use client";
/** Risks tab (design 04, section 8): risk rows with likelihood, impact and mitigation. */
import { useState } from "react";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, Select, Textarea, TextInput } from "@/components/ui/field";
import { RISK_LEVEL_VALUES, type ProjectDetail, type RiskBody } from "@/contracts/projects";
import { NoneYet, TabSection } from "./item-list";
import type { ProjectActions } from "./use-project";

type Risk = ProjectDetail["risks"][number];
type Level = RiskBody["likelihood"];

const LEVEL_OPTIONS = RISK_LEVEL_VALUES.map((value) => ({
  value,
  label: `${value.charAt(0).toUpperCase()}${value.slice(1)}`,
}));
const LEVEL_TONE: Record<Level, BadgeTone> = { low: "neutral", medium: "warning", high: "danger" };

const EMPTY = {
  title: "",
  likelihood: "medium" as Level,
  impact: "medium" as Level,
  mitigation: "",
};

function LevelSelect(props: {
  id: string;
  label: string;
  value: Level;
  onChange: (v: Level) => void;
}) {
  const { id, label, value, onChange } = props;
  return (
    <Field id={id} label={label}>
      <Select
        id={id}
        className="w-full"
        value={value}
        options={LEVEL_OPTIONS}
        onChange={onChange}
      />
    </Field>
  );
}

function RiskForm(props: { actions: ProjectActions; onDone: () => void }) {
  const { actions, onDone } = props;
  const { add, isBusy } = actions;
  const [draft, setDraft] = useState(EMPTY);
  const { title, likelihood, impact, mitigation } = draft;
  return (
    <form
      className="flex flex-col gap-3 rounded-md border border-border p-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (title.trim() === "") return;
        void add("risks", {
          title: title.trim(),
          likelihood,
          impact,
          mitigation: mitigation.trim(),
        }).then((isSaved) => {
          if (isSaved) onDone();
        });
      }}
    >
      <Field id="risk-title" label="Risk">
        <TextInput
          id="risk-title"
          required
          maxLength={300}
          value={title}
          onChange={(event) => {
            setDraft({ ...draft, title: event.target.value });
          }}
        />
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <LevelSelect
          id="risk-likelihood"
          label="Likelihood"
          value={likelihood}
          onChange={(value) => {
            setDraft({ ...draft, likelihood: value });
          }}
        />
        <LevelSelect
          id="risk-impact"
          label="Impact"
          value={impact}
          onChange={(value) => {
            setDraft({ ...draft, impact: value });
          }}
        />
      </div>
      <Field id="risk-mitigation" label="Mitigation" optional>
        <Textarea
          id="risk-mitigation"
          rows={2}
          maxLength={2000}
          value={mitigation}
          onChange={(event) => {
            setDraft({ ...draft, mitigation: event.target.value });
          }}
        />
      </Field>
      <div className="flex justify-end gap-2">
        <Button variant="secondary" onClick={onDone}>
          Cancel
        </Button>
        <Button variant="primary" type="submit" loading={isBusy}>
          Add risk
        </Button>
      </div>
    </form>
  );
}

function RiskRow(props: { risk: Risk; actions: ProjectActions }) {
  const { risk, actions } = props;
  const { change } = actions;
  const { id, title, likelihood, impact, mitigation, status } = risk;
  const isOpen = status === "open";
  return (
    <li className="flex flex-col gap-2 border-b border-border py-3 last:border-b-0 sm:flex-row sm:items-start sm:justify-between">
      <div className="flex min-w-0 flex-col gap-1">
        <span className={`font-medium break-words ${isOpen ? "" : "text-muted line-through"}`}>
          {title}
        </span>
        <span className="flex flex-wrap gap-2">
          <Badge tone={LEVEL_TONE[likelihood]}>Likelihood {likelihood}</Badge>
          <Badge tone={LEVEL_TONE[impact]}>Impact {impact}</Badge>
          {isOpen ? null : <Badge>Closed</Badge>}
        </span>
        {mitigation === "" ? null : (
          <span className="text-sm break-words text-muted">Mitigation: {mitigation}</span>
        )}
      </div>
      <Button
        size="sm"
        variant="ghost"
        aria-label={`${isOpen ? "Close" : "Reopen"} risk: ${title}`}
        onClick={() => {
          void change({ kind: "risks", itemId: id }, { status: isOpen ? "closed" : "open" });
        }}
      >
        {isOpen ? "Close" : "Reopen"}
      </Button>
    </li>
  );
}

export function RisksTab(props: { risks: readonly Risk[]; actions: ProjectActions }) {
  const { risks, actions } = props;
  const [isAdding, setAdding] = useState(false);
  return (
    <TabSection
      title="Risks"
      action={
        <Button
          variant="primary"
          size="sm"
          onClick={() => {
            setAdding(true);
          }}
        >
          Add risk
        </Button>
      }
    >
      {isAdding ? (
        <RiskForm
          actions={actions}
          onDone={() => {
            setAdding(false);
          }}
        />
      ) : null}
      {risks.length === 0 ? (
        <NoneYet>
          No risks recorded. Write down what could stop this project and how to soften it.
        </NoneYet>
      ) : (
        <ul aria-label="Risks">
          {risks.map((risk) => (
            <RiskRow key={risk.id} risk={risk} actions={actions} />
          ))}
        </ul>
      )}
    </TabSection>
  );
}
