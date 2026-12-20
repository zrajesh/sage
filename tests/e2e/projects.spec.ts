import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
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

test("projects need a signed-in owner", async ({ request }) => {
  expect((await request.get("/api/v1/projects")).status()).toBe(401);
});

test("a new project is checked, created, listed and opened", async ({ page }) => {
  const name = `Launch plan ${unique()}`;
  await signIn(page);
  await page.goto("/projects");
  await expect(page.getByRole("heading", { name: "Projects", level: 1 })).toBeVisible();
  await page.getByRole("button", { name: "New project" }).click();
  const dialog = page.getByRole("dialog", { name: "New project" });
  await dialog.getByRole("button", { name: "Create project" }).click();
  await expect(dialog.getByText("Give the project a name.")).toBeVisible();

  await dialog.getByLabel("Name").fill(name);
  await dialog.getByLabel("Description").fill("A small app for planning trips");
  await dialog.getByLabel("Objective").fill("Ship the first public version");
  await dialog.getByLabel("Start date").fill("2027-05-10");
  await dialog.getByLabel("Target date").fill("2027-05-01");
  await dialog.getByRole("button", { name: "Create project" }).click();
  await expect(
    dialog.getByText("The start date must be on or before the target date."),
  ).toBeVisible();
  await dialog.getByLabel("Target date").fill("2027-06-01");
  await noAxeViolations(page);
  await dialog.getByRole("button", { name: "Create project" }).click();

  await expect(page.getByRole("heading", { name, level: 1 })).toBeVisible();
  await expect(page.getByText("Ship the first public version")).toBeVisible();
  await expect(page.getByText("A small app for planning trips")).toBeVisible();
  await noAxeViolations(page);

  await page.goto("/projects");
  const card = page
    .getByRole("list", { name: "Projects" })
    .getByRole("link")
    .filter({ hasText: name });
  await expect(card).toBeVisible();
  await expect(card.getByText("No milestones yet")).toBeVisible();
  await card.click();
  await expect(page.getByRole("heading", { name, level: 1 })).toBeVisible();
});

test("milestones, decisions and risks are recorded and show in activity", async ({ page }) => {
  const name = `Garden rebuild ${unique()}`;
  await signIn(page);
  await page.goto("/projects");
  await page.getByRole("button", { name: "New project" }).click();
  await page.getByRole("dialog").getByLabel("Name").fill(name);
  await page.getByRole("dialog").getByRole("button", { name: "Create project" }).click();
  await expect(page.getByRole("heading", { name, level: 1 })).toBeVisible();

  await page.getByRole("tab", { name: "Milestones" }).click();
  await page.getByRole("button", { name: "Add milestone" }).click();
  await page.getByLabel("Milestone", { exact: true }).fill("Order soil");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  const milestones = page.getByRole("list", { name: "Milestones" });
  await expect(milestones.getByText("Order soil")).toBeVisible();
  await milestones.getByRole("checkbox", { name: "Order soil" }).check();
  await expect(page.getByText("1 of 1 completed")).toBeVisible();

  await page.getByRole("tab", { name: "Decisions" }).click();
  await page.getByRole("button", { name: "Record decision" }).click();
  await page.getByLabel("Decision", { exact: true }).fill("Use raised beds");
  await page.getByLabel("Reason").fill("Better drainage");
  await page.getByRole("button", { name: "Record decision" }).last().click();
  await expect(
    page.getByRole("list", { name: "Decisions" }).getByText("Use raised beds"),
  ).toBeVisible();

  await page.getByRole("tab", { name: "Risks" }).click();
  await page.getByRole("button", { name: "Add risk" }).click();
  await page.getByLabel("Risk", { exact: true }).fill("Late frost");
  await page.getByLabel("Likelihood").selectOption("high");
  await page.getByLabel("Impact").selectOption("high");
  await page.getByRole("button", { name: "Add risk" }).last().click();
  const risks = page.getByRole("list", { name: "Risks" });
  await expect(risks.getByText("Late frost")).toBeVisible();
  await expect(page.getByText("At risk").first()).toBeVisible();
  await noAxeViolations(page);

  await page.getByRole("tab", { name: "Activity" }).click();
  const activity = page.getByRole("list", { name: "Project activity" });
  await expect(activity.getByRole("listitem").first()).toBeVisible();
  expect(await activity.getByRole("listitem").count()).toBeGreaterThanOrEqual(4);
});

