"use client";
/**
 * Automation editor (design 04 section 15; design 06 section 5): a builder with numbered sections,
 * When and Then, a summary of the expected cost, and the actions Test run, Save and Activate. On
 * wide screens the summary is a side card; on phones it is a collapsible bar pinned above the
 * actions. Saved automations also have a Runs tab. Public: AutomationEditor.
 */
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs } from "@/components/ui/controls";
import { Field, Select, TextInput } from "@/components/ui/field";
import { Banner, Skeleton } from "@/components/ui/surface";
import type { AutomationDetail } from "@/contracts/automations";
import { LoadView } from "@/features/shell/load-view";
import { AutomationRuns } from "./automation-runs";
import { EditorActions, SummaryBar, SummaryCard } from "./editor-summary";
import type { BriefingKind } from "@/contracts/briefings";
import type { ActionChoice, EditorForm, FormErrors, ResearchAction } from "./editor-form";
import { ScheduleFields } from "./schedule-fields";
import { templateForm } from "./templates";
import { useAutomationEditor } from "./use-automation-editor";

type Tab = "setup" | "runs";

const errorOf = (error: string | undefined) => (error === undefined ? {} : { error });
const TABS: readonly { value: Tab; label: string }[] = [
  { value: "setup", label: "Setup" },
  { value: "runs", label: "Runs" },
];

const STATUS_LABEL = { draft: "Draft", active: "On", paused: "Paused" } as const;

function Step({ number, title, children }: { number: number; title: string; children: ReactNode }) {
  const headingId = `automation-step-${String(number)}`;
  return (
    <section
      aria-labelledby={headingId}
      className="flex flex-col gap-4 rounded-md border border-border bg-surface p-4 sm:p-5"
    >
      <h2 id={headingId} className="flex items-center gap-2 text-base font-semibold">
        <span
          aria-hidden="true"
          className="inline-flex size-6 items-center justify-center rounded-full bg-accent-soft text-sm text-accent-soft-fg"
        >
          {number}
        </span>
        {title}
      </h2>
      {children}
    </section>
  );
}

const DEPTH_LABEL: Record<ResearchAction["depth"], string> = {
  quick: "Quick",
  standard: "Standard",
  deep: "Deep",
};

/** A research monitor's action is shown, not edited: its topic and depth come from the research dialog. */
function ResearchThen({ action }: { action: ResearchAction }) {
  const { topic, depth } = action;
  return (
    <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm">
      <dt className="text-muted">Action</dt>
      <dd>Research a topic</dd>
      <dt className="text-muted">Topic</dt>
      <dd className="font-medium [overflow-wrap:anywhere]">{topic}</dd>
      <dt className="text-muted">Depth</dt>
      <dd>{DEPTH_LABEL[depth]}</dd>
      <dd className="col-span-2 text-muted">
        Each run files a new report in Knowledge. To change the topic or depth, start a new research
        and choose to monitor it weekly.
      </dd>
    </dl>
  );
}

const ACTION_OPTIONS: readonly { value: ActionChoice; label: string }[] = [
  { value: "create_task", label: "Create a task" },
  { value: "briefing", label: "Send briefing" },
];

const BRIEFING_OPTIONS: readonly { value: BriefingKind; label: string }[] = [
  { value: "daily", label: "Daily briefing" },
  { value: "weekly", label: "Weekly review" },
];

const BRIEFING_HELP: Record<BriefingKind, string> = {
  daily: "Each run prepares today's briefing on Home and tells you it is ready.",
  weekly: "Each run prepares a review of the last seven days on Home and tells you it is ready.",
};

type ThenProps = {
  form: EditorForm;
  errors: FormErrors;
  onChange: (change: Partial<EditorForm>) => void;
};

function ActionFields({ form, errors, onChange }: ThenProps) {
  const { actionType, taskTitle, briefingKind } = form;
  if (actionType === "briefing") {
    return (
      <Field id="automation-briefing-kind" label="Briefing" help={BRIEFING_HELP[briefingKind]}>
        <Select
          id="automation-briefing-kind"
          value={briefingKind}
          options={BRIEFING_OPTIONS}
          onChange={(kind) => {
            onChange({ briefingKind: kind });
          }}
        />
      </Field>
    );
  }
  return (
    <Field
      id="automation-task-title"
      label="Task title"
      help="Each run adds a task with this title to your Inbox."
      {...errorOf(errors.taskTitle)}
    >
      <TextInput
        id="automation-task-title"
        value={taskTitle}
        maxLength={200}
        invalid={errors.taskTitle !== undefined}
        onChange={(event) => {
          onChange({ taskTitle: event.target.value });
        }}
      />
    </Field>
  );
}

