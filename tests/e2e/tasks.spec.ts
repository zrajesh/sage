import AxeBuilder from "@axe-core/playwright";
import { expect, test, type APIResponse, type Page } from "@playwright/test";
import { z } from "zod";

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

test("a task is added inline, completed with undo, and found in Completed", async ({ page }) => {
  const title = `Renew passport ${unique()}`;
  await signIn(page);
  await page.goto("/tasks");
  await expect(page.getByRole("heading", { name: "Tasks", level: 1 })).toBeVisible();
  await page.getByRole("tab", { name: "Today" }).click();
  await page.getByLabel("Add task to Today").fill(title);
  await page.getByLabel("Add task to Today").press("Enter");
  const row = page.getByRole("listitem").filter({ hasText: title });
  await expect(row).toBeVisible();
  await noAxeViolations(page);

  await row.getByRole("checkbox", { name: `Complete: ${title}` }).check();
  await expect(page.getByText(`Completed: ${title}`)).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(row.getByRole("checkbox", { name: `Complete: ${title}` })).not.toBeChecked();

  await row.getByRole("checkbox", { name: `Complete: ${title}` }).check();
  await expect(row).toBeHidden();
  await page.getByRole("tab", { name: "Completed" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: title })).toBeVisible();
});

test("New task checks the title and creates the task in the inbox", async ({ page }) => {
  const title = `Book dentist ${unique()}`;
  await signIn(page);
  await page.goto("/tasks");
  await page.getByRole("heading", { name: "Tasks", level: 1 }).click();
  await page.keyboard.press("c");
  const dialog = page.getByRole("dialog", { name: "New task" });
  await dialog.getByRole("button", { name: "Create task" }).click();
  await expect(dialog.getByText("Give the task a title.")).toBeVisible();
  await dialog.getByLabel("Title").fill(title);
  await dialog.getByLabel("Priority").selectOption("high");
  await noAxeViolations(page);
  await dialog.getByRole("button", { name: "Create task" }).click();
  await expect(dialog).toBeHidden();
  const row = page.getByRole("listitem").filter({ hasText: title });
  await expect(row).toBeVisible();
  await expect(row.getByRole("img", { name: "High priority" })).toBeVisible();
});

test("the task sheet edits fields, subtasks, comments and refuses a dependency loop", async ({
  page,
}) => {
  const suffix = unique();
  await signIn(page);
  await createTask(page, { title: `Pour foundation ${suffix}` });
  await createTask(page, { title: `Build walls ${suffix}` });
  const { keyboard } = page;
  await page.goto("/tasks");
  await page.getByRole("button", { name: `Build walls ${suffix}`, exact: true }).click();
  const sheet = page.getByRole("dialog", { name: "Task" });
  await expect(sheet.getByLabel("Title")).toHaveValue(`Build walls ${suffix}`);

  await sheet.getByLabel("Status").selectOption("planned");
  await expect(sheet.getByText("Saved")).toBeVisible();
  await sheet.getByLabel("New subtask").fill("Order bricks");
  await sheet.getByRole("button", { name: "Add", exact: true }).click();
  await expect(sheet.getByRole("checkbox", { name: "Order bricks" })).toBeVisible();
  await sheet.getByRole("checkbox", { name: "Order bricks" }).check();
  await expect(sheet.getByText("1 of 1 done")).toBeVisible();

  await sheet.getByLabel("Find a task this one waits for").fill(`Pour foundation ${suffix}`);
  await sheet.getByRole("button", { name: `Wait for: Pour foundation ${suffix}` }).click();
  await expect(sheet.getByRole("list", { name: "Waits for" })).toContainText("Pour foundation");

  await sheet.getByLabel("New comment").fill("Check the weather first");
  await sheet.getByRole("button", { name: "Comment" }).click();
  await expect(sheet.getByRole("list", { name: "Comments" })).toContainText("Check the weather");
  await expect(sheet.getByRole("list", { name: "History" })).toContainText("Comment added.");
  await noAxeViolations(page);
  await keyboard.press("Escape");

  // The first task is still in the Inbox; the second, now planned without a date, in Upcoming.
  await page.getByRole("tab", { name: "Upcoming" }).click();
  await expect(
    page.getByRole("button", { name: `Build walls ${suffix}`, exact: true }),
  ).toBeVisible();
  await page.getByRole("tab", { name: "Inbox" }).click();
  await page.getByRole("button", { name: `Pour foundation ${suffix}`, exact: true }).click();
  await sheet.getByLabel("Find a task this one waits for").fill(`Build walls ${suffix}`);
  await sheet.getByRole("button", { name: `Wait for: Build walls ${suffix}` }).click();
  await expect(sheet.getByRole("alert")).toContainText("wait for each other");
});

