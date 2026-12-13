import { describe, expect, it } from "vitest";
import { composeDaily, type DailyInput } from "./daily";
import { eventItem, type TaskInput } from "./items";

const DATE = "2026-12-07";

function task(id: string, overrides: Partial<TaskInput> = {}): TaskInput {
  return { id, title: `Task ${id}`, priority: "medium", dueDate: DATE, ...overrides };
}

function daily(overrides: Partial<DailyInput> = {}): DailyInput {
  return {
    date: DATE,
    events: { status: "ok", items: [] },
    tasks: { status: "ok", items: [] },
    mail: { status: "ok", items: [] },
    github: { status: "ok", items: [] },
    work: { status: "ok", items: [] },
    timeOf: (iso) => iso.slice(11, 16),
    ...overrides,
  };
}

const FULL_DAY = daily({
  events: {
    status: "ok",
    items: [
      {
        ...{
          id: "e1",
          title: "Standup",
          start: "2026-12-07T09:30:00Z",
          isAllDay: false,
          day: DATE,
        },
        link: "https://www.google.com/calendar/event?eid=ZTE",
      },
    ],
  },
  tasks: { status: "ok", items: [task("t1")] },
  mail: {
    status: "ok",
    items: [{ threadId: "th1", subject: "Invoice", from: "Ada", waitingDays: 1 }],
  },
  github: {
    status: "ok",
    items: [{ id: "g1", kind: "issue_opened", repository: "o/r", number: 7, title: "Bug" }],
  },
  work: { status: "ok", items: [{ id: "r1", title: "Research", status: "running" }] },
});

describe("composeDaily sections", () => {
  it("links every item to its source record in the design's section order (BRF-3)", () => {
    const { sections, unavailable, summary } = composeDaily(FULL_DAY);
    expect(sections.map(({ title }) => title)).toEqual([
      "Today's schedule",
      "Due and overdue",
      "Needs a reply",
      "Repository activity",
      "Running work",
    ]);
    expect(sections.flatMap(({ items }) => items.map(({ href }) => href))).toEqual([
      "https://www.google.com/calendar/event?eid=ZTE",
      "/tasks/t1",
      "https://mail.google.com/mail/u/0/#inbox/th1",
      "https://github.com/o/r/issues/7",
      "/activity/runs/r1",
    ]);
    expect(sections[0]?.items[0]?.detail).toBe("09:30");
    expect(unavailable).toEqual([]);
    expect(summary).toBe(
      "Today: 1 event, 1 task due, 1 message waiting for a reply, 1 run in progress.",
    );
  });

  it("says which sources could not be read or are not connected (BRF-4)", () => {
    const input = daily({ mail: { status: "unavailable" }, events: { status: "not_connected" } });
    const { unavailable, sections, summary } = composeDaily(input);
    expect(unavailable.map(({ source, reason }) => [source, reason])).toEqual([
      ["calendar", "not_connected"],
      ["mail", "unavailable"],
    ]);
    expect(sections[0]?.note).toBe("Calendar is not connected.");
    expect(sections[2]?.note).toBe("Mail could not be read just now.");
    expect(summary).toContain("Mail could not be read just now.");
    expect(summary).not.toContain("waiting for a reply");
  });

  it("marks outside titles as external and caps long sections with a note", () => {
    const many = Array.from({ length: 12 }, (_, index) => task(`t${String(index)}`));
    const github = {
      status: "ok" as const,
      items: [
        { id: "g", kind: "check_failed" as const, repository: "o/r", number: 3, title: "CI" },
      ],
    };
    const { sections } = composeDaily(daily({ tasks: { status: "ok", items: many }, github }));
    const [, due, , repos] = sections;
    const { items = [], note } = due ?? {};
    expect(items).toHaveLength(10);
    expect(note).toBe("And 2 more items.");
    expect(items[0]?.external).toBe(false);
    expect(repos?.items[0]).toMatchObject({
      external: true,
      href: "https://github.com/o/r/pull/3",
    });
  });

  it("shows plain empty notes when every source is empty", () => {
    const { sections, focus } = composeDaily(daily());
    expect(sections.map(({ note }) => note)).toEqual([
      "Nothing on the calendar today.",
      "Nothing due today.",
      "No mail is waiting for a reply.",
      "No new activity in your chosen repositories.",
      "Nothing is running.",
    ]);
    expect(focus).toEqual([]);
  });
});

describe("composeDaily focus", () => {
  it("suggests overdue work first, then high priority, then long waits", () => {
    const tasks = [
      task("low-today", { priority: "low" }),
      task("high-today", { priority: "high" }),
      task("old", { dueDate: "2026-12-01", priority: "low" }),
    ];
    const mail = [{ threadId: "m", subject: "Hi", from: "Bo", waitingDays: 5 }];
    const { focus } = composeDaily(
      daily({ tasks: { status: "ok", items: tasks }, mail: { status: "ok", items: mail } }),
    );
    expect(focus.map(({ key }) => key)).toEqual(["tasks:old", "tasks:high-today", "mail:m"]);
    expect(focus[0]?.detail).toBe("Overdue since 2026-12-01");
  });
});

describe("calendar links (BRF-3)", () => {
  it("links to the event itself only for an https Google Calendar page, else to the day", () => {
    const base = { id: "e", title: "Call", start: "2026-12-07T09:30:00Z", isAllDay: false };
    const hrefOf = (link: string) => eventItem({ ...base, day: DATE, link }, () => "09:30").href;
    expect(hrefOf("https://calendar.google.com/calendar/event?eid=abc")).toBe(
      "https://calendar.google.com/calendar/event?eid=abc",
    );
    const day = "https://calendar.google.com/calendar/r/day/2026/12/07";
    for (const odd of [
      "",
      "javascript:alert(1)",
      "http://www.google.com/calendar/event?eid=abc",
      "https://evil.example/calendar/event?eid=abc",
      "https://www.google.com/search?q=abc",
    ]) {
      expect(hrefOf(odd)).toBe(day);
    }
  });
});