function ThenFields(props: ThenProps) {
  const { form, onChange } = props;
  const { actionType, research } = form;
  if (research !== undefined) return <ResearchThen action={research} />;
  return (
    <>
      <Field id="automation-action" label="Action">
        <Select
          id="automation-action"
          value={actionType}
          options={ACTION_OPTIONS}
          onChange={(choice) => {
            onChange({ actionType: choice });
          }}
        />
      </Field>
      <ActionFields {...props} />
    </>
  );
}

function PausedBanner({
  detail,
  onResume,
  busy,
}: {
  detail: AutomationDetail | undefined;
  onResume: () => void;
  busy: boolean;
}) {
  if (detail?.pausedReason !== "repeated_failures") return null;
  return (
    <Banner tone="warning">
      <span className="flex flex-wrap items-center justify-between gap-2">
        <span>Paused after 3 failures. Check the Runs tab, then resume when it is fixed.</span>
        <Button variant="primary" size="sm" loading={busy} onClick={onResume}>
          Resume
        </Button>
      </span>
    </Banner>
  );
}

type Editor = ReturnType<typeof useAutomationEditor>;

const resultKindOf = (detail: AutomationDetail | undefined) =>
  detail?.action.type === "research" ? "research" : "task";

function SetupPanel({ editor }: { editor: Editor }) {
  const { detail, form, errors, isDirty, change, testPreview } = editor;
  const { name } = form;
  const nextRuns = detail === undefined || isDirty ? undefined : detail.nextRuns;
  return (
    <div className="flex flex-col gap-4">
      {testPreview === null ? null : <Banner>Test run: {testPreview} Nothing was changed.</Banner>}
      <Field id="automation-name" label="Name" {...errorOf(errors.name)}>
        <TextInput
          id="automation-name"
          value={name}
          maxLength={120}
          invalid={errors.name !== undefined}
          onChange={(event) => {
            change({ name: event.target.value });
          }}
        />
      </Field>
      <Step number={1} title="When">
        <ScheduleFields form={form} errors={errors} nextRuns={nextRuns} onChange={change} />
      </Step>
      <Step number={2} title="Then">
        <ThenFields form={form} errors={errors} onChange={change} />
      </Step>
    </div>
  );
}

function EditorBody({
  editor,
  automationId,
}: {
  editor: Editor;
  automationId: string | undefined;
}) {
  const { detail, busy, run } = editor;
  const [tab, setTab] = useState<Tab>("setup");
  const isSaved = automationId !== undefined;
  const status = detail?.status ?? "draft";
  return (
    <div className="flex flex-col gap-4">
      <PausedBanner
        detail={detail}
        busy={busy === "activate"}
        onResume={() => {
          run("activate");
        }}
      />
      {isSaved ? <Tabs label="Automation" options={TABS} value={tab} onChange={setTab} /> : null}
      {tab === "runs" && automationId !== undefined ? (
        <div role="tabpanel" aria-label="Runs">
          <AutomationRuns
            key={editor.runsVersion}
            automationId={automationId}
            resultKind={resultKindOf(detail)}
          />
        </div>
      ) : (
        <div
          role={isSaved ? "tabpanel" : undefined}
          aria-label={isSaved ? "Setup" : undefined}
          className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_300px] lg:items-start"
        >
          <div className="flex flex-col gap-4">
            <SetupPanel editor={editor} />
            <div className="hidden lg:flex">
              <EditorActions status={status} busy={busy} onAction={run} />
            </div>
          </div>
          <div className="hidden lg:block">
            <SummaryCard detail={detail} />
          </div>
          <SummaryBar detail={detail}>
            <EditorActions status={status} busy={busy} onAction={run} />
          </SummaryBar>
        </div>
      )}
    </div>
  );
}

/** A new automation opens empty, or with a template's form (`template` from the list's strip). */
export function AutomationEditor(props: { automationId?: string; template?: string }) {
  const { automationId, template } = props;
  const editor = useAutomationEditor(automationId, templateForm(template));
  const { view, reload, detail } = editor;
  const { name, status } = detail ?? { name: "Automation", status: undefined };
  const title = automationId === undefined ? "New automation" : name;
  return (
    <div className="mx-auto flex w-full max-w-[1100px] flex-col gap-4">
      <Link href="/automations" className="text-sm text-muted hover:text-text hover:underline">
        ← Automations
      </Link>
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-2xl font-semibold break-words">{title}</h1>
        {status === undefined ? null : <Badge>{STATUS_LABEL[status]}</Badge>}
      </div>
      {automationId === undefined ? (
        <EditorBody editor={editor} automationId={undefined} />
      ) : (
        <LoadView
          view={view}
          what="the automation"
          onRetry={() => void reload()}
          placeholder={<Skeleton className="h-64 w-full" />}
        >
          {() => <EditorBody editor={editor} automationId={automationId} />}
        </LoadView>
      )}
    </div>
  );
}
