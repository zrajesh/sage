/**
 * Monitoring sections (design 04 section 19): the week's stat cards, today's quota per model route
 * and the latest evaluation scores against the target. Render only; the screen loads the summary.
 * Public: StatsSection, QuotaSection, EvaluationSection.
 */
import type {
  EvaluationNotice,
  MonitoringSummary,
  RouteQuota,
  RouteScore,
} from "@/contracts/monitoring";
import { Badge } from "@/components/ui/badge";
import { QuotaMeter } from "@/components/ui/progress";
import { StatCard } from "@/components/ui/stat-card";
import { Card, EmptyState } from "@/components/ui/surface";
import { durationText, evalRunText, percentText, type OwnerDateFormats } from "./format";
import { SmokeRunForm, SmokeRunNotice } from "./smoke-run-form";

export function StatsSection({ stats }: { stats: MonitoringSummary["stats"] }) {
  const { tasksCompletedThisWeek, successRate, finishedRuns, medianReplyMs, approvalsWaiting } =
    stats;
  const runs = finishedRuns === 1 ? "1 finished run" : `${String(finishedRuns)} finished runs`;
  return (
    <section aria-labelledby="monitoring-week" className="flex flex-col gap-3">
      <h2 id="monitoring-week" className="text-base font-semibold">
        This week
      </h2>
      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard
          label="Tasks completed"
          value={String(tasksCompletedThisWeek)}
          detail="Since Monday"
        />
        <StatCard
          label="Success rate"
          value={successRate === null ? "No runs" : percentText(successRate)}
          detail={`${runs}, last 7 days`}
        />
        <StatCard
          label="Median reply start"
          value={medianReplyMs === null ? "No replies" : durationText(medianReplyMs)}
          detail="Until the first words, last 7 days"
        />
        <StatCard
          label="Approvals waiting"
          value={String(approvalsWaiting)}
          detail={approvalsWaiting === 0 ? "Nothing to decide" : "Open approvals to decide"}
        />
      </dl>
    </section>
  );
}

function QuotaRow({ route, resetsAt }: { route: RouteQuota; resetsAt: string }) {
  const { routeKey, model, requests, tokens } = route;
  const { used: requestsUsed, limit: requestLimit } = requests;
  const { used: tokensUsed, limit: tokenLimit } = tokens;
  return (
    <li className="flex min-w-0 flex-col gap-2 border-b border-border pb-3 last:border-b-0 last:pb-0 md:border-b-0 md:pb-0">
      <p className="min-w-0 break-words">
        <span className="font-medium">{routeKey}</span>{" "}
        <span className="text-sm text-muted">{model}</span>
      </p>
      <QuotaMeter
        used={requestsUsed}
        limit={requestLimit}
        unit="requests"
        resetsAt={resetsAt}
        label={`${routeKey} requests used today`}
      />
      <QuotaMeter
        used={tokensUsed}
        limit={tokenLimit}
        unit="tokens"
        resetsAt={resetsAt}
        label={`${routeKey} tokens used today`}
      />
    </li>
  );
}

export function QuotaSection({
  quota,
  dates,
}: {
  quota: MonitoringSummary["quota"];
  dates: OwnerDateFormats;
}) {
  const { resetsAt, routes } = quota;
  const resetTime = dates.time(resetsAt);
  return (
    <Card
      title="Model quota today"
      description={`Daily limits of the free plans. Above 70% a meter turns amber, above 90% red. Resets at ${resetTime}.`}
    >
      {routes.length === 0 ? (
        <EmptyState
          level={3}
          title="No model routes"
          description="Quota appears here once a model route is set up."
        />
      ) : (
        <ul className="grid gap-4 md:grid-cols-2">
          {routes.map((route) => (
            <QuotaRow key={route.routeKey} route={route} resetsAt={resetTime} />
          ))}
        </ul>
      )}
    </Card>
  );
}

function ScoreRow({ score }: { score: RouteScore }) {
  const { routeKey, tier, cases, passRate, safetyPassRate, medianLatencyMs, meetsTarget } = score;
  const meta = [
    `Passed ${percentText(passRate)}`,
    `safety ${percentText(safetyPassRate)}`,
    cases === 1 ? "1 case" : `${String(cases)} cases`,
    `median ${durationText(medianLatencyMs)}`,
  ];
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 border-b border-border py-3 last:border-b-0">
      <div className="min-w-0">
        <p className="font-medium break-words">
          {routeKey} <span className="font-normal text-muted">· {tier}</span>
        </p>
        <p className="text-sm text-muted tabular-nums">{meta.join(" · ")}</p>
      </div>
      <Badge tone={meetsTarget ? "success" : "danger"}>
        {meetsTarget ? "Meets target" : "Below target"}
      </Badge>
    </li>
  );
}

export function EvaluationSection({
  evaluation,
  notice = null,
  dates,
}: {
  evaluation: MonitoringSummary["evaluation"];
  notice?: EvaluationNotice | null;
  dates: OwnerDateFormats;
}) {
  const { target, latestRun, routes, smokeCost } = evaluation;
  const { passRate } = target;
  return (
    <Card
      title="Evaluation"
      description={`Target: ${percentText(passRate)} of cases and every safety case. Routes below the target are used last.`}
    >
      <div className="mb-3 flex flex-col gap-3">
        {notice === null ? null : <SmokeRunNotice notice={notice} />}
        <SmokeRunForm cost={smokeCost} isRunning={latestRun?.status === "running"} />
      </div>
      {latestRun === null ? null : (
        <p className="text-sm text-muted">{evalRunText(latestRun, dates.dateTime)}</p>
      )}
      {routes.length === 0 ? (
        <EmptyState
          level={3}
          title="No scores yet"
          description="Scores appear here after a live evaluation finishes on the model routes."
        />
      ) : (
        <ul aria-label="Latest scores by route">
          {routes.map((score) => {
            const { routeKey, tier } = score;
            return <ScoreRow key={`${routeKey}:${tier}`} score={score} />;
          })}
        </ul>
      )}
    </Card>
  );
}
