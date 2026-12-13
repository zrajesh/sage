import { describe, expect, it } from "vitest";
import { activeFilterCount, NO_FILTERS } from "./memory-filters";

describe("activeFilterCount", () => {
  it("counts nothing for the defaults", () => {
    expect(activeFilterCount(NO_FILTERS)).toBe(0);
  });

  it("counts each filter that differs from its default, the project included", () => {
    const project = "0190a000-0000-7000-8000-00000000c001";
    expect(activeFilterCount({ ...NO_FILTERS, project })).toBe(1);
    expect(activeFilterCount({ trust: "observed", project, status: "expired" })).toBe(3);
  });
});
