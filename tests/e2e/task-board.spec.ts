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

async function noAxeViolations(page: Page) {
  // After a client navigation the document title is put back a moment later.
  await expect(page).toHaveTitle(/\S/);
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations).toEqual([]);
}

async function createTask(page: Page, body: object): Promise<string> {
  const response = await page.request.post("/api/v1/tasks", {
    headers: { origin: BASE, "idempotency-key": crypto.randomUUID() },
    data: body,
  });
  expect(response.status()).toBe(201);
  return await idOf(response);
}

const created = z.object({ id: z.string() });
const idOf = async (response: APIResponse) => created.parse(await response.json()).id;

test("the board moves a task by its menu and by dragging, and phones keep the list", async ({
  page,
  isMobile,
}) => {
  const title = `Paint fence ${unique()}`;
  await signIn(page);
  // Its own project, so the board shows only this card, not every task earlier runs left behind.
  const projectName = `Fence ${unique()}`;
  const project = await page.request.post("/api/v1/projects", {
    headers: { origin: BASE, "idempotency-key": crypto.randomUUID() },
    data: { name: projectName },
  });
  expect(project.status()).toBe(201);
  const projectId = await idOf(project);
  await createTask(page, { title, status: "planned", projectId });
  await page.goto("/tasks");
  if (isMobile) {
    await expect(page.getByRole("radiogroup", { name: "Layout" })).toBeHidden();
    return;
  }
  await page.getByRole("radio", { name: "Board" }).click();
  await page.getByLabel("Filter by project").selectOption(projectId);
  const column = (name: string) => page.getByRole("list", { name: `${name} tasks` });
  await expect(column("Planned").getByRole("button", { name: title })).toBeVisible();
  await noAxeViolations(page);

  await page.getByLabel(`Move: ${title}`).selectOption("in_progress");
  await expect(column("In progress").getByRole("button", { name: title })).toBeVisible();
  // Let the move's save and refresh finish, so the drag starts on a settled board.
  await expect(page.locator("[aria-busy='true']")).toHaveCount(0);

  const card = column("In progress").getByRole("listitem").filter({ hasText: title });
  // Grab the card's padding: its centre can fall on the Move menu, and a select starts no drag.
  await card.dragTo(page.getByRole("region", { name: "Completed" }), {
    sourcePosition: { x: 4, y: 4 },
  });
  await expect(column("Completed").getByRole("button", { name: title })).toBeVisible();
  await page.reload();
  await page.getByRole("tab", { name: "Completed" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: title })).toBeVisible();
});

test("a board column keeps its drop highlight while the drag passes over its cards", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "Phones keep the list layout");
  await signIn(page);
  const project = await page.request.post("/api/v1/projects", {
    headers: { origin: BASE, "idempotency-key": crypto.randomUUID() },
    data: { name: `Shed ${unique()}` },
  });
  const projectId = await idOf(project);
  const title = `Stain the shed ${unique()}`;
  await createTask(page, { title, status: "planned", projectId });
  await page.goto("/tasks");
  await page.getByRole("radio", { name: "Board" }).click();
  await page.getByLabel("Filter by project").selectOption(projectId);
  const region = page.getByRole("region", { name: "Planned" });
  await expect(region.getByRole("button", { name: title })).toBeVisible();
  // Enter the column, then leave it either onto one of its cards or out of it.
  const highlight = async (into: "card" | "outside") => {
    await region.evaluate((column, target) => {
      const transfer = new DataTransfer();
      transfer.setData("application/x-sage-task", "none");
      const card = column.querySelector("li");
      const init = { bubbles: true, cancelable: true, dataTransfer: transfer };
      column.dispatchEvent(new DragEvent("dragenter", init));
      const relatedTarget = target === "card" ? card : document.body;
      column.dispatchEvent(new DragEvent("dragleave", { ...init, relatedTarget }));
    }, into);
  };
  await highlight("card");
  await expect(region).toHaveClass(/outline-ring/);
  await highlight("outside");
  await expect(region).not.toHaveClass(/outline-ring/);
});

test("New task on the board starts planned and shows on the board at once", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "Phones keep the list layout");
  const title = `Sand the door ${unique()}`;
  await signIn(page);
  const project = await page.request.post("/api/v1/projects", {
    headers: { origin: BASE, "idempotency-key": crypto.randomUUID() },
    data: { name: `Door ${unique()}` },
  });
  const projectId = await idOf(project);
  await page.goto("/tasks");
  await page.getByRole("radio", { name: "Board" }).click();
  await page.getByLabel("Filter by project").selectOption(projectId);
  await page.getByRole("button", { name: "New task" }).first().click();
  const dialog = page.getByRole("dialog", { name: "New task" });
  await dialog.getByLabel("Title").fill(title);
  await dialog.getByRole("button", { name: "Create task" }).click();
  await expect(dialog).toBeHidden();
  const planned = page.getByRole("list", { name: "Planned tasks" });
  await expect(planned.getByRole("button", { name: title })).toBeVisible();
});

test("the board gives way to the list below tablet width and returns when wide again", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "Phones never show the board");
  await signIn(page);
  await page.goto("/tasks");
  await page.getByRole("radio", { name: "Board" }).click();
  await expect(page.getByRole("list", { name: "Planned tasks" })).toBeVisible();
  await page.setViewportSize({ width: 600, height: 800 });
  await expect(page.getByRole("list", { name: "Planned tasks" })).toHaveCount(0);
  await expect(page.getByRole("tablist", { name: "Task views" })).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(page.getByRole("list", { name: "Planned tasks" })).toBeVisible();
  await expect(page.getByRole("radio", { name: "Board" })).toBeChecked();
});
