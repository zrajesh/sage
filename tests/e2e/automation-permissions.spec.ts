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

async function draftWithout(page: Page, name: string): Promise<string> {
  const response = await page.request.post("/api/v1/automations", {
    headers: { origin: BASE, "idempotency-key": unique() },
    data: {
      name,
      trigger: { type: "event", event: "important_mail" },
      action: { type: "create_task", title: "Answer the mail" },
    },
  });
  expect(response.status()).toBe(201);
  const { id } = z.object({ id: z.string() }).parse(await response.json());
  return id;
}

test("an automation turns on only with the permissions it needs (AUT-2)", async ({ page }) => {
  const name = `Mail follow-up ${unique()}`;
  await signIn(page);
  const id = await draftWithout(page, name);

  // The list switch is refused by the server and the automation stays off.
  await page.goto("/automations");
  await entryFor(page, name).getByRole("switch").click();
  await page
    .getByRole("dialog", { name: "Turn on this automation?" })
    .getByRole("button", { name: "Turn on" })
    .click();
  await expect(
    page.getByText(
      "Turn on the permissions this automation needs first: Read your mail, Create tasks.",
    ),
  ).toBeVisible();
  await expect(entryFor(page, name).getByRole("switch")).toHaveAttribute("aria-checked", "false");

  // The editor lists each permission as a switch and asks for them before anything is saved.
  await page.goto(`/automations/${id}`);
  const permissions = page.getByRole("group", { name: "Permissions required" });
  const mail = permissions.getByRole("switch", { name: "Read your mail" });
  const tasks = permissions.getByRole("switch", { name: "Create tasks" });
  await expect(mail).toHaveAttribute("aria-checked", "false");
  await tasks.click();
  const activate = page.getByRole("button", { name: "Activate" }).filter({ visible: true });
  await activate.click();
  await expect(permissions.getByRole("alert")).toHaveText("Turn on Read your mail to activate it.");
  await expect(page.getByRole("dialog", { name: "Turn on this automation?" })).toBeHidden();
  await noAxeViolations(page);
  await mail.click();
  await activate.click();
  await page
    .getByRole("dialog", { name: "Turn on this automation?" })
    .getByRole("button", { name: "Turn on" })
    .click();
  await expect(page.getByText("On", { exact: true })).toBeVisible();
  await page.reload();
  await expect(mail).toHaveAttribute("aria-checked", "true");
  await expect(tasks).toHaveAttribute("aria-checked", "true");
  await noAxeViolations(page);
});
