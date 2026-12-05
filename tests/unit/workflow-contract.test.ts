/**
 * The dead-letter contract names every kind of background work the database can hold, so a stopped
 * run of any kind shows in the Errors list instead of breaking it (task 4.7).
 */
import { describe, expect, it } from "vitest";
import { deadLetterSchema, WORKFLOW_KIND_LABELS } from "@/contracts/workflows";
import { WORKFLOW_KINDS } from "@/server/platform/db/schema/workflows";

describe("dead-letter contract", () => {
  it("accepts and labels every stored workflow kind", () => {
    for (const kind of WORKFLOW_KINDS) {
      const item = {
        id: "0b8e7a52-3c1d-4f6e-9a2b-1c3d5e7f9a0b",
        kind,
        status: "dead",
        attempts: 3,
        errorCode: "retries_exhausted",
        createdAt: "2026-12-05T10:00:00.000Z",
        failedAt: "2026-12-05T10:05:00.000Z",
      };
      expect(deadLetterSchema.safeParse(item).success).toBe(true);
      expect(Object.keys(WORKFLOW_KIND_LABELS)).toContain(kind);
    }
  });
});
