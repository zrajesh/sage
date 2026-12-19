import { expect, test } from "@playwright/test";
import * as z from "zod/mini";

const BASE = "http://localhost:3201";
test.use({ baseURL: BASE });

const unique = () => `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
const idSchema = z.object({ id: z.uuid() });
const viewSchema = z.object({ id: z.uuid(), status: z.string(), topic: z.string() });

test("research needs a signed-in owner", async ({ request }) => {
  expect((await request.get("/api/v1/research")).status()).toBe(401);
  expect((await request.get("/api/v1/research/estimate?depth=quick")).status()).toBe(401);
});

test("research starts once per key, shows in the list, and cancels once", async ({ page }) => {
  const response = await page.request.post("/api/v1/auth/test-sign-in", {
    headers: { origin: BASE },
  });
  expect(response.status()).toBe(200);
  const api = page.request;

  const estimate = await api.get("/api/v1/research/estimate?depth=standard");
  expect(estimate.status()).toBe(200);
  const { tokens, maxHours } = z
    .object({ tokens: z.number(), maxHours: z.number() })
    .parse(await estimate.json());
  expect(tokens).toBeGreaterThanOrEqual(100_000);
  expect(maxHours).toBeGreaterThan(0);
  expect((await api.get("/api/v1/research/estimate?depth=huge")).status()).toBe(400);

  const topic = `Release cadence ${unique()}`;
  const key = unique();
  const start = () =>
    api.post("/api/v1/research", {
      headers: { origin: BASE, "idempotency-key": key },
      data: { topic, depth: "quick" },
    });
  const first = await start();
  expect(first.status()).toBe(201);
  const { id } = idSchema.parse(await first.json());
  expect(idSchema.parse(await (await start()).json()).id).toBe(id);

  const foreign = await api.post("/api/v1/research", {
    headers: { origin: "https://attacker.example", "idempotency-key": unique() },
    data: { topic, depth: "quick" },
  });
  expect(foreign.status()).toBe(403);
  const tooShort = await api.post("/api/v1/research", {
    headers: { origin: BASE, "idempotency-key": unique() },
    data: { topic: "x" },
  });
  expect(tooShort.status()).toBe(400);

  const list = z
    .object({ items: z.array(viewSchema) })
    .parse(await (await api.get("/api/v1/research")).json());
  expect(list.items.filter((item) => item.id === id)).toHaveLength(1);
  const one = viewSchema.parse(await (await api.get(`/api/v1/research/${id}`)).json());
  expect(one.topic).toBe(topic);
  expect((await api.get("/api/v1/research/not-an-id")).status()).toBe(404);

  // The run may already have ended in the background; cancelling then is a conflict, never a 500.
  const cancel = await api.post(`/api/v1/research/${id}/cancel`, { headers: { origin: BASE } });
  expect([204, 409]).toContain(cancel.status());
  const again = await api.post(`/api/v1/research/${id}/cancel`, { headers: { origin: BASE } });
  expect(again.status()).toBe(409);
});
