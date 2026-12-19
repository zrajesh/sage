/**
 * Overview tab (design 04, section 8): objective, what the health is based on, the next
 * recommended action with its source, the next open milestone, open risks and recent activity,
 * each read from stored records.
 */
import { Card } from "@/components/ui/surface";
import { SourceChip } from "@/components/ui/source-chip";
import type { ProjectDetail, ReportLine } from "@/contracts/projects";
import { TaskFromRecommendation } from "@/features/tasks/task-from-recommendation";
import { ActivityList } from "./activity-list";
import { useDayFormat } from "./use-day-format";

const RECENT = 5;

function nextMilestone(
  milestones: ProjectDetail["milestones"],
  formatDay: (isoDate: string) => string,
): string {
  const open = milestones.filter(({ completedAt }) => completedAt === null);
  if (open.length === 0)
    return milestones.length === 0 ? "No milestones yet." : "All milestones are complete.";
  const [first] = [...open].sort((a, b) =>
    (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999"),
  );
  if (first === undefined) return "";
  const { title, dueDate } = first;
  return dueDate === null ? title : `${title}, due ${formatDay(dueDate)}`;
}

const SOURCE_TAB: Record<ReportLine["source"]["kind"], string> = {
  project: "overview",
  milestone: "milestones",
  decision: "decisions",
  risk: "risks",
  activity: "activity",
};

const SOURCE_TITLE: Record<ReportLine["source"]["kind"], string> = {
  project: "Project",
  milestone: "Milestone",
  decision: "Decision",
  risk: "Risk",
  activity: "Activity",
};

function Recommendation(props: { projectId: string; line: ReportLine }) {
  const { projectId, line } = props;
  const { text, source } = line;
  const { kind } = source;
  return (
    <p className="flex flex-wrap items-center gap-x-2">
      <span className="break-words">{text}</span>
      {kind === "project" ? null : (
        <SourceChip
          kind={kind}
          title={SOURCE_TITLE[kind]}
          href={`/projects/${projectId}?tab=${SOURCE_TAB[kind]}`}
        />
      )}
    </p>
  );
}

export function OverviewTab({ detail }: { detail: ProjectDetail }) {
  const formatDay = useDayFormat();
  const { project, milestones, risks, activity, recommendation } = detail;
  const { id: projectId, objective, description, health, status } = project;
  const { reasons } = health;
  const openRisks = risks.filter(({ status }) => status === "open");
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card title="Objective">
        <p className="break-words whitespace-pre-wrap">
          {objective === "" ? "No objective yet." : objective}
        </p>
        {description === "" ? null : (
          <p className="mt-2 break-words whitespace-pre-wrap text-muted">{description}</p>
        )}
      </Card>
      <Card title="Health">
        {reasons.length === 0 ? (
          <p>Nothing needs attention.</p>
        ) : (
          <ul className="list-disc pl-5">
            {reasons.map((reason) => (
              <li key={reason}>{reason}</li>
            ))}
          </ul>
        )}
      </Card>
      <div className="lg:col-span-2">
        <Card title="Next recommended action">
          <div className="flex flex-col items-start gap-3">
            <Recommendation projectId={projectId} line={recommendation} />
            {/* A paused or finished project has nothing to turn into a task. */}
            {status === "active" ? (
              <TaskFromRecommendation projectId={projectId} text={recommendation.text} />
            ) : null}
          </div>
        </Card>
      </div>
      <Card title="Next milestone">
        <p>{nextMilestone(milestones, formatDay)}</p>
      </Card>
      <Card title="Open risks">
        {openRisks.length === 0 ? (
          <p>No open risks.</p>
        ) : (
          <ul className="list-disc pl-5">
            {openRisks.map(({ id, title, likelihood, impact }) => (
              <li key={id}>
                {title}{" "}
                <span className="text-muted">
                  (likelihood {likelihood}, impact {impact})
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <div className="lg:col-span-2">
        <Card title="Recent activity">
          <ActivityList items={activity.slice(0, RECENT)} label="Recent activity" />
        </Card>
      </div>
    </div>
  );
}
