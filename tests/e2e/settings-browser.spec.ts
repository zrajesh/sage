import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { z } from "zod";

const BASE = "http://localhost:3201";
test.use({ baseURL: BASE });

const URL_PATTERN = "**/api/v1/settings/browser";

async function signIn(page: Page) {
  const response = await page.request.post("/api/v1/auth/test-sign-in", {
    headers: { origin: BASE },
  });
  expect(response.status()).toBe(200);
}

/**
 * The list is shared by every test of the one test owner, so the screen tests answer the reads
 * and saves themselves, like a server that keeps the list (the service has integration tests).
 */
async function serveSites(page: Page, initial: string[]): Promise<string[][]> {
  let current = initial;
  const saves: string[][] = [];
  await page.route(URL_PATTERN, async (route) => {
    const request = route.request();
    if (request.method() === "GET") {
      await route.fulfill({ json: { allowedHosts: current } });
      return;
    }
    const { allowedHosts } = z
      .object({ allowedHosts: z.array(z.string()) })
      .parse(request.postDataJSON());
    saves.push(allowedHosts);
    if (allowedHosts.some((host) => host.includes("localhost"))) {
      const message = "Only public website names can be allowed, such as docs.example.org.";
      await route.fulfill({ status: 400, json: { error: { message, details: { invalid: [] } } } });
      return;
    }
    current = allowedHosts.map((host) => host.toLowerCase());
    await route.fulfill({ json: { allowedHosts: current } });
  });
  return saves;
}

test("the owner adds and removes allowed sites, and a refused entry is explained", async ({
  page,
}) => {
  await signIn(page);
  const saves = await serveSites(page, ["docs.example"]);
  await page.goto("/settings");
  const card = page
    .locator("section")
    .filter({ has: page.getByRole("heading", { name: "Browser actions" }) });
  const list = card.getByRole("list", { name: "Allowed sites" });
  await expect(list.getByRole("listitem")).toHaveText([/docs\.example/u]);

  const field = card.getByLabel("Add a site");
  await field.fill("localhost");
  await card.getByRole("button", { name: "Add site" }).click();
  await expect(card.getByRole("alert")).toHaveText(/Only public website names/u);
  await expect(field).toHaveAttribute("aria-invalid", "true");

  await field.fill("Shop.Example.org");
  await card.getByRole("button", { name: "Add site" }).click();
  await expect(list.getByRole("listitem")).toHaveText([/docs\.example/u, /shop\.example\.org/u]);
  await expect(field).toHaveValue("");
  await expect(page.getByText("Saved")).toBeVisible();

  await card.getByRole("button", { name: "Remove docs.example" }).click();
  await expect(list.getByRole("listitem")).toHaveText([/shop\.example\.org/u]);
  await expect(list.getByRole("listitem").first()).toBeFocused();
  expect(saves).toEqual([
    ["docs.example", "localhost"],
    ["docs.example", "Shop.Example.org"],
    ["shop.example.org"],
  ]);
  const results = await new AxeBuilder({ page }).include("main").analyze();
  expect(results.violations).toEqual([]);
});

test("an empty list says no pages are opened", async ({ page }) => {
  await signIn(page);
  await serveSites(page, []);
  await page.goto("/settings");
  const card = page
    .locator("section")
    .filter({ has: page.getByRole("heading", { name: "Browser actions" }) });
  await expect(card.getByText(/No sites yet/u)).toBeVisible();
});

test("the API keeps public names only and refuses writes from another origin", async ({ page }) => {
  await signIn(page);
  const refused = await page.request.put("/api/v1/settings/browser", {
    headers: { origin: BASE },
    data: { allowedHosts: ["docs.example", "10.0.0.1", "printer.local"] },
  });
  expect(refused.status()).toBe(400);
  expect(await refused.json()).toMatchObject({
    error: { details: { invalid: ["10.0.0.1", "printer.local"] } },
  });
  const foreign = await page.request.put("/api/v1/settings/browser", {
    headers: { origin: "https://elsewhere.example" },
    data: { allowedHosts: ["docs.example"] },
  });
  expect(foreign.status()).toBe(403);
  const saved = await page.request.put("/api/v1/settings/browser", {
    headers: { origin: BASE },
    data: { allowedHosts: ["https://Docs.Example/handbook"] },
  });
  expect(await saved.json()).toEqual({ allowedHosts: ["docs.example"] });
});
