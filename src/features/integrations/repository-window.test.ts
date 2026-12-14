import { describe, expect, it } from "vitest";
import { REPOSITORY_PAGE, repositoryWindow } from "./repository-window";

const repositories = Array.from({ length: 45 }, (_, index) => ({
  fullName: `synthetic-owner/repo-${String(index).padStart(2, "0")}`,
}));

describe("repositoryWindow", () => {
  it("shows one page at first and counts the rest", () => {
    const { shown, matches, hidden } = repositoryWindow(repositories, "", REPOSITORY_PAGE);
    expect(shown).toHaveLength(20);
    expect(shown[0]?.fullName).toBe("synthetic-owner/repo-00");
    expect(matches).toBe(45);
    expect(hidden).toBe(25);
  });

  it("finds by any part of the name, ignoring case and spaces around", () => {
    const { shown, matches, hidden } = repositoryWindow(repositories, "  REPO-4 ", REPOSITORY_PAGE);
    expect(shown.map(({ fullName }) => fullName)).toEqual([
      "synthetic-owner/repo-40",
      "synthetic-owner/repo-41",
      "synthetic-owner/repo-42",
      "synthetic-owner/repo-43",
      "synthetic-owner/repo-44",
    ]);
    expect(matches).toBe(5);
    expect(hidden).toBe(0);
  });

  it("shows everything once the limit passes the count, and nothing for no match", () => {
    expect(repositoryWindow(repositories, "", 60).hidden).toBe(0);
    expect(repositoryWindow(repositories, "nothing-like-this", REPOSITORY_PAGE)).toEqual({
      shown: [],
      matches: 0,
      hidden: 0,
    });
  });
});
