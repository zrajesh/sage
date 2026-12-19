import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import * as z from "zod/mini";

const BASE = "http://localhost:3201";
test.use({ baseURL: BASE });

const created = z.object({ id: z.string() });
const unique = () => `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

async function signIn(page: Page) {
  const response = await page.request.post("/api/v1/auth/test-sign-in", {
    headers: { origin: BASE },
  });
  expect(response.status()).toBe(200);
}

async function post(page: Page, url: string, data: object): Promise<string> {
  const response = await page.request.post(url, {
    headers: { origin: BASE, "idempotency-key": crypto.randomUUID() },
    data,
  });
  expect(response.status()).toBe(201);
  return created.parse(await response.json()).id;
}

/**
 * A project of its own, so other tests' inbox tasks never join the selection. Titles carry the
 * project's tag, so rows from a parallel run of the same test never match.
 */
async function projectWithTasks(page: Page, titles: string[], isMobile: boolean) {
  const tag = unique();
  const name = `Bulk ${tag}`;
  const projectId = await post(page, "/api/v1/projects", { name });
  for (const title of titles)
    await post(page, "/api/v1/tasks", { title: `${title} ${tag}`, projectId });
  await page.goto("/tasks");
  if (isMobile) {
    await page.getByRole("button", { name: "Filters" }).click();
    const sheet = page.getByRole("dialog", { name: "Filter tasks" });
    await sheet.getByLabel("Project").selectOption({ label: name });
    await sheet.getByRole("button", { name: "Show tasks" }).click();
  } else {
    await page.getByLabel("Filter by project").selectOption({ label: name });
  }
  return (title: string) => `${title} ${tag}`;
}

const row = (page: Page, title: string) => page.getByRole("listitem").filter({ hasText: title });

test("selected tasks change status together, with Undo", async ({ page, isMobile }) => {
  const titles = ["Sand the deck", "Oil the deck", "Sweep the deck"];
  await signIn(page);
  const t = await projectWithTasks(page, titles, isMobile);
  await expect(row(page, t("Sweep the deck"))).toBeVisible();
  await page.getByRole("button", { name: "Select", exact: true }).click();
  const bar = page.getByRole("region", { name: "Bulk actions" });
  await expect(bar.getByText("0 selected", { exact: true })).toBeVisible();
  await page.getByLabel(`Select: ${t("Sand the deck")}`).check();
  await page.getByLabel(`Select: ${t("Oil the deck")}`).check();
  await expect(bar.getByText("2 selected", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Select all")).toHaveJSProperty("indeterminate", true);
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations).toEqual([]);

  await bar.getByLabel("Set status").selectOption("in_progress");
  await expect(page.getByText("2 tasks updated")).toBeVisible();
  await expect(bar).toBeHidden();
  await expect(row(page, t("Sand the deck"))).toBeHidden();
  await expect(row(page, t("Sweep the deck"))).toBeVisible();

  await page.getByRole("button", { name: "Undo" }).click();
  await expect(row(page, t("Sand the deck"))).toBeVisible();
  await expect(row(page, t("Oil the deck"))).toBeVisible();
});

test("selected tasks get a due date, move to no project, and delete after confirming", async ({
  page,
  isMobile,
}) => {
  const titles = ["Call the plumber", "Order tiles"];
  await signIn(page);
  const t = await projectWithTasks(page, titles, isMobile);
  await expect(row(page, t("Order tiles"))).toBeVisible();
  await page.getByRole("button", { name: "Select", exact: true }).click();
  await page.getByLabel("Select all").check();
  const bar = page.getByRole("region", { name: "Bulk actions" });
  await expect(bar.getByText("2 selected", { exact: true })).toBeVisible();

  await bar.getByRole("button", { name: "Set due date" }).click();
  const dialog = page.getByRole("dialog", { name: "Set due date" });
  await expect(dialog.getByRole("button", { name: "Set date" })).toBeDisabled();
  await dialog.getByLabel("Due date").fill("2031-05-20");
  await dialog.getByRole("button", { name: "Set date" }).click();
  await expect(page.getByText("2 tasks updated")).toBeVisible();
  await expect(row(page, t("Order tiles")).getByText("May 20, 2031")).toBeVisible();

  await page.getByRole("button", { name: "Select", exact: true }).click();
  await page.getByLabel(`Select: ${t("Order tiles")}`).check();
  await bar.getByRole("button", { name: "Delete" }).click();
  const confirm = page.getByRole("dialog", { name: "Delete 1 task?" });
  await expect(confirm.getByRole("button", { name: "Cancel" })).toBeFocused();
  await confirm.getByRole("button", { name: "Delete task" }).click();
  await expect(page.getByText("1 task deleted")).toBeVisible();
  await expect(row(page, t("Order tiles"))).toBeHidden();
  await expect(row(page, t("Call the plumber"))).toBeVisible();

  await page.getByRole("button", { name: "Select", exact: true }).click();
  await page.getByLabel(`Select: ${t("Call the plumber")}`).check();
  await bar.getByLabel("Move to project").selectOption({ label: "No project" });
  await expect(page.getByText("1 task updated")).toBeVisible();
  await expect(row(page, t("Call the plumber"))).toBeHidden();
});

test("Cancel leaves selection, and the bar stays clear of the phone bottom bar", async ({
  page,
  isMobile,
}) => {
  await signIn(page);
  const t = await projectWithTasks(page, ["Rake leaves"], isMobile);
  await page.getByRole("button", { name: "Select", exact: true }).click();
  const bar = page.getByRole("region", { name: "Bulk actions" });
  await expect(bar).toBeVisible();
  if (isMobile) {
    const barBox = await bar.boundingBox();
    const navBox = await page.getByRole("navigation", { name: "Main" }).last().boundingBox();
    expect(barBox).not.toBeNull();
    expect(navBox).not.toBeNull();
    if (barBox !== null && navBox !== null) {
      const { y, height } = barBox;
      expect(y + height).toBeLessThanOrEqual(navBox.y + 1);
    }
  }
  await bar.getByRole("button", { name: "Cancel" }).click();
  await expect(bar).toBeHidden();
  await expect(page.getByLabel(`Complete: ${t("Rake leaves")}`)).toBeVisible();
});
