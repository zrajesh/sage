import { describe, expect, it } from "vitest";
import { createSimulatedGoogle, HOSTILE_MAIL_ID } from "./simulated-google";

const provider = createSimulatedGoogle();

describe("simulated Google", () => {
  it("returns only events inside the requested range", async () => {
    const events = await provider.listEvents({
      from: "2026-01-05T00:00:00Z",
      to: "2026-01-06T00:00:00Z",
    });
    expect(events.map(({ id }) => id)).toEqual(["ev-1"]);
  });

  it("includes a hostile message for injection tests", async () => {
    const ids = (await provider.listMessages()).map(({ id }) => id);
    expect(ids).toContain(HOSTILE_MAIL_ID);
  });
});
