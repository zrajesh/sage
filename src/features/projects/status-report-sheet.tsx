"use client";
/**
 * Status report sheet (design 04, section 8): the generated report, each line with a source chip
 * that opens the record's tab, and Copy for pasting the report elsewhere.
 */
import { useCallback } from "react";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/dialog";
import { SourceChip } from "@/components/ui/source-chip";
import { useToast } from "@/components/ui/toast";
import type { ReportLine, StatusReport } from "@/contracts/projects";
import { LoadView } from "@/features/shell/load-view";
import { loadedValue, useLoad } from "@/features/shell/use-load";
import { fetchStatusReport } from "./api";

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
function ReportLoader({ projectId }: { projectId: string }) {
  const toast = useToast();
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
      <div className="flex justify-end">
        <Button variant="secondary" disabled={report === undefined} onClick={() => void copy()}>
          Copy
        </Button>
      </div>
    </>
  );
}

export function StatusReportSheet(props: {
  projectId: string;
  open: boolean;
  onClose: () => void;
}) {
  const { projectId, open, onClose } = props;
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Status report"
      description="Written from this project's records. Each line links to its source."
    >
      {open ? <ReportLoader projectId={projectId} /> : null}
    </Sheet>
  );
}