test("the dependency search shows only current results and says when it fails", async ({
  page,
}) => {
  const suffix = unique();
  await signIn(page);
  await createTask(page, { title: `Mix mortar ${suffix}` });
  await createTask(page, { title: `Lay bricks ${suffix}` });
  await page.route("**/api/v1/tasks?*search=Broken*", async (route) => {
    await route.fulfill({ status: 500, json: { error: { code: "internal", message: "x" } } });
  });
  await page.goto("/tasks");
  await page.getByRole("button", { name: `Lay bricks ${suffix}`, exact: true }).click();
  const sheet = page.getByRole("dialog", { name: "Task" });
  const search = sheet.getByLabel("Find a task this one waits for");
  await search.fill(`Mix mortar ${suffix}`);
  const match = sheet.getByRole("button", { name: `Wait for: Mix mortar ${suffix}` });
  await expect(match).toBeVisible();
  await search.fill(`Broken ${suffix}`);
  // The old match goes at once, before the new search answers.
  await expect(match).toHaveCount(0);
  await expect(sheet.getByRole("alert")).toHaveText(
    "Could not search your tasks. Change the text to try again.",
  );
  await search.fill(`Nothing like it ${suffix}`);
  await expect(sheet.getByText("No open task matches.")).toBeVisible();
  await expect(sheet.getByRole("alert")).toHaveCount(0);
  await noAxeViolations(page);
});

test("a filter with no matches offers to clear it", async ({ page, isMobile }) => {
  await signIn(page);
  const project = await page.request.post("/api/v1/projects", {
    headers: { origin: BASE, "idempotency-key": crypto.randomUUID() },
    data: { name: `Empty project ${unique()}` },
  });
  const id = await idOf(project);
  await page.goto("/tasks");
  if (isMobile) {
    // Phones keep the filters in a sheet (design 06).
    await expect(page.getByLabel("Filter by project")).toBeHidden();
    await page.getByRole("button", { name: "Filters" }).click();
    const sheet = page.getByRole("dialog", { name: "Filter tasks" });
    await sheet.getByLabel("Project").selectOption(id);
    await sheet.getByLabel("Priority").selectOption("low");
    await noAxeViolations(page);
    await sheet.getByRole("button", { name: "Show tasks" }).click();
    await expect(page.getByRole("button", { name: "Filters (2)" })).toBeVisible();
  } else {
    await page.getByLabel("Filter by project").selectOption(id);
    await page.getByLabel("Filter by priority").selectOption("low");
  }
  await expect(page.getByText("No tasks match these filters")).toBeVisible();
  await page.getByRole("button", { name: "Clear filters" }).click();
  if (isMobile) {
    await expect(page.getByRole("button", { name: "Filters", exact: true })).toBeVisible();
  } else {
    await expect(page.getByLabel("Filter by priority")).toHaveValue("any");
  }
});

test("phones create a task from the floating button, wider screens from the header", async ({
  page,
  isMobile,
}) => {
  await signIn(page);
  await page.goto("/tasks");
  const fab = page.getByRole("button", { name: "New task" });
  await expect(fab).toHaveCount(1);
  if (isMobile) {
    const box = await fab.boundingBox();
    expect(box?.width).toBe(56);
  }
  await fab.click();
  await expect(page.getByRole("dialog", { name: "New task" })).toBeVisible();
});

test("a project lists its open tasks, counts them, and turns its recommendation into a task", async ({
  page,
}) => {
  const name = `Shed build ${unique()}`;
  await signIn(page);
  const project = await page.request.post("/api/v1/projects", {
    headers: { origin: BASE, "idempotency-key": crypto.randomUUID() },
    data: { name },
  });
  const projectId = await idOf(project);
  await page.goto(`/projects/${projectId}`);
  await page.getByRole("button", { name: "Create task from recommendation" }).click();
  const dialog = page.getByRole("dialog", { name: "New task" });
  await expect(dialog.getByLabel("Title")).toHaveValue(/milestone/);
  await expect(dialog.getByLabel("Due date")).toHaveValue("");
  await dialog.getByRole("button", { name: "Create task" }).click();
  await expect(page.getByText("Task created")).toBeVisible();

  await page.getByRole("tab", { name: "Tasks" }).click();
  const tab = page.getByRole("region", { name: "Tasks" });
  await expect(tab.getByRole("button", { name: /^(?!More actions:).*milestone/ })).toBeVisible();
  await tab.getByLabel("Add task to No due date").fill("Buy timber");
  await tab.getByLabel("Add task to No due date").press("Enter");
  await expect(tab.getByRole("button", { name: "Buy timber", exact: true })).toBeVisible();
  await noAxeViolations(page);

  await page.goto("/projects");
  const card = page.getByRole("link").filter({ hasText: name });
  await expect(card.getByText("2 open tasks")).toBeVisible();
});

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

test("a task row's complete box has a 44 px target on touch", async ({ page, isMobile }) => {
  test.skip(!isMobile, "Touch only");
  const title = `Water plants ${unique()}`;
  await signIn(page);
  await createTask(page, { title });
  await page.goto("/tasks");
  const box = page.getByRole("checkbox", { name: `Complete: ${title}` });
  await expect(box).toBeVisible();
  const target = await box.evaluate((input) => {
    const { width, height } = input.parentElement
      ?.querySelector("span")
      ?.getBoundingClientRect() ?? {
      width: 0,
      height: 0,
    };
    return { width, height };
  });
  const { width, height } = target;
  expect(width).toBeGreaterThanOrEqual(44);
  expect(height).toBeGreaterThanOrEqual(44);
});
