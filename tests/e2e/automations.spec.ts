import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";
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

async function createDraft(page: Page, name: string): Promise<string> {
  const response = await page.request.post("/api/v1/automations", {
    headers: { origin: BASE, "idempotency-key": unique() },
    data: {
      name,
      trigger: { type: "schedule", schedule: { frequency: "weekdays", time: "08:00" } },
      action: { type: "create_task", title: "Plan the day" },
      permissions: ["create_tasks"],
    },
  });
  expect(response.status()).toBe(201);
  const { id } = z.object({ id: z.string() }).parse(await response.json());
  return id;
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

test("automations need a signed-in owner", async ({ request }) => {
  expect((await request.get("/api/v1/automations")).status()).toBe(401);
});

test("an automation is turned on, duplicated as a draft and deleted from its menu", async ({
  page,
}) => {
  const name = `Morning plan ${unique()}`;
  await signIn(page);
  await createDraft(page, name);
  await page.goto("/automations");
  await expect(page.getByRole("heading", { name: "Automations", level: 1 })).toBeVisible();

  const entry = entryFor(page, name);
  await expect(entry.getByText("Every weekday at 08:00", { exact: false })).toBeVisible();
  const toggle = entry.getByRole("switch");
  await expect(toggle).toHaveAttribute("aria-checked", "false");
  // Turning on asks first with the saved version's estimate (AUT-6); Cancel leaves it off.
  await toggle.click();
  const confirm = page.getByRole("dialog", { name: "Turn on this automation?" });
  await expect(confirm.getByText(/About \d+ runs a month/)).toBeVisible();
  await noAxeViolations(page);
  await confirm.getByRole("button", { name: "Cancel" }).click();
  await expect(confirm).toBeHidden();
  await expect(toggle).toHaveAttribute("aria-checked", "false");
  await toggle.click();
  await confirm.getByRole("button", { name: "Turn on" }).click();
  await expect(confirm).toBeHidden();
  await expect(toggle).toHaveAttribute("aria-checked", "true");
  await noAxeViolations(page);

  const more = entry.getByRole("button", { name: `More actions for ${name}` });
  await more.click();
  const menu = page.getByRole("menu", { name: `More actions for ${name}` });
  await expect(menu.getByRole("menuitem")).toHaveText(["Edit", "Run now", "Duplicate", "Delete"]);
  await expect(menu.getByRole("menuitem", { name: "Edit" })).toBeFocused();
  await noAxeViolations(page);
  await menu.getByRole("menuitem", { name: "Duplicate" }).click();
  const copy = entryFor(page, `${name} (copy)`);
  await expect(copy).toBeVisible();
  await expect(copy.getByRole("switch")).toHaveAttribute("aria-checked", "false");

  await copy.getByRole("button", { name: `More actions for ${name} (copy)` }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  const dialog = page.getByRole("dialog", { name: "Delete this automation?" });
  await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused();
  await dialog.getByRole("button", { name: "Delete automation" }).click();
  await expect(copy).toHaveCount(0);
  await expect(entry).toBeVisible();
});

test("the row menu works from the keyboard and returns focus", async ({ page }) => {
  const name = `Keyboard plan ${unique()}`;
  await signIn(page);
  await createDraft(page, name);
  await page.goto("/automations");
  const more = entryFor(page, name).getByRole("button", { name: `More actions for ${name}` });
  await more.focus();
  await page.keyboard.press("Enter");
  const menu = page.getByRole("menu");
  await expect(menu.getByRole("menuitem", { name: "Edit" })).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(menu.getByRole("menuitem", { name: "Delete" })).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(menu.getByRole("menuitem", { name: "Edit" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(more).toBeFocused();
  await more.click();
  await page.getByRole("heading", { name: "Automations", level: 1 }).click();
  await expect(page.getByRole("menu")).toHaveCount(0);
});

test("a new automation is checked, saved as a draft, tested and activated", async ({ page }) => {
  const name = `Weekly plan ${unique()}`;
  await signIn(page);
  await page.goto("/automations");
  await page.getByRole("link", { name: "New automation" }).click();
  await expect(page.getByRole("heading", { name: "New automation", level: 1 })).toBeVisible();

  const actions = page.getByRole("button", { name: "Save draft" }).filter({ visible: true });
  await page.getByRole("radio", { name: "Chosen days" }).click();
  await page.getByRole("checkbox", { name: "Monday" }).uncheck();
  await actions.click();
  await expect(page.getByText("Give the automation a name.")).toBeVisible();
  await expect(page.getByText("Choose at least one day.")).toBeVisible();
  await expect(page.getByText("Say what the task should be called.")).toBeVisible();

  await page.getByLabel("Name").fill(name);
  await page.getByRole("checkbox", { name: "Friday" }).check();
  await page.getByRole("checkbox", { name: "Tuesday" }).check();
  await page.getByLabel("Time").fill("17:30");
  await expect(page.getByText("Every Tuesday and Friday at 17:30, your time zone")).toBeVisible();
  await page.getByLabel("Task title").fill("Plan next week");
  await noAxeViolations(page);
  await actions.click();

  await expect(page.getByRole("heading", { name, level: 1 })).toBeVisible();
  await expect(page).toHaveURL(/\/automations\/[0-9a-f-]{36}$/);
  await expect(page.getByText("Draft", { exact: true })).toBeVisible();
  await expect(page.getByText("Next runs")).toBeVisible();
  await noAxeViolations(page);

  await page.getByRole("button", { name: "Test run" }).filter({ visible: true }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Test run: Creates the task “Plan next week”." }),
  ).toBeVisible();
  await page.getByRole("tab", { name: "Runs" }).click();
  const runs = page.getByRole("list", { name: "Runs" });
  await expect(runs.getByText("Test run")).toBeVisible();
  await expect(runs.getByText("Completed")).toBeVisible();
  await noAxeViolations(page);

  await page.getByRole("tab", { name: "Setup" }).click();
  // AUT-6: an unsaved change is saved first, then activation waits for the estimate to be seen.
  await page.getByRole("checkbox", { name: "Tuesday" }).uncheck();
  const activate = page.getByRole("button", { name: "Activate" }).filter({ visible: true });
  await page.getByRole("switch", { name: "Create tasks" }).click();
  await activate.click();
  const confirm = page.getByRole("dialog", { name: "Turn on this automation?" });
  await expect(
    confirm.getByText(/^About [45] runs a month, \d+ background events a month\./),
  ).toBeVisible();
  await expect(confirm.getByText(/Model use per run: none\./)).toBeVisible();
  await noAxeViolations(page);
  await confirm.getByRole("button", { name: "Cancel" }).click();
  await expect(confirm).toBeHidden();
  await expect(page.getByText("Draft", { exact: true })).toBeVisible();
  await expect(page.getByText("Every Friday at 17:30, your time zone")).toBeVisible();
  await activate.click();
  await confirm.getByRole("button", { name: "Turn on" }).click();
  await expect(page.getByText("On", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Save changes" }).filter({ visible: true }),
  ).toBeVisible();

  await page.goto("/automations");
  await expect(entryFor(page, name).getByRole("switch")).toHaveAttribute("aria-checked", "true");
});

test("editing an active automation keeps it on and shows the new schedule", async ({ page }) => {
  const name = `Edit plan ${unique()}`;
  await signIn(page);
  await createDraft(page, name);
  await page.goto("/automations");
  await entryFor(page, name).getByRole("switch").click();
  await page
    .getByRole("dialog", { name: "Turn on this automation?" })
    .getByRole("button", { name: "Turn on" })
    .click();
  await expect(entryFor(page, name).getByRole("switch")).toHaveAttribute("aria-checked", "true");
  await entryFor(page, name).getByRole("link", { name, exact: true }).click();
  await expect(page.getByRole("heading", { name, level: 1 })).toBeVisible();
  await page.getByRole("radio", { name: "Every day" }).click();
  await expect(page.getByText("Run times appear when you save.")).toBeVisible();
  await page.getByRole("button", { name: "Save changes" }).filter({ visible: true }).click();
  await expect(page.getByText("Next runs")).toBeVisible();
  await page.goto("/automations");
  const entry = entryFor(page, name);
  await expect(entry.getByText("Every day at 08:00, your time zone")).toBeVisible();
  await expect(entry.getByRole("switch")).toHaveAttribute("aria-checked", "true");
});

test("Run now carries out the action once and the run shows in the history", async ({ page }) => {
  const name = `Run now plan ${unique()}`;
  await signIn(page);
  await createDraft(page, name);
  await page.goto("/automations");
  await entryFor(page, name)
    .getByRole("button", { name: `More actions for ${name}` })
    .click();
  await page.getByRole("menuitem", { name: "Run now" }).click();
  await expect(page.getByText("Run completed")).toBeVisible();
  await expect(entryFor(page, name).getByText("Completed")).toBeVisible();

  await entryFor(page, name).getByRole("link", { name, exact: true }).click();
  await page.getByRole("tab", { name: "Runs" }).click();
  const runs = page.getByRole("list", { name: "Runs" });
  await expect(runs.getByText("Run by you")).toBeVisible();
  await runs.getByRole("link", { name: "Open the task it created" }).click();
  await expect(page).toHaveURL(/\/tasks\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { name: "Task", level: 1 })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Title" })).toHaveValue("Plan the day");
});

test("Run now needs an Idempotency-Key, and repeating one queues no second run", async ({
  page,
}) => {
  await signIn(page);
  const id = await createDraft(page, `Run once ${unique()}`);
  const url = `/api/v1/automations/${id}/run`;
  expect((await page.request.post(url, { headers: { origin: BASE } })).status()).toBe(400);
  const headers = { origin: BASE, "idempotency-key": unique() };
  const first = await page.request.post(url, { headers });
  const again = await page.request.post(url, { headers });
  expect([first.status(), again.status()]).toEqual([201, 201]);
  const { runId } = z.object({ runId: z.string() }).parse(await first.json());
  expect(await again.json()).toEqual({ runId, status: "completed" });
  const runs = await page.request.get(`/api/v1/automations/${id}/runs`);
  const { items } = z.object({ items: z.array(z.unknown()) }).parse(await runs.json());
  expect(items).toHaveLength(1);
});

test("an unknown automation shows a load error", async ({ page }) => {
  await signIn(page);
  await page.goto("/automations/00000000-0000-4000-8000-000000000000");
  await expect(page.getByText("Could not load the automation.")).toBeVisible();
});

test("a briefing automation prepares the weekly review and its notification opens it", async ({
  page,
}) => {
  const name = `Friday review ${unique()}`;
  await signIn(page);
  await page.goto("/automations/new");
  await page.getByLabel("Name").fill(name);
  await page.getByLabel("Action").selectOption({ label: "Send briefing" });
  await expect(page.getByLabel("Task title")).toBeHidden();
  await page.getByLabel("Briefing").selectOption({ label: "Weekly review" });
  await expect(page.getByText("Each run prepares a review of the last seven days")).toBeVisible();
  await noAxeViolations(page);
  await page.getByRole("button", { name: "Save draft" }).filter({ visible: true }).click();
  await expect(page.getByRole("heading", { name, level: 1 })).toBeVisible();
  await expect(page.getByLabel("Briefing")).toHaveValue("weekly");

  const started = new Date().toISOString();
  await page.goto("/automations");
  await entryFor(page, name)
    .getByRole("button", { name: `More actions for ${name}` })
    .click();
  await page.getByRole("menuitem", { name: "Run now" }).click();
  await expect(page.getByText("Run completed")).toBeVisible();

  // The review is prepared as background work; its notification links to it on Home.
  const notice = z.object({
    items: z.array(
      z.object({ title: z.string(), link: z.nullable(z.string()), createdAt: z.string() }),
    ),
  });
  await expect
    .poll(async () => {
      const { items } = notice.parse(
        await (await page.request.get("/api/v1/notifications")).json(),
      );
      const ready = items.find(
        ({ title, createdAt }) => title === "Your weekly review is ready" && createdAt >= started,
      );
      return ready?.link ?? null;
    })
    .toBe("/?briefing=weekly");
  await page.goto("/?briefing=weekly");
  const card = page.getByRole("region", { name: "Weekly review" });
  await expect(card.getByRole("radio", { name: "This week" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await expect(card.getByText(/^From \d{4}-\d{2}-\d{2} to \d{4}-\d{2}-\d{2} /)).toBeVisible();
  await noAxeViolations(page);
});

test("a template opens the editor filled in, ready to save", async ({ page }) => {
  await signIn(page);
  await page.goto("/automations/new?template=weekly-review");
  await expect(page.getByRole("heading", { name: "New automation", level: 1 })).toBeVisible();
  await expect(page.getByLabel("Name")).toHaveValue("Weekly review");
  await expect(page.getByText("Every Friday at 16:00, your time zone")).toBeVisible();
  await noAxeViolations(page);
  await page.getByRole("button", { name: "Save draft" }).filter({ visible: true }).click();
  await expect(page).toHaveURL(/\/automations\/[0-9a-f-]{36}$/);
  const id = page.url().split("/").at(-1) ?? "";
  const detail = await page.request.get(`/api/v1/automations/${id}`);
  const { action } = z.object({ action: z.unknown() }).parse(await detail.json());
  expect(action).toEqual({ type: "briefing", kind: "weekly" });
  // Leave the shared test owner as it was.
  const removed = await page.request.delete(`/api/v1/automations/${id}`, {
    headers: { origin: BASE },
  });
  expect(removed.ok()).toBe(true);
});