test("a project can be paused and deleted", async ({ page }) => {
  const name = `Old idea ${unique()}`;
  await signIn(page);
  await page.goto("/projects");
  await page.getByRole("button", { name: "New project" }).click();
  await page.getByRole("dialog").getByLabel("Name").fill(name);
  await page.getByRole("dialog").getByRole("button", { name: "Create project" }).click();
  await expect(page.getByRole("heading", { name, level: 1 })).toBeVisible();
  await page.getByLabel("Project status").selectOption("paused");
  await expect(page.getByText("Inactive").first()).toBeVisible();
  await page.goto("/projects");
  await expect(page.getByRole("link").filter({ hasText: name })).toHaveCount(0);
  await page.getByRole("tab", { name: "Paused" }).click();
  await page.getByRole("link").filter({ hasText: name }).click();
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await page.getByRole("button", { name: "Delete project" }).click();
  await expect(page).toHaveURL(/\/projects$/);
  await page.getByRole("tab", { name: "All" }).click();
  await expect(page.getByRole("link").filter({ hasText: name })).toHaveCount(0);
});

test("an unknown project says so", async ({ page }) => {
  await signIn(page);
  await page.goto("/projects/00000000-0000-4000-8000-000000000000");
  await expect(page.getByText("This project does not exist")).toBeVisible();
});

test("the status report states stored records and its source chips open them", async ({ page }) => {
  const name = `Kitchen ${unique()}`;
  await signIn(page);
  await page.goto("/projects");
  await page.getByRole("button", { name: "New project" }).click();
  await page.getByRole("dialog").getByLabel("Name").fill(name);
  await page.getByRole("dialog").getByRole("button", { name: "Create project" }).click();
  await expect(page.getByRole("heading", { name, level: 1 })).toBeVisible();
  await page.getByRole("tab", { name: "Milestones" }).click();
  await expect(page).toHaveURL(/tab=milestones/);
  await page.getByRole("button", { name: "Add milestone" }).click();
  await page.getByLabel("Milestone", { exact: true }).fill("Pick tiles");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(
    page.getByRole("list", { name: "Milestones" }).getByText("Pick tiles"),
  ).toBeVisible();

  await page.getByRole("tab", { name: "Overview" }).click();
  const recommended = page
    .locator("section")
    .filter({ has: page.getByRole("heading", { name: "Next recommended action" }) });
  // No objective was written, so that comes before working on the milestone.
  await expect(
    recommended.getByText("Write the objective, so progress can be judged against it."),
  ).toBeVisible();
  await page.getByRole("button", { name: "Status report" }).click();
  const sheet = page.getByRole("dialog", { name: "Status report" });
  await expect(sheet.getByText("Open: Pick tiles.")).toBeVisible();
  await expect(sheet.getByText("No decisions were recorded in the last 7 days.")).toBeVisible();
  await expect(sheet.getByText("There are no open risks.")).toBeVisible();
  await noAxeViolations(page);
  await sheet
    .getByRole("listitem")
    .filter({ hasText: "Open: Pick tiles." })
    .getByRole("link", { name: /Milestone/ })
    .click();
  await expect(sheet).toBeHidden();
  await expect(page).toHaveURL(/tab=milestones/);
  await expect(page.getByRole("tab", { name: "Milestones" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
});

test("details can be edited and the header shows the change", async ({ page }) => {
  const name = `Draft name ${unique()}`;
  await signIn(page);
  await page.goto("/projects");
  await page.getByRole("button", { name: "New project" }).click();
  await page.getByRole("dialog").getByLabel("Name").fill(name);
  await page.getByRole("dialog").getByRole("button", { name: "Create project" }).click();
  await expect(page.getByRole("heading", { name, level: 1 })).toBeVisible();
  await page.getByRole("button", { name: "Edit details" }).click();
  const dialog = page.getByRole("dialog", { name: "Edit details" });
  await expect(dialog.getByLabel("Name")).toHaveValue(name);
  await dialog.getByLabel("Name").fill(`${name} renamed`);
  await dialog.getByLabel("Description").fill("Now with a description");
  await dialog.getByLabel("Objective").fill("A clearer goal");
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("heading", { name: `${name} renamed`, level: 1 })).toBeVisible();
  await expect(page.getByText("A clearer goal")).toBeVisible();
  await expect(page.getByText("Now with a description")).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "Edit details" }).click();
  await expect(dialog.getByLabel("Description")).toHaveValue("Now with a description");
});

