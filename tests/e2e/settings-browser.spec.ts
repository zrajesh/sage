import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import * as z from "zod/mini";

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
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();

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

const TOOLS = [
  { id: "sandbox.run_code", label: "Run code in a sandbox", risk: "read", canAllow: true },
  { id: "browser.open_page", label: "Open pages on allowed sites", risk: "read", canAllow: true },
  {
    id: "browser.submit_form",
    label: "Submit forms on allowed sites",
    risk: "external_write",
    canAllow: false,
  },
  {
    id: "agent.delegate",
    label: "Hand part of a job to a specialist sub-run",
    risk: "read",
    canAllow: true,
  },
] as const;

test("the owner switches a code or browser tool off, and form submission always asks", async ({
  page,
}) => {
  await signIn(page);
  const modes = new Map<string, string>([
    ["sandbox.run_code", "allow"],
    ["browser.open_page", "allow"],
    ["browser.submit_form", "ask"],
  ]);
  const listed = () => TOOLS.map((tool) => ({ ...tool, mode: modes.get(tool.id) ?? "ask" }));
  await page.route("**/api/v1/settings/tools", async (route) => {
    await route.fulfill({ json: { tools: listed() } });
  });
  const saves: string[] = [];
  await page.route("**/api/v1/settings/tools/*", async (route) => {
    const request = route.request();
    const toolId = decodeURIComponent(request.url().split("/").pop() ?? "");
    const { mode } = z.object({ mode: z.string() }).parse(request.postDataJSON());
    saves.push(`${toolId}=${mode}`);
    modes.set(toolId, mode);
    await route.fulfill({ json: { tool: listed().find(({ id }) => id === toolId) } });
  });
  await page.goto("/settings");
  const card = page
    .locator("section")
    .filter({ has: page.getByRole("heading", { name: "Background tools" }) });
  const list = card.getByRole("list", { name: "Background tools" });
  await expect(list.getByRole("listitem")).toHaveCount(4);
  const submitRow = list.getByRole("listitem").filter({ hasText: "Submit forms" });
  await expect(submitRow.getByText("Always asks")).toBeVisible();
  await expect(submitRow.getByRole("radio", { name: "Automatic" })).toHaveCount(0);

  const sandbox = card.getByRole("radiogroup", { name: "Permission for Run code in a sandbox" });
  await sandbox.getByRole("radio", { name: "Off" }).click();
  await expect(sandbox.getByRole("radio", { name: "Off" })).toHaveAttribute("aria-checked", "true");
  expect(saves).toEqual(["sandbox.run_code=off"]);
  const results = await new AxeBuilder({ page }).include("main").analyze();
  expect(results.violations).toEqual([]);
});

test("the tools API lists the switches and refuses what is never allowed", async ({ page }) => {
  await signIn(page);
  const listed = await page.request.get("/api/v1/settings/tools");
  const body = z
    .object({ tools: z.array(z.object({ id: z.string(), canAllow: z.boolean() })) })
    .parse(await listed.json());
  expect(body.tools.map(({ id, canAllow }) => [id, canAllow])).toEqual(
    TOOLS.map(({ id, canAllow }) => [id, canAllow]),
  );
  const always = await page.request.put("/api/v1/settings/tools/browser.submit_form", {
    headers: { origin: BASE },
    data: { mode: "allow" },
  });
  expect(always.status()).toBe(409);
  const unknown = await page.request.put("/api/v1/settings/tools/github.merge_pull_request", {
    headers: { origin: BASE },
    data: { mode: "allow" },
  });
  expect(unknown.status()).toBe(404);
  const foreign = await page.request.put("/api/v1/settings/tools/sandbox.run_code", {
    headers: { origin: "https://elsewhere.example" },
    data: { mode: "off" },
  });
  expect(foreign.status()).toBe(403);
});

test("the owner sets handing work to a sub-run to ask every time, and it is kept", async ({
  page,
}) => {
  await signIn(page);
  await page.goto("/settings");
  const name = "Permission for Hand part of a job to a specialist sub-run";
  const group = page.getByRole("radiogroup", { name });
  await group.getByRole("radio", { name: "Ask every time" }).click();
  await expect(group.getByRole("radio", { name: "Ask every time" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await page.reload();
  const reloaded = page.getByRole("radiogroup", { name });
  await expect(reloaded.getByRole("radio", { name: "Ask every time" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await reloaded.getByRole("radio", { name: "Automatic" }).click();
  await expect(reloaded.getByRole("radio", { name: "Automatic" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  const results = await new AxeBuilder({ page }).include("main").analyze();
  expect(results.violations).toEqual([]);
});
