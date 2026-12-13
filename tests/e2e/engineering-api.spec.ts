import { expect, test } from "@playwright/test";

const BASE = "http://localhost:3201";
test.use({ baseURL: BASE });

const review = { repository: "sim-owner/website", kind: "review", number: 1 };

test("engineering tasks need a signed-in owner", async ({ request }) => {
  const response = await request.post("/api/v1/engineering", {
    headers: { origin: BASE },
    data: review,
  });
  expect(response.status()).toBe(401);
});

test("engineering tasks refuse other origins, bad input and unchosen repositories", async ({
  page,
}) => {
  const signIn = await page.request.post("/api/v1/auth/test-sign-in", {
    headers: { origin: BASE },
  });
  expect(signIn.status()).toBe(200);
  const api = page.request;
  const post = (data: unknown, origin = BASE) =>
    api.post("/api/v1/engineering", { headers: { origin }, data });

  expect((await post(review, "https://attacker.example")).status()).toBe(403);
  expect((await post({ ...review, number: undefined })).status()).toBe(400);
  expect((await post({ ...review, repository: "not a repository" })).status()).toBe(400);
  expect((await post({ ...review, kind: "deploy" })).status()).toBe(400);
  // The e2e runs never choose this repository, so it reads as missing before anything is read.
  expect((await post(review)).status()).toBe(404);
  expect((await post({ repository: "sim-owner/website", kind: "analysis" })).status()).toBe(404);
  expect((await post({ repository: "sim-owner/website", kind: "issues" })).status()).toBe(404);
  expect((await post({ repository: "sim-owner/website", kind: "docs" })).status()).toBe(404);
});
