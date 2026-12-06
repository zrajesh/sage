import { describe, expect, it } from "vitest";
import { rankSuggestions } from "./ranking";

const AT = "2026-12-06T08:00:00.000Z";
const item = (id: string, kind: string, weight: number) => ({ id, kind, weight, detectedAt: AT });

describe("rankSuggestions", () => {
  it("puts the heaviest first, then the newest, then by id", () => {
    const ranked = rankSuggestions([
      item("a", "deadline_at_risk", 40),
      item("b", "inactive_project", 80),
      { ...item("c", "topic_changed", 40), detectedAt: "2026-12-06T09:00:00.000Z" },
    ]);
    expect(ranked.map(({ id }) => id)).toEqual(["b", "c", "a"]);
  });

  it("keeps any one kind to two of the first three places without dropping anything", () => {
    const ranked = rankSuggestions([
      item("d1", "deadline_at_risk", 90),
      item("d2", "deadline_at_risk", 85),
      item("d3", "deadline_at_risk", 80),
      item("p1", "inactive_project", 30),
      item("d4", "deadline_at_risk", 20),
    ]);
    expect(ranked.map(({ id }) => id)).toEqual(["d1", "d2", "p1", "d3", "d4"]);
  });

  it("fills the first places from one kind when no other kind is open", () => {
    const ranked = rankSuggestions([
      item("x", "unanswered_mail", 10),
      item("y", "unanswered_mail", 20),
      item("z", "unanswered_mail", 30),
    ]);
    expect(ranked.map(({ id }) => id)).toEqual(["z", "y", "x"]);
  });
});
