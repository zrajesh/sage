import { describe, expect, it } from "vitest";
import { moveOptions, NO_PROJECT } from "./move-project-dialog";

const garden = {
  id: "0190a000-0000-7000-8000-00000000c001",
  name: "Garden",
  status: "active",
} as const;
const old = {
  id: "0190a000-0000-7000-8000-00000000c002",
  name: "Old house",
  status: "archived",
} as const;

describe("moveOptions", () => {
  it("offers No project first, then the open projects", () => {
    expect(moveOptions([garden, old], null)).toEqual([
      { value: NO_PROJECT, label: "No project" },
      { value: garden.id, label: "Garden" },
    ]);
  });

  it("keeps the chat's own archived project so the choice shows where it is", () => {
    const { id, name } = old;
    const options = moveOptions([garden, old], { id, name });
    expect(options.map(({ label }) => label)).toEqual(["No project", "Garden", "Old house"]);
  });

  it("keeps the current project while the list is still loading", () => {
    expect(moveOptions([], { id: garden.id, name: "Garden" })).toEqual([
      { value: NO_PROJECT, label: "No project" },
      { value: garden.id, label: "Garden" },
    ]);
  });
});
