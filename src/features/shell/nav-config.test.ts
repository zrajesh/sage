import { describe, expect, it } from "vitest";
import { crumbsFor } from "./nav-config";

const labels = (path: string) => crumbsFor(path).map(({ label }) => label);

describe("crumbsFor", () => {
  it("names a section alone", () => {
    expect(crumbsFor("/")).toEqual([{ label: "Home", href: "/" }]);
    expect(crumbsFor("/projects")).toEqual([{ label: "Projects", href: "/projects" }]);
    expect(labels("/briefing")).toEqual(["Briefing"]);
  });

  it("adds a record or subpage, linking the section", () => {
    expect(crumbsFor("/projects/0190-abc")).toEqual([
      { label: "Projects", href: "/projects" },
      { label: "Project", href: "/projects/0190-abc" },
    ]);
    expect(labels("/chat/x")).toEqual(["Chat", "Conversation"]);
    expect(labels("/automations/new")).toEqual(["Automations", "New"]);
    expect(labels("/memory/review")).toEqual(["Memory", "Review"]);
    expect(labels("/notifications/rules")).toEqual(["Notifications", "Rules"]);
  });

  it("names records kept in a folder without a page of its own", () => {
    expect(labels("/knowledge/research/x")).toEqual(["Knowledge", "Research report"]);
    expect(labels("/knowledge/shopping/x")).toEqual(["Knowledge", "Shopping comparison"]);
    expect(labels("/activity/runs/x")).toEqual(["Activity", "Run"]);
    expect(labels("/settings/anything")).toEqual(["Settings", "Details"]);
  });
});
