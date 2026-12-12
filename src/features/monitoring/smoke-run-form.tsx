/**
 * "Run smoke evaluation" (design 04 section 19, ADR-094): a plain form the server answers with a
 * redirect back to the screen, so it works without any script; the quota it uses is shown beside it.
 * Disabled while a live evaluation is running. Public: SmokeRunForm, SmokeRunNotice, smokeCostText.
 */
import type { EvaluationNotice, MonitoringSummary } from "@/contracts/monitoring";
import { Button } from "@/components/ui/button";
import { Banner } from "@/components/ui/surface";
import { countText } from "./format";

type SmokeCost = MonitoringSummary["evaluation"]["smokeCost"];

export function smokeCostText(cost: SmokeCost): string {
  const { cases, routes, requests, tokens } = cost;
  const used =
    tokens === null
      ? `about ${countText(requests)} requests`
      : `about ${countText(requests)} requests and ${countText(tokens)} tokens`;
  const scope = `${String(cases)} cases on ${String(routes)} ${routes === 1 ? "route" : "routes"}`;
  return `Uses ${used} of today's quota (${scope}).`;
}

const NOTICE_TEXT: Record<EvaluationNotice, { tone: "info" | "warning"; text: string }> = {
  queued: { tone: "info", text: "Smoke evaluation started. Refresh to see its progress." },
  running: { tone: "warning", text: "An evaluation is already running. Wait for it to finish." },
  limited: { tone: "warning", text: "Too many evaluations started recently. Try again later." },
  failed: { tone: "warning", text: "The smoke evaluation could not start. Try again in a moment." },
};

export function SmokeRunNotice({ notice }: { notice: EvaluationNotice }) {
  const { tone, text } = NOTICE_TEXT[notice];
  return <Banner tone={tone}>{text}</Banner>;
}

export function SmokeRunForm({ cost, isRunning }: { cost: SmokeCost; isRunning: boolean }) {
  return (
    <form
      method="post"
      action="/api/v1/monitoring/evaluations"
      className="flex flex-wrap items-center gap-x-3 gap-y-2"
    >
      <Button type="submit" variant="secondary" size="sm" disabled={isRunning}>
        Run smoke evaluation
      </Button>
      <p className="text-sm text-muted">
        {isRunning ? "An evaluation is running now." : smokeCostText(cost)}
      </p>
    </form>
  );
}
