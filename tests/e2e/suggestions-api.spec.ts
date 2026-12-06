import { expect, test } from "@playwright/test";
import { suggestionListSchema } from "@/contracts/suggestions";
import { rankSuggestions } from "@/server/modules/suggestions/ranking";

const BASE = "http://localhost:3201";
test.use({ baseURL: BASE });

test("suggestions need a signed-in owner", async ({ request }) => {
  expect((await request.get("/api/v1/suggestions")).status()).toBe(401);
});

test("the owner's open suggestions are listed by the contract, most urgent first", async ({
  page,
}) => {
  const signIn = await page.request.post("/api/v1/auth/test-sign-in", {
    headers: { origin: BASE },
  });
  expect(signIn.status()).toBe(200);
  const response = await page.request.get("/api/v1/suggestions");
  expect(response.status()).toBe(200);
  const { items } = suggestionListSchema.parse(await response.json());
  expect(items).toEqual(rankSuggestions(items));
});

test("a decision needs the same origin and a known suggestion", async ({ page }) => {
  await page.request.post("/api/v1/auth/test-sign-in", { headers: { origin: BASE } });
  const unknown = "00000000-0000-7000-8000-000000000000";
  const crossSite = await page.request.patch(`/api/v1/suggestions/${unknown}`, {
    headers: { origin: "https://elsewhere.test" },
    data: { action: "dismiss" },
  });
  expect(crossSite.status()).toBe(403);
  const missing = await page.request.patch(`/api/v1/suggestions/${unknown}`, {
    headers: { origin: BASE },
    data: { action: "dismiss" },
  });
  expect(missing.status()).toBe(404);
  const bad = await page.request.patch("/api/v1/suggestions/not-an-id", {
    headers: { origin: BASE },
    data: { action: "explode" },
  });
  expect([400, 404]).toContain(bad.status());
});

test("the autonomy level is suggest only until the owner changes it", async ({ page }) => {
  await page.request.post("/api/v1/auth/test-sign-in", { headers: { origin: BASE } });
  expect(await (await page.request.get("/api/v1/profile")).json()).toEqual({
    autonomy: "suggest_only",
  });
  const invalid = await page.request.patch("/api/v1/profile", {
    headers: { origin: BASE },
    data: { autonomy: "do_anything" },
  });
  expect(invalid.status()).toBe(400);
});
