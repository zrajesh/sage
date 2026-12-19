import { afterEach, describe, expect, it, vi } from "vitest";
import * as z from "zod/mini";
import { initialData } from "./initial-data";

const schema = z.object({ items: z.array(z.string()) });

describe("initialData", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("gives the endpoint's body, validated with the interface's schema", async () => {
    const answer = () => Promise.resolve(Response.json({ items: ["a"] }));
    await expect(initialData(answer, schema)).resolves.toEqual({ items: ["a"] });
  });

  it("gives undefined, so the screen loads in the browser, when the endpoint refuses", async () => {
    const write = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    const answer = () => Promise.resolve(Response.json({ error: {} }, { status: 503 }));
    await expect(initialData(answer, schema)).resolves.toBeUndefined();
    expect(String(write.mock.calls[0]?.[0])).toContain("page.initial_data_refused");
  });

  it("gives undefined for a body the schema rejects or an endpoint that throws", async () => {
    vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    const invalid = () => Promise.resolve(Response.json({ items: [1] }));
    await expect(initialData(invalid, schema)).resolves.toBeUndefined();
    const throws = () => Promise.reject(new Error("connection refused"));
    await expect(initialData(throws, schema)).resolves.toBeUndefined();
  });
});
