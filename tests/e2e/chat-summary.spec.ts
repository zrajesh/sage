import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { chatSummaryOf, seedLongChat } from "../helpers/seed-chat";

const BASE = "http://localhost:3201";
test.use({ baseURL: BASE });

test("a long chat gets a summary of its older messages and keeps answering", async ({ page }) => {
  const response = await page.request.post("/api/v1/auth/test-sign-in", {
    headers: { origin: BASE },
  });
  expect(response.status()).toBe(200);
  const tag = `Synthetic long chat ${Date.now()}-${test.info().project.name}`;
  const id = await seedLongChat(tag, 12);
  expect(await chatSummaryOf(id)).toBeUndefined();

  await page.goto(`/chat/${id}`);
  const messages = page.getByRole("list", { name: "Messages" });
  await expect(messages.getByText(`You: ${tag} request 1`, { exact: true })).toBeAttached();
  const composer = page.getByLabel("Message", { exact: true });
  await composer.fill(`${tag} next step`);
  await page.getByRole("button", { name: "Send" }).click();
  await expect(messages.getByText(`Simulated reply to: ${tag} next step`)).toBeVisible();

  // 26 messages now: the newest 12 stay word for word, the 14 before them are summarized.
  await expect
    .poll(async () => (await chatSummaryOf(id))?.messageCount, { timeout: 15_000 })
    .toBe(14);
  const { content = "" } = (await chatSummaryOf(id)) ?? {};
  expect(content).toContain(`${tag} request 1`);
  expect(content).toContain(`${tag} request 7`);
  expect(content).not.toContain(`${tag} request 8`);

  await composer.fill(`${tag} after the summary`);
  await page.getByRole("button", { name: "Send" }).click();
  await expect(messages.getByText(`Simulated reply to: ${tag} after the summary`)).toBeVisible();
  // The summary is for the model only: the owner still sees every message.
  await expect(messages.getByText(`You: ${tag} request 1`, { exact: true })).toBeAttached();
  for (const colorScheme of ["light", "dark"] as const) {
    // Set before the page loads, so colours are not caught mid-transition.
    await page.emulateMedia({ colorScheme });
    await page.reload();
    await expect(messages.getByText(`Simulated reply to: ${tag} after the summary`)).toBeVisible();
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(violations).toEqual([]);
    const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(scrollWidth).toBeLessThanOrEqual(page.viewportSize()?.width ?? 0);
  }
});
