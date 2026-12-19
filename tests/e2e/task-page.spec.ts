import AxeBuilder from "@axe-core/playwright";
import { expect, test, type APIResponse, type Page } from "@playwright/test";
import * as z from "zod/mini";

const BASE = "http://localhost:3201";
test.use({ baseURL: BASE });

async function signIn(page: Page) {
  const response = await page.request.post("/api/v1/auth/test-sign-in", {
    headers: { origin: BASE },
  });
  expect(response.status()).toBe(200);
}

const unique = () => `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
const created = z.object({ id: z.string() });
const idOf = async (response: APIResponse) => created.parse(await response.json()).id;

async function post(page: Page, url: string, data: object): Promise<string> {
  const response = await page.request.post(url, {
    headers: { origin: BASE, "idempotency-key": crypto.randomUUID() },
    data,
  });
  expect(response.status()).toBe(201);
  return await idOf(response);
}

async function noAxeViolations(page: Page) {
  // After a client navigation the document title is put back a moment later.
  await expect(page).toHaveTitle(/\S/);
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations).toEqual([]);
}

test("a task opens in full page and converts to a project milestone", async ({ page }) => {
  await signIn(page);
  const suffix = unique();
  const projectName = `Orchard ${suffix}`;
  const projectId = await post(page, "/api/v1/projects", { name: projectName });
  const title = `Plant the trees ${suffix}`;
  const taskId = await post(page, "/api/v1/tasks", { title, projectId, dueDate: "2031-04-12" });
  await page.goto("/tasks");
  await page.getByRole("button", { name: title, exact: true }).click();
  const sheet = page.getByRole("dialog", { name: "Task" });
  await sheet.getByRole("link", { name: "Open in full page" }).click();
  await expect(page).toHaveURL(new RegExp(`/tasks/${taskId}$`));
  await expect(page.getByRole("heading", { name: "Task", level: 1 })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Title" })).toHaveValue(title);
  await expect(page.getByRole("link", { name: "Open in full page" })).toHaveCount(0);
  await noAxeViolations(page);
  await page.getByRole("button", { name: "Convert to project milestone" }).click();
  const confirm = page.getByRole("dialog", { name: `Make this a milestone of ${projectName}?` });
  await expect(confirm).toContainText("archives this task");
  await confirm.getByRole("button", { name: "Convert to milestone" }).click();
  await expect(page).toHaveURL(/\/tasks$/);
  await expect(page.getByText(`Added as a milestone of ${projectName}`)).toBeVisible();
  await expect(page.getByRole("button", { name: title, exact: true })).toHaveCount(0);
  await page.goto(`/projects/${projectId}?tab=milestones`);
  await expect(page.getByRole("list", { name: "Milestones" })).toContainText(title);
});

test("the convert action is offered only for a task in a project", async ({ page }) => {
  await signIn(page);
  const taskId = await post(page, "/api/v1/tasks", { title: `Loose task ${unique()}` });
  await page.goto(`/tasks/${taskId}`);
  await expect(page.getByRole("button", { name: "Duplicate" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Convert to project milestone" })).toHaveCount(0);
});

test("Duplicate in the task sheet creates a copy in the same project", async ({ page }) => {
  await signIn(page);
  const suffix = unique();
  const projectId = await post(page, "/api/v1/projects", { name: `Copies ${suffix}` });
  const title = `Water the beds ${suffix}`;
  await post(page, "/api/v1/tasks", { title, projectId });
  await page.goto("/tasks");
  await page.getByRole("button", { name: title, exact: true }).click();
  await page
    .getByRole("dialog", { name: "Task" })
    .getByRole("button", { name: "Duplicate" })
    .click();
  await expect(page.getByText("Task duplicated")).toBeVisible();
  const copies = await page.request.get(
    `/api/v1/tasks?view=open&search=${encodeURIComponent(title)}`,
  );
  const titles = z
    .object({ items: z.array(z.object({ title: z.string(), projectId: z.nullable(z.string()) })) })
    .parse(await copies.json())
    .items.map(({ title: itemTitle, projectId: itemProject }) => [itemTitle, itemProject]);
  expect(titles).toContainEqual([`${title} (copy)`, projectId]);
});

test("a task that does not exist shows a way back", async ({ page }) => {
  await signIn(page);
  await page.goto(`/tasks/${crypto.randomUUID()}`);
  await expect(page.getByText("This task does not exist")).toBeVisible();
  await page.getByRole("link", { name: "All tasks" }).click();
  await expect(page.getByRole("heading", { name: "Tasks", level: 1 })).toBeVisible();
  await noAxeViolations(page);
});
