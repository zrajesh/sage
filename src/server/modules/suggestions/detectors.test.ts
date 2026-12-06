import { describe, expect, it } from "vitest";
import { evidenceSchema } from "@/contracts/suggestions";
import {
  detectDeadlines,
  detectInactiveProjects,
  detectTopicChanges,
  detectUnansweredMail,
  type OpenTaskFact,
} from "./detectors";

const today = "2026-12-06";

function task(overrides: Partial<OpenTaskFact>): OpenTaskFact {
  return {
    ...{ id: "t1", title: "Send the draft", status: "planned", priority: "medium" },
    dueDate: today,
    ...overrides,
  };
}

describe("detectDeadlines", () => {
  it("flags an overdue task whatever its status, with evidence that links to it", () => {
    const [finding] = detectDeadlines(
      [task({ dueDate: "2026-12-03", status: "in_progress" })],
      today,
    );
    expect(finding).toMatchObject({
      title: '"Send the draft" was due 3 days ago',
      reason: "The task is due 2026-12-03 and is in progress.",
      evidence: [
        { label: "Send the draft", detail: "Due 2026-12-03", href: "/tasks/t1", external: false },
      ],
      facts: { dueDate: "2026-12-03", overdue: "yes" },
    });
    expect(finding?.evidence).toHaveLength(1);
  });

  it("flags a task due within two days only while nobody has started it", () => {
    const findings = detectDeadlines(
      [
        task({ id: "a", dueDate: "2026-12-07", status: "planned" }),
        task({ id: "b", dueDate: "2026-12-07", status: "in_progress" }),
        task({ id: "c", dueDate: "2026-12-08", status: "blocked" }),
        task({ id: "d", dueDate: "2026-12-09", status: "inbox" }),
      ],
      today,
    );
    expect(findings.map(({ subjectKey }) => subjectKey)).toEqual(["a", "c"]);
    expect(findings[0]?.title).toBe('"Send the draft" is due tomorrow');
    expect(findings[1]?.reason).toBe(
      "The task is due 2026-12-08 and has not been started and is blocked.",
    );
  });

  it("weighs overdue and high-priority tasks above the rest, within 0 to 100", () => {
    const [late, soon, urgent] = detectDeadlines(
      [
        task({ id: "late", dueDate: "2026-10-01" }),
        task({ id: "soon", dueDate: "2026-12-08", priority: "low" }),
        task({ id: "urgent", dueDate: "2026-12-06", priority: "high" }),
      ],
      today,
    );
    expect(late?.weight).toBe(90);
    expect(soon?.weight).toBe(35);
    expect(urgent?.weight).toBe(65);
  });
});

describe("detectInactiveProjects", () => {
  it("explains the idle time from the last activity date and links to the project", () => {
    const [finding] = detectInactiveProjects([
      { id: "p1", name: "Garden", idleDays: 20, lastActivityOn: "2026-11-16" },
    ]);
    expect(finding).toMatchObject({
      kind: "inactive_project",
      subjectKey: "p1",
      title: '"Garden" has had no activity for 20 days',
      weight: 31,
      facts: { lastActivityOn: "2026-11-16" },
    });
    expect(finding?.evidence[0]?.href).toBe("/projects/p1");
  });
});

describe("detectUnansweredMail", () => {
  const mail = { threadId: "th/1", messageId: "m1", subject: "Quote", from: "Ana" };

  it("keeps mail that waited two days or more and marks the subject as outside text", () => {
    const findings = detectUnansweredMail([
      { ...mail, waitingDays: 1 },
      { ...mail, threadId: "th2", waitingDays: 4 },
    ]);
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({ title: "Reply to Ana", subjectKey: "th2", weight: 47 });
    expect(findings[0]?.evidence[0]).toMatchObject({ label: "Quote", external: true });
  });

  it("encodes the thread id in the link and names an empty subject", () => {
    const [finding] = detectUnansweredMail([{ ...mail, subject: "", waitingDays: 2 }]);
    expect(finding?.evidence[0]?.href).toBe("https://mail.google.com/mail/u/0/#inbox/th%2F1");
    expect(finding?.evidence[0]?.label).toBe("(no subject)");
  });
});

describe("detectTopicChanges", () => {
  it("ignores a topic with no new sources", () => {
    const topic = { topic: "Heat pumps", latestReportId: "r2", previousFinishedOn: "2026-11-29" };
    expect(detectTopicChanges([{ ...topic, newSources: [] }])).toEqual([]);
  });

  it("links the report first, then up to four new sources, with facts in a stable order", () => {
    const newSources = ["e", "d", "c", "b", "a"].map((letter) => ({
      url: `https://example.test/${letter}`,
      title: `Source ${letter}`,
    }));
    const [finding] = detectTopicChanges([
      { topic: "Heat Pumps", latestReportId: "r2", previousFinishedOn: "2026-11-29", newSources },
    ]);
    if (finding === undefined) throw new Error("Expected one finding");
    const { subjectKey, evidence, reason, facts } = finding;
    expect(subjectKey).toBe("heat pumps");
    expect(evidence).toHaveLength(5);
    expect(evidence[0]).toMatchObject({ href: "/knowledge/research/r2", external: false });
    expect(evidence[1]).toMatchObject({ label: "Source e", external: true });
    expect(reason).toBe(
      "The latest check of this topic cites 5 new sources that the check of 2026-11-29 did not.",
    );
    expect(facts.sources).toEqual(newSources.map(({ url }) => url).toSorted());
  });
});

describe("outside text longer than the contract allows", () => {
  it("is shortened so every finding passes the suggestion contract", () => {
    const long = "x".repeat(5000);
    const mail = detectUnansweredMail([
      { threadId: "t", messageId: "m", subject: long, from: long, waitingDays: 3 },
    ]);
    const topics = detectTopicChanges([
      {
        topic: "İ".repeat(500),
        latestReportId: "r2",
        previousFinishedOn: "2026-11-29",
        newSources: [
          { url: `https://example.test/${long}`, title: long },
          { url: `https://example.test/?q=${"y".repeat(400)}`, title: long },
        ],
      },
    ]);
    for (const { evidence, title, subjectKey } of [...mail, ...topics]) {
      expect(evidence.every((item) => evidenceSchema.safeParse(item).success)).toBe(true);
      expect(title.length).toBeLessThanOrEqual(300);
      expect(subjectKey.length).toBeLessThanOrEqual(500);
    }
    // A URL too long to link is left out of the evidence; the rest still shows.
    expect(topics[0]?.evidence.map(({ href }) => href.length < 2000)).toEqual([true, true]);
  });
});