test("documents are added to the project and the status report is saved there", async ({
  page,
}) => {
  const name = `Bathroom ${unique()}`;
  await signIn(page);
  await page.goto("/projects");
  await page.getByRole("button", { name: "New project" }).click();
  await page.getByRole("dialog").getByLabel("Name").fill(name);
  await page.getByRole("dialog").getByRole("button", { name: "Create project" }).click();
  await expect(page.getByRole("heading", { name, level: 1 })).toBeVisible();

  await page.getByRole("tab", { name: "Documents" }).click();
  await expect(page).toHaveURL(/tab=documents/);
  await expect(page.getByText("No documents yet.")).toBeVisible();
  await noAxeViolations(page);
  await page.getByRole("button", { name: "Add document" }).click();
  const dialog = page.getByRole("dialog", { name: "Upload documents" });
  await expect(dialog.getByText(`They go into ${name}.`)).toBeVisible();
  await dialog.getByLabel("Files to upload").setInputFiles({
    name: `tiles-${unique()}.md`,
    mimeType: "text/markdown",
    buffer: Buffer.from(`# Tile quote ${unique()}\n\nWhite tiles, 40 square metres.\n`),
  });
  await expect(dialog.getByText("Added")).toBeVisible();
  await dialog.getByRole("button", { name: "Done" }).click();
  const documents = page.getByRole("list", { name: "Project documents" });
  await expect(documents.getByText(/Tile quote/)).toBeVisible();
  await expect(page.getByRole("link", { name, exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Status report" }).click();
  const sheet = page.getByRole("dialog", { name: "Status report" });
  await sheet.getByRole("button", { name: "Save to documents" }).click();
  await expect(page.getByText("Report saved to documents")).toBeVisible();
  await sheet.getByRole("button", { name: "Save to documents" }).click();
  await expect(page.getByText("This report is already in documents")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(documents.getByText(`Status report: ${name}`, { exact: false })).toBeVisible();
  await noAxeViolations(page);
});

test("the projects list arrives with the page, and the other tabs still load", async ({ page }) => {
  const name = `Server first ${unique()}`;
  await signIn(page);
  const created = await page.request.post("/api/v1/projects", {
    headers: { origin: BASE, "idempotency-key": crypto.randomUUID() },
    data: { name },
  });
  expect(created.status()).toBe(201);
  const listReads: string[] = [];
  page.on("request", (request) => {
    const { pathname, search } = new URL(request.url());
    if (pathname === "/api/v1/projects") listReads.push(search);
  });
  const response = await page.goto("/projects");
  // In the server's HTML, before any script runs (architecture 05, section 4).
  expect(await response?.text()).toContain(name);
  const list = page.getByRole("list", { name: "Projects" });
  await expect(list.getByRole("link").filter({ hasText: name })).toBeVisible();
  expect(listReads).toEqual([]);

  const allTab = page.getByRole("tab", { name: "All" });
  // A tap before the page is interactive does nothing; repeat until the tab is chosen.
  await expect(async () => {
    await allTab.click();
    await expect(allTab).toHaveAttribute("aria-selected", "true", { timeout: 500 });
  }).toPass();
  await expect.poll(() => listReads).toEqual([""]);
  await expect(list.getByRole("link").filter({ hasText: name })).toBeVisible();
});

test.describe("in a browser whose time zone and language differ from the server's", () => {
  test.use({ timezoneId: "Pacific/Kiritimati", locale: "de-DE" });

  test("server-loaded screens keep their HTML (no hydration mismatch)", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(String(error)));
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });
    await signIn(page);
    // Records with every browser-dependent date the server-loaded screens show.
    const post = async (path: string, data: object) => {
      const response = await page.request.post(path, {
        headers: { origin: BASE, "idempotency-key": crypto.randomUUID() },
        data,
      });
      expect(response.ok()).toBe(true);
      return z.object({ id: z.string() }).parse(await response.json());
    };
    const { id } = await post("/api/v1/projects", {
      name: `Zone check ${unique()}`,
      startDate: "2027-01-04",
      targetDate: "2027-06-30",
    });
    await post(`/api/v1/projects/${id}/milestones`, { title: "Draft", dueDate: "2027-02-01" });
    await post(`/api/v1/projects/${id}/decisions`, {
      decision: "Ship it",
      decidedOn: "2027-01-05",
    });
    await post("/api/v1/conversations", {});
    const taskTitle = `Zone task ${unique()}`;
    await post("/api/v1/tasks", { title: taskTitle, dueDate: "2027-02-02" });
    // The server's HTML already holds the records (first data loaded on the server).
    expect(await (await page.request.get("/tasks")).text()).toContain(taskTitle);
    expect(await (await page.request.get(`/projects/${id}`)).text()).toContain("Draft, due");
    const project = `/projects/${id}`;
    const tabs = [`${project}?tab=milestones`, `${project}?tab=decisions`];
    for (const path of [
      "/",
      "/projects",
      "/knowledge",
      "/tasks",
      "/memory",
      "/chat",
      "/activity",
      project,
      ...tabs,
    ]) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await page.waitForLoadState("networkidle");
    }
    expect(errors).toEqual([]);
  });
});
