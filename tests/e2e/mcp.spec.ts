import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import * as z from "zod/mini";
import { holdDeletes } from "../helpers/hold-deletes";

const BASE = "http://localhost:3201";
const SERVERS = "/api/v1/integrations/mcp/servers";
test.use({ baseURL: BASE });

const listSchema = z.object({ servers: z.array(z.object({ id: z.string(), url: z.string() })) });

// Desktop and phone runs share the test owner, so each adds its own simulated server.
const SERVERS_BY_PROJECT = {
  desktop: {
    url: "https://mcp.example.test/notes",
    name: "Shared notes",
    credential: "",
    tool: "search_notes",
  },
  mobile: {
    url: "https://mcp.example.test/secured",
    name: "Secured notes",
    credential: "sim-mcp-token",
    tool: "search_notes",
  },
} as const;

async function signIn(page: Page) {
  const response = await page.request.post("/api/v1/auth/test-sign-in", {
    headers: { origin: BASE },
  });
  expect(response.status()).toBe(200);
}

/** Removes the run's server if an earlier run stopped half way. */
async function removeExisting(page: Page, url: string) {
  const listed = await page.request.get(SERVERS);
  const { servers } = listSchema.parse(await listed.json());
  for (const server of servers.filter((entry) => entry.url === url)) {
    await page.request.delete(`${SERVERS}/${server.id}`, { headers: { origin: BASE } });
  }
}

async function expectCleanPage(page: Page) {
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations).toEqual([]);
  const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(scrollWidth).toBeLessThanOrEqual(page.viewportSize()?.width ?? 0);
}

test("adds an MCP server, reviews a tool and removes the server", async ({ page }, testInfo) => {
  const { desktop, mobile } = SERVERS_BY_PROJECT;
  const { url, name, credential, tool } = testInfo.project.name === "mobile" ? mobile : desktop;
  await signIn(page);
  await removeExisting(page, url);
  await page.goto("/integrations");
  const section = page.getByRole("region", { name: "MCP servers" });
  await section.getByRole("button", { name: "Add MCP server" }).click();

  const dialog = page.getByRole("dialog", { name: "Add MCP server" });
  await dialog.getByRole("button", { name: "Connect" }).click();
  await expect(dialog.getByText("Use an https:// address")).toBeVisible();
  await dialog.getByLabel("Server address").fill("https://mcp.example.test/missing");
  await dialog.getByLabel("Name").fill(name);
  await dialog.getByRole("button", { name: "Connect" }).click();
  await expect(dialog.getByRole("alert")).toHaveText(/could not reach that server/u);

  await dialog.getByLabel("Server address").fill(url);
  if (credential !== "") await dialog.getByLabel("Access token").fill(credential);
  await dialog.getByRole("button", { name: "Connect" }).click();
  await expect(dialog).toHaveCount(0);

  const tools = section.getByRole("list", { name: `Tools of ${name}` });
  const row = tools.getByRole("listitem").filter({ hasText: tool });
  await expect(row.getByText("New — review needed")).toBeVisible();
  await expectCleanPage(page);

  await row.getByRole("radio", { name: "Reads only" }).click();
  await row.getByRole("button", { name: "Turn on" }).click();
  await expect(row.getByText("On", { exact: true })).toBeVisible();
  await expect(row.getByText("Reads only: still asks first")).toBeVisible();
  await row.getByRole("button", { name: "Turn off" }).click();
  await expect(row.getByText("Off", { exact: true })).toBeVisible();

  const card = section
    .locator("section")
    .filter({ has: page.getByRole("heading", { name, exact: true }) });
  await card.getByRole("button", { name: "Check again" }).click();
  await expect(page.getByText("Tools checked")).toBeVisible();
  await card.getByRole("button", { name: "Remove" }).click();
  const confirm = page.getByRole("dialog", { name: `Remove ${name}?` });
  const release = await holdDeletes(page);
  await confirm.getByRole("button", { name: "Remove" }).click();
  await expect(confirm.getByRole("button", { name: "Remove" })).toHaveAttribute(
    "aria-busy",
    "true",
  );
  release();
  await expect(page.getByText("Server removed")).toBeVisible();
  await expect(page.getByRole("heading", { name: "MCP servers" })).toBeFocused();
  await expect(tools).toHaveCount(0);
});
