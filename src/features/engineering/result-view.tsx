/**
 * Engineering result (ENG, ADR-070, ADR-124). Responsibility: show a checked answer: the summary
 * (a documentation draft keeps its line breaks), findings with severity and `file:line` or the
 * issue number, how many unsupported findings were left out, and the files or issues Sage did not
 * read; or why there is no answer. Public: EngineeringResultView.
 */
import { Badge, type BadgeTone } from "@/components/ui/badge";
import {
  MAX_SHOWN_FINDINGS,
  type EngineeringFinding,
  type EngineeringResult,
} from "@/contracts/engineering";

const TONES: Record<"high" | "medium" | "low", BadgeTone> = {
  high: "danger",
  medium: "warning",
  low: "neutral",
};

const timeFormat = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit" });

function citationOf(finding: EngineeringFinding): string {
  if ("issue" in finding) {
    const { issue } = finding;
    return `#${String(issue)}`;
  }
  const { path, line } = finding;
  return `${path}:${String(line)}`;
}

function Unread({ paths }: { paths: string[] }) {
  if (paths.length === 0) {
    return <p className="text-sm text-muted">Sage read everything relevant.</p>;
  }
  return (
    <section aria-label="Files not read" className="flex flex-col gap-1">
      <h3 className="text-sm font-medium">Not read ({paths.length})</h3>
      <ul className="flex flex-col gap-0.5 text-sm text-muted">
        {paths.map((path) => (
          <li key={path} className="break-all font-mono">
            {path}
          </li>
        ))}
      </ul>
    </section>
  );
}

export function EngineeringResultView({ result }: { result: EngineeringResult }) {
  const { status } = result;
  if (status === "waiting") {
    const { resetAt } = result;
    return (
      <p role="status" className="text-sm">
        Today&apos;s model limit is used up. Ask again after {timeFormat.format(new Date(resetAt))}.
      </p>
    );
  }
  if (status === "failed") {
    return (
      <p role="alert" className="text-sm text-danger">
        Sage could not write a checked answer. Try again later.
      </p>
    );
  }
  const { answer } = result;
  const { summary, findings, droppedFindings, moreFindings, unread } = answer;
  return (
    <div className="flex flex-col gap-4">
      <p className="text-xs text-muted">From external content</p>
      <p className="whitespace-pre-wrap break-words text-sm">{summary}</p>
      {findings.length === 0 ? (
        <p className="text-sm text-muted">No findings.</p>
      ) : (
        <ol aria-label="Findings" className="flex flex-col gap-3">
          {findings.map((finding) => {
            const { text, severity } = finding;
            const citation = citationOf(finding);
            return (
              <li key={`${citation}:${text}`} className="flex flex-col gap-1">
                <span className="flex flex-wrap items-center gap-2">
                  <Badge tone={TONES[severity]}>{severity}</Badge>
                  <code className="break-all text-xs text-muted">{citation}</code>
                </span>
                <span className="text-sm">{text}</span>
              </li>
            );
          })}
        </ol>
      )}
      {moreFindings > 0 ? (
        <p className="text-sm text-muted">
          {moreFindings} more {moreFindings === 1 ? "finding is" : "findings are"} not shown. Sage
          shows the first {MAX_SHOWN_FINDINGS}.
        </p>
      ) : null}
      {droppedFindings > 0 ? (
        <p className="text-sm text-muted">
          {droppedFindings} {droppedFindings === 1 ? "finding was" : "findings were"} left out
          because {droppedFindings === 1 ? "it" : "they"} cited nothing Sage read.
        </p>
      ) : null}
      <Unread paths={unread} />
    </div>
  );
}
