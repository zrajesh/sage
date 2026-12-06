import { expect, test } from "@playwright/test";
import { suggestionListSchema } from "@/contracts/suggestions";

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
  const weights = items.map(({ weight }) => weight);
  expect(weights).toEqual(weights.toSorted((a, b) => b - a));
});
