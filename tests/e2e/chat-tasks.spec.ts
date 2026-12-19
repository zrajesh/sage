import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import * as z from "zod/mini";

const BASE = "http://localhost:3201";
test.use({ baseURL: BASE });

const unique = () => `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
const taskSchema = z.object({
  task: z.object({
    title: z.string(),
    projectId: z.nullable(z.string()),
    scheduledOn: z.nullable(z.string()),
    dueDate: z.nullable(z.string()),
  }),
});

async function signIn(page: Page) {
  const response = await page.request.post("/api/v1/auth/test-sign-in", {
    headers: { origin: BASE },
  });
  expect(response.status()).toBe(200);
}

async function send(page: Page, text: string) {
  await page.getByLabel("Message", { exact: true }).fill(text);
  await page.getByRole("button", { name: "Send" }).click();
}

const weekday = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay();

test("a message creates one task in the right project for the weekend and confirms it", async ({
  page,
}, testInfo) => {
  await signIn(page);
  // Desktop runs the PRD case word for word; the phone run uses its own project so the two
  // parallel runs never offer the model two projects that fit.
  const area = testInfo.project.name === "desktop" ? "Onboarding" : "Checkout";
  const projectName = `${area} ${unique()}`;
  const title = `Review the ${area.toLowerCase()} flow`;
  const created = await page.request.post("/api/v1/projects", {
    headers: { origin: BASE, "idempotency-key": crypto.randomUUID() },
    data: { name: projectName },
  });
  expect(created.status()).toBe(201);
  const { id: projectId } = z.object({ id: z.string() }).parse(await created.json());
  await page.goto("/chat");
  await page.getByRole("button", { name: "New chat" }).first().click();
  await expect(page).toHaveURL(/\/chat\/[0-9a-f-]{36}$/);

  await send(page, `${title} this weekend`);
  const messages = page.getByRole("list", { name: "Messages" });
  const confirmation = new RegExp(
    `Added the task: "${title}" in ${projectName}, (for|due) \\w+day`,
  );
  await expect(messages.getByText(confirmation).last()).toBeVisible();
  const tools = messages.getByRole("list", { name: "Tool calls" }).first();
  const row = tools.getByRole("button", { name: /tasks\.create/ });
  await expect(row).toHaveAttribute("aria-expanded", "false");
  await expect(row).toContainText("Completed");
  await row.click();
  await expect(row).toHaveAttribute("aria-expanded", "true");
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations).toEqual([]);

  const link = tools.getByRole("link", { name: "Open task" });
  const href = (await link.getAttribute("href")) ?? "";
  const taskId = href.replace("/tasks/", "");
  const { task } = taskSchema.parse(
    await (await page.request.get(`/api/v1/tasks/${taskId}`)).json(),
  );
  expect(task).toMatchObject({ title, projectId });
  expect(weekday(task.dueDate ?? "")).toBe(0);

  // Unclear timeframe: no date, and Sage asks.
  await send(page, "Remind me to call the bank next Friday");
  await expect(messages.getByText(/When should it be done\?/).last()).toBeVisible();

  // The blocks are stored with the reply.
  await page.reload();
  await expect(messages.getByRole("button", { name: /tasks\.create/ })).toHaveCount(2);
  await row.click();
  await link.click();
  await expect(page).toHaveURL(new RegExp(`/tasks/${taskId}$`));
  await expect(page.getByLabel("Project", { exact: true })).toHaveValue(projectId);
});
