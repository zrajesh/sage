import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { seedChatRunWaiting, seedUnansweredChat } from "../helpers/seed-chat";

const BASE = "http://localhost:3201";
test.use({ baseURL: BASE });

test("a chat at today's limit moves to the background and its answer arrives in the chat", async ({
  page,
}) => {
  const response = await page.request.post("/api/v1/auth/test-sign-in", {
    headers: { origin: BASE },
  });
  expect(response.status()).toBe(200);
  const question = `Synthetic background question ${Date.now()}`;
  const id = await seedUnansweredChat(question);
  // The shared model quota cannot be used up for one test, so the stream answers "at today's
  // limit" here; everything after it (handoff, dispatcher, saved answer) is the real app.
  const resetAt = new Date(Date.now() + 60 * 60 * 1000).toISOString();
  await page.route(`**/api/v1/conversations/${id}/messages`, (route) =>
    route.fulfill({
      status: 200,
      headers: { "content-type": "text/event-stream" },
      body: `data: ${JSON.stringify({ type: "quota", resetAt })}\n\n`,
    }),
  );

  await page.goto(`/chat/${id}`);
  const stream = page.getByRole("list", { name: "Messages" });
  await expect(stream.getByText(question)).toBeVisible();
  const composer = page.getByRole("textbox", { name: /message/i });
  await composer.fill("Please answer.");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText("All models for this task are at today's limit.")).toBeVisible();
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations).toEqual([]);

  await page.getByRole("button", { name: "Run in background when available" }).click();
  await expect(page.getByText("All models for this task are at today's limit.")).toHaveCount(0);
  const answer = stream.getByRole("listitem").filter({ hasText: "Simulated reply to:" });
  const progress = page.getByRole("link", { name: "View progress" });
  // The run is quick with the simulated model: either the progress line or the answer shows first.
  await expect(progress.or(answer).first()).toBeVisible();
  await expect(answer.first()).toBeVisible({ timeout: 20_000 });
  // The background answer also tells which model wrote it and the quota used (CHAT-10).
  await expect(answer.first().getByTestId("reply-usage")).toContainText("of today's quota");
  await expect(progress).toHaveCount(0);
  await expect(page.getByRole("textbox", { name: /message/i })).toBeEnabled();
  const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(scrollWidth).toBeLessThanOrEqual(page.viewportSize()?.width ?? 0);
});

test("while the background answer is pending the chat waits for it", async ({ page }) => {
  const response = await page.request.post("/api/v1/auth/test-sign-in", {
    headers: { origin: BASE },
  });
  expect(response.status()).toBe(200);
  const question = `Synthetic waiting question ${Date.now()}`;
  const id = await seedUnansweredChat(question);
  await seedChatRunWaiting(id, new Date(Date.now() + 2 * 60 * 60 * 1000));

  await page.goto(`/chat/${id}`);
  const stream = page.getByRole("list", { name: "Messages" });
  await expect(stream.getByText("Moved to background. Waiting for a model until")).toBeVisible();
  await expect(stream.getByRole("link", { name: "View progress" })).toHaveAttribute(
    "href",
    /^\/activity\/runs\//,
  );
  await expect(page.getByRole("textbox", { name: /message/i })).toBeDisabled();
  await expect(stream.getByRole("button", { name: "Edit" })).toHaveCount(0);
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations).toEqual([]);

  const refused = await page.request.post(`/api/v1/conversations/${id}/messages`, {
    headers: { origin: BASE, "content-type": "application/json" },
    data: { content: "Another question." },
  });
  expect(refused.status()).toBe(409);
  expect(await refused.json()).toMatchObject({ error: { code: "background_answer_pending" } });
});
