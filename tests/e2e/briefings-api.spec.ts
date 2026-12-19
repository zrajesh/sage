import { expect, test } from "@playwright/test";
import * as z from "zod/mini";
import { briefingSchema, latestBriefingSchema } from "@/contracts/briefings";

const BASE = "http://localhost:3201";
test.use({ baseURL: BASE });

test("briefings need a signed-in owner", async ({ request }) => {
  expect((await request.get("/api/v1/briefings?kind=daily")).status()).toBe(401);
  const post = await request.post("/api/v1/briefings", {
    headers: { origin: BASE },
    data: { kind: "daily" },
  });
  expect(post.status()).toBe(401);
});

test("a daily briefing is generated, read back, and names the sources it could not read", async ({
  page,
}) => {
  const signIn = await page.request.post("/api/v1/auth/test-sign-in", {
    headers: { origin: BASE },
  });
  expect(signIn.status()).toBe(200);
  const api = page.request;
  const post = (data: unknown, origin = BASE) =>
    api.post("/api/v1/briefings", { headers: { origin }, data });

  expect((await post({ kind: "daily" }, "https://attacker.example")).status()).toBe(403);
  expect((await post({ kind: "monthly" })).status()).toBe(400);
  expect((await api.get("/api/v1/briefings?kind=monthly")).status()).toBe(400);

  const created = await post({ kind: "daily" });
  expect(created.status()).toBe(201);
  const { briefing } = z.object({ briefing: briefingSchema }).parse(await created.json());
  const { id, content } = briefing;
  const { sections, summary, unavailable } = content;
  expect(sections.map(({ id: section }) => section)).toEqual([
    "calendar",
    "tasks",
    "mail",
    "github",
    "work",
  ]);
  expect(summary).toMatch(/^Today: /);
  // Every source that is not connected for the test owner is named (BRF-4).
  for (const { message } of unavailable) {
    expect(summary).toContain(message);
  }

  const latest = latestBriefingSchema.parse(
    await (await api.get("/api/v1/briefings?kind=daily")).json(),
  );
  expect(latest.briefing?.id).toBe(id);
});
