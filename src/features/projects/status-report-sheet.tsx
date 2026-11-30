"use client";
/**
 * Status report sheet (design 04, section 8): the generated report, each line with a source chip
 * that opens the record's tab, Copy for pasting the report elsewhere, and Save to documents, which
 * files it in the project's collection.
 */
import { useCallback, useState } from "react";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/dialog";
import { SourceChip } from "@/components/ui/source-chip";
import { useToast } from "@/components/ui/toast";
import type { ReportLine, StatusReport } from "@/contracts/projects";
import { LoadView } from "@/features/shell/load-view";
import { loadedValue, useLoad } from "@/features/shell/use-load";
import { fetchStatusReport, saveReportToDocuments } from "./api";

const TAB_OF: Record<ReportLine["source"]["kind"], string> = {
  project: "overview",
  milestone: "milestones",
  decision: "decisions",
  risk: "risks",
  activity: "activity",
};

const CHIP_TITLE: Record<ReportLine["source"]["kind"], string> = {
  project: "Project",
  milestone: "Milestone",
  decision: "Decision",
  risk: "Risk",
  activity: "Activity",
};

/** Plain text of the report for the clipboard: a heading per section and one line per statement. */
export function reportText(report: StatusReport): string {
  const { projectName, generatedAt, sections } = report;
  const body = sections.map(
    ({ title, lines }) => `${title}\n${lines.map(({ text }) => `- ${text}`).join("\n")}`,
  );
  return [`Status report: ${projectName} (${generatedAt.slice(0, 10)})`, ...body].join("\n\n");
}

function ReportBody({ report }: { report: StatusReport }) {
  const { projectId, sections } = report;
  return (
    <div className="flex flex-col gap-4">
      {sections.map(({ title, lines }) => (
        <section key={title} aria-label={title}>
          <h3 className="mb-1 font-semibold">{title}</h3>
          <ul className="flex flex-col gap-1.5">
            {lines.map(({ text, source }) => {
              const { kind, id } = source;
              return (
                <li key={`${id}-${text}`} className="flex flex-wrap items-center gap-x-2">
                  <span className="break-words">{text}</span>
                  <SourceChip
                    kind={kind}
                    title={CHIP_TITLE[kind]}
                    href={`/projects/${projectId}?tab=${TAB_OF[kind]}`}
                  />
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}

/** Mounted only while the sheet is open, so each opening loads the latest records. */
function useSaveReport(projectId: string, onSaved: () => void) {
  const toast = useToast();
  const [isSaving, setSaving] = useState(false);
  const save = async () => {
    setSaving(true);
    const result = await saveReportToDocuments(projectId);
    setSaving(false);
    if (result.kind === "failed") {
      const { message } = result;
      toast({ tone: "danger", title: "Could not save the report", description: message });
      return;
    }
    const { isNew } = result;
    toast({
      tone: "success",
      title: isNew ? "Report saved to documents" : "This report is already in documents",
    });
    onSaved();
  };
  return { isSaving, save };
}

function ReportLoader(props: { projectId: string; onSaved: () => void }) {
  const { projectId, onSaved } = props;
  const toast = useToast();
  const { isSaving, save } = useSaveReport(projectId, onSaved);
  const load = useCallback(() => fetchStatusReport(projectId), [projectId]);
  const { view, reload } = useLoad(load);
  const report = loadedValue(view);
  const copy = async () => {
    if (report === undefined) return;
    const isCopied = await navigator.clipboard.writeText(reportText(report)).then(
      () => true,
      () => false,
    );
    toast(
      isCopied
        ? { tone: "success", title: "Report copied" }
        : { tone: "danger", title: "Could not copy" },
    );
  };
  return (
    <>
      <LoadView view={view} what="the status report" onRetry={() => void reload()}>
        {(value) => <ReportBody report={value} />}
      </LoadView>
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="secondary" disabled={report === undefined} onClick={() => void copy()}>
          Copy
        </Button>
        <Button
          variant="primary"
          disabled={report === undefined}
          loading={isSaving}
          onClick={() => void save()}
        >
          Save to documents
        </Button>
      </div>
    </>
  );
}

export function StatusReportSheet(props: {
  projectId: string;
  open: boolean;
  onClose: () => void;
  /** Called after the report was filed, so a Documents tab on screen can reload. */
  onSaved: () => void;
}) {
  const { projectId, open, onClose, onSaved } = props;
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Status report"
      description="Written from this project's records. Each line links to its source."
    >
      {open ? <ReportLoader projectId={projectId} onSaved={onSaved} /> : null}
    </Sheet>
  );
}
