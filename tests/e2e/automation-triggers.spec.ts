import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";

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

/** The table row on wide screens, the card on phones. */
function entryFor(page: Page, name: string): Locator {
  const isWide = (page.viewportSize()?.width ?? 0) >= 768;
  const container = isWide
    ? page.getByRole("table")
    : page.getByRole("list", { name: "Automations" });
  return container.locator(isWide ? "tr" : "li").filter({
    has: page.getByRole("link", { name, exact: true }),
  });
}

test("a condition trigger is chosen in the editor, checked and saved (AUT-1)", async ({ page }) => {
  const name = `Stale projects ${unique()}`;
  await signIn(page);
  await page.goto("/automations/new");
  await expect(page.getByRole("heading", { name: "New automation", level: 1 })).toBeVisible();
  await page.getByLabel("Name").fill(name);
  await page.getByLabel("Task title").fill("Review quiet projects");
  await page.getByRole("radio", { name: "Condition" }).click();
  await expect(page.getByLabel("Time")).toBeHidden();
  const days = page.getByLabel("Days without activity");
  await days.fill("0");
  await expect(page.getByText("Choose the number of days.")).toBeVisible();
  await page.getByRole("button", { name: "Save draft" }).filter({ visible: true }).click();
  await expect(page.getByText("Choose 1 to 90 days.")).toBeVisible();
  await days.fill("21");
  await expect(
    page.getByText("When a project has had no activity for 21 days, checked once a day"),
  ).toBeVisible();
  await noAxeViolations(page);
  await page.getByRole("button", { name: "Save draft" }).filter({ visible: true }).click();
  await expect(page.getByRole("heading", { name, level: 1 })).toBeVisible();
  await expect(page).toHaveURL(/\/automations\/[0-9a-f-]{36}$/);

  await page.reload();
  await expect(page.getByRole("radio", { name: "Condition" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await expect(page.getByLabel("Days without activity")).toHaveValue("21");
  await page
    .getByRole("combobox", { name: "Condition" })
    .selectOption({ label: "A task is overdue" });
  await expect(page.getByLabel("Days without activity")).toBeHidden();
  await page.getByRole("switch", { name: "Create tasks" }).click();
  await page.getByRole("button", { name: "Activate" }).filter({ visible: true }).click();
  const confirm = page.getByRole("dialog", { name: "Turn on this automation?" });
  await expect(confirm.getByText(/^About 30 runs a month/)).toBeVisible();
  await confirm.getByRole("button", { name: "Turn on" }).click();
  await expect(page.getByText("On", { exact: true })).toBeVisible();
  await noAxeViolations(page);

  await page.goto("/automations");
  await expect(
    entryFor(page, name).getByText("When a task is overdue, checked once a day"),
  ).toBeVisible();
});

test("an event trigger runs a lead time before a task's due day ends (AUT-1)", async ({ page }) => {
  const name = `Deadline nudge ${unique()}`;
  await signIn(page);
  await page.goto("/automations/new");
  await page.getByLabel("Name").fill(name);
  await page.getByLabel("Task title").fill("Finish what is due");
  await page.getByRole("radio", { name: "Event" }).click();
  const lead = page.getByLabel("Minutes before");
  await expect(lead).toHaveValue("60");
  await lead.fill("2000");
  await page.getByRole("button", { name: "Save draft" }).filter({ visible: true }).click();
  await expect(page.getByText("Choose 5 to 1,440 minutes.")).toBeVisible();
  await lead.fill("120");
  await expect(page.getByText("2 hours before an open task's due day ends")).toBeVisible();
  await noAxeViolations(page);
  await page.getByRole("button", { name: "Save draft" }).filter({ visible: true }).click();
  await expect(page.getByRole("heading", { name, level: 1 })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("radio", { name: "Event" })).toHaveAttribute("aria-checked", "true");
  await expect(page.getByLabel("Minutes before")).toHaveValue("120");
  await page.goto("/automations");
  await expect(
    entryFor(page, name).getByText("2 hours before an open task's due day ends"),
  ).toBeVisible();
});

test("a meeting event is chosen in the editor and saved (AUT-1, ADR-115)", async ({ page }) => {
  const name = `Meeting prep ${unique()}`;
  await signIn(page);
  await page.goto("/automations/new");
  await page.getByLabel("Name").fill(name);
  await page.getByLabel("Task title").fill("Prepare for the meeting");
  await page.getByRole("radio", { name: "Event" }).click();
  await page
    .getByRole("combobox", { name: "Event" })
    .selectOption({ label: "A meeting is about to start" });
  await page.getByLabel("Minutes before").fill("15");
  await expect(page.getByText("15 minutes before a meeting on your calendar starts")).toBeVisible();
  await expect(page.getByText(/Reads your Google Calendar/)).toBeVisible();
  await noAxeViolations(page);
  await page.getByRole("button", { name: "Save draft" }).filter({ visible: true }).click();
  await expect(page.getByRole("heading", { name, level: 1 })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("combobox", { name: "Event" })).toHaveValue("upcoming_meeting");
  await expect(page.getByLabel("Minutes before")).toHaveValue("15");
  await page.goto("/automations");
  await expect(
    entryFor(page, name).getByText("15 minutes before a meeting on your calendar starts"),
  ).toBeVisible();
});

test("a GitHub event needs no lead time and is saved (AUT-1, ADR-116)", async ({ page }) => {
  const name = `GitHub follow-up ${unique()}`;
  const preview = /^When a chosen GitHub repository has a new pull request, issue or failed check/;
  await signIn(page);
  await page.goto("/automations/new");
  await page.getByLabel("Name").fill(name);
  await page.getByLabel("Task title").fill("Look at GitHub");
  await page.getByRole("radio", { name: "Event" }).click();
  await page
    .getByRole("combobox", { name: "Event" })
    .selectOption({ label: "Something happens on GitHub" });
  await expect(page.getByLabel("Minutes before")).toBeHidden();
  await expect(page.getByText(preview)).toBeVisible();
  await noAxeViolations(page);
  await page.getByRole("button", { name: "Save draft" }).filter({ visible: true }).click();
  await expect(page.getByRole("heading", { name, level: 1 })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("combobox", { name: "Event" })).toHaveValue("github_activity");
  await page.goto("/automations");
  await expect(entryFor(page, name).getByText(preview)).toBeVisible();
});

test("an important mail event needs no lead time and is saved (AUT-1, ADR-117)", async ({
  page,
}) => {
  const name = `Mail follow-up ${unique()}`;
  const preview = /^When a message from a person arrives that waits for your reply/;
  await signIn(page);
  await page.goto("/automations/new");
  await page.getByLabel("Name").fill(name);
  await page.getByLabel("Task title").fill("Answer important mail");
  await page.getByRole("radio", { name: "Event" }).click();
  await page
    .getByRole("combobox", { name: "Event" })
    .selectOption({ label: "Important mail arrives" });
  await expect(page.getByLabel("Minutes before")).toBeHidden();
  await expect(page.getByText(preview)).toBeVisible();
  await expect(page.getByText(/Gmail must be connected and on/)).toBeVisible();
  await noAxeViolations(page);
  await page.getByRole("button", { name: "Save draft" }).filter({ visible: true }).click();
  await expect(page.getByRole("heading", { name, level: 1 })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("combobox", { name: "Event" })).toHaveValue("important_mail");
  await page.goto("/automations");
  await expect(entryFor(page, name).getByText(preview)).toBeVisible();
});

test("If conditions are added, checked, saved and removed (AUT-2)", async ({ page }) => {
  const name = `Only when overdue ${unique()}`;
  await signIn(page);
  await page.goto("/automations/new");
  await page.getByLabel("Name").fill(name);
  await page.getByLabel("Task title").fill("Clear the overdue work");
  const ifSection = page.getByRole("region", { name: "If", exact: true });
  await expect(ifSection.getByText(/^Optional\./)).toBeVisible();
  await ifSection.getByRole("button", { name: "Add condition" }).click();
  await expect(ifSection.getByText("Runs only if a task is overdue.")).toBeVisible();
  await ifSection.getByRole("button", { name: "Add condition" }).click();
  await ifSection
    .getByRole("combobox", { name: "Condition 2" })
    .selectOption({ label: "A project has had no activity" });
  const days = ifSection.getByLabel("Days without activity");
  await days.fill("0");
  await page.getByRole("button", { name: "Save draft" }).filter({ visible: true }).click();
  await expect(ifSection.getByText("Choose 1 to 90 days.")).toBeVisible();
  await expect(page).toHaveURL(/\/automations\/new/);
  await days.fill("5");
  await expect(
    ifSection.getByText(
      "Runs only if a task is overdue and a project has had no activity for 5 days.",
    ),
  ).toBeVisible();
  await ifSection.getByRole("button", { name: "Add condition" }).click();
  await expect(ifSection.getByRole("button", { name: "Add condition" })).toBeHidden();
  await expect(ifSection.getByText("You can add up to 3 conditions.")).toBeVisible();
  await ifSection.getByRole("button", { name: "Remove condition 3" }).click();
  await noAxeViolations(page);
  await page.getByRole("button", { name: "Save draft" }).filter({ visible: true }).click();
  await expect(page.getByRole("heading", { name, level: 1 })).toBeVisible();

  await page.reload();
  const saved = page.getByRole("region", { name: "If", exact: true });
  await expect(saved.getByRole("combobox", { name: "Condition 1" })).toHaveValue("task_overdue");
  await expect(saved.getByLabel("Days without activity")).toHaveValue("5");
  await saved.getByRole("button", { name: "Remove condition 1" }).click();
  await expect(
    saved.getByText("Runs only if a project has had no activity for 5 days."),
  ).toBeVisible();
  await page.getByRole("button", { name: "Save draft" }).filter({ visible: true }).click();
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole("region", { name: "If", exact: true }).getByRole("listitem"),
  ).toHaveCount(1);
});
