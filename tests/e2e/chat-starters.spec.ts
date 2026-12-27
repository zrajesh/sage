import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import * as z from "zod/mini";

const BASE = "http://localhost:3201";
test.use({ baseURL: BASE });

const unique = () => `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

async function signIn(page: Page) {
  const response = await page.request.post("/api/v1/auth/test-sign-in", {
    headers: { origin: BASE },
  });
  expect(response.status()).toBe(200);
}

async function ownerToday(page: Page): Promise<string> {
  const response = await page.request.get("/api/v1/tasks?view=today");
  return z.object({ today: z.string() }).parse(await response.json()).today;
}

async function createTask(page: Page, data: unknown): Promise<string> {
  const response = await page.request.post("/api/v1/tasks", {
    headers: { origin: BASE, "idempotency-key": crypto.randomUUID() },
    data,
  });
  expect(response.ok()).toBe(true);
  return z.object({ id: z.string() }).parse(await response.json()).id;
}

test("an empty chat suggests a task due today, and picking it sends the prompt", async ({
  page,
}) => {
  await signIn(page);
  const title = `Starter ${unique()}`;
  const taskId = await createTask(page, {
    title,
    status: "planned",
    priority: "high",
    dueDate: await ownerToday(page),
  });
  try {
    await page.goto("/chat");
    await page.getByRole("button", { name: "New chat" }).first().click();
    await expect(page).toHaveURL(/\/chat\/[0-9a-f-]{36}$/);
    await expect(page.getByText("What can I help with?")).toBeVisible();
    const chip = page.getByRole("button", { name: `Work on "${title}"` });
    await expect(chip).toBeVisible();
    await expect(page.getByRole("button", { name: "Research…" })).toBeVisible();
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(violations).toEqual([]);
    const width = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(width).toBeLessThanOrEqual(page.viewportSize()?.width ?? 0);

    await chip.click();
    const prompt = `Help me make progress on my task "${title}".`;
    const messages = page.getByRole("list", { name: "Messages" });
    await expect(messages.getByText(`Simulated reply to: ${prompt}`)).toBeVisible();
    await expect(page.getByText("What can I help with?")).toBeHidden();
  } finally {
    await page.request.delete(`/api/v1/tasks/${taskId}`, { headers: { origin: BASE } });
  }
});
