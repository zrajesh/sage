import { describe, expect, it } from "vitest";
import { ProviderError } from "../errors";
import { createSimulatedCalendarApi } from "./simulated-calendar";

const NOW = new Date("2026-03-10T08:00:00Z");
const token = "sim-google-access-1-1";
const day = { from: "2026-03-10T00:00:00Z", to: "2026-03-11T00:00:00Z" };

describe("simulated Calendar", () => {
  it("refuses tokens it did not issue", async () => {
    const api = createSimulatedCalendarApi(NOW);
    await expect(api.listEvents({ token: "other", ...day })).rejects.toBeInstanceOf(ProviderError);
  });

  it("lists events overlapping the range in start order", async () => {
    const api = createSimulatedCalendarApi(NOW);
    const events = await api.listEvents({ token, ...day });
    expect(events.map(({ id }) => id).slice(0, 2)).toEqual(["event-standup", "event-declined"]);
    expect(events.every(({ start }) => start.startsWith("2026-03-10"))).toBe(true);
  });

  it("keeps unchanged fields on update, bumps the etag and refuses a stale one", async () => {
    const api = createSimulatedCalendarApi(NOW);
    const changes = { title: "Standup", location: undefined };
    const input = { token, id: "event-standup", etag: "event-standup-v1", changes };
    const updated = await api.updateEvent(input);
    expect(updated).toMatchObject({ title: "Standup", location: "", etag: "event-standup-v2" });
    await expect(api.updateEvent(input)).rejects.toMatchObject({ code: "conflict" });
  });

  it("hides a cancelled event from reads by ID", async () => {
    const api = createSimulatedCalendarApi(NOW);
    await api.cancelEvent({ token, id: "event-review", etag: "event-review-v1" });
    await expect(api.getEvent({ token, id: "event-review" })).rejects.toMatchObject({
      code: "not_found",
    });
  });
});
