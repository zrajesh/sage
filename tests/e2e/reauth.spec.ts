import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import * as z from "zod/mini";
import { ageSession } from "../helpers/age-session";

const BASE = "http://localhost:3201";
test.use({ baseURL: BASE });

/** Signs in and moves this session's sign-in 20 minutes back, past the 15-minute rule. */
async function signInLongAgo(page: Page) {
  const response = await page.request.post("/api/v1/auth/test-sign-in", {
    headers: { origin: BASE },
  });
  expect(response.status()).toBe(200);
  const cookies = await page.context().cookies(BASE);
  const token = cookies.find(({ name }) => name === "sage_session")?.value;
  if (token === undefined) throw new Error("no session cookie");
  await ageSession(token, 20);
}

const SERVER = "00000000-0000-7000-8000-000000000001";
/** Every permission and key change (security 6; ADR-137). The rule runs before the body is read. */
const CHANGES = [
  ["PUT", "/api/v1/settings/chat-tools/tasks.create"],
  ["PUT", "/api/v1/settings/tools/code.run"],
  ["PUT", "/api/v1/settings/browser"],
  ["PATCH", "/api/v1/profile"],
  ["PUT", "/api/v1/github/repositories"],
  ["PUT", "/api/v1/integrations/google/tools/email.send"],
  ["DELETE", "/api/v1/integrations/google"],
  ["POST", "/api/v1/integrations/mcp/servers"],
  ["DELETE", `/api/v1/integrations/mcp/servers/${SERVER}`],
  ["PUT", `/api/v1/integrations/mcp/servers/${SERVER}/tools/search`],
] as const;

const errorCode = z.object({ error: z.object({ code: z.string() }) });

test("permission and key changes need a sign-in from the last 15 minutes", async ({ page }) => {
  await signInLongAgo(page);
  for (const [method, url] of CHANGES) {
    const response = await page.request.fetch(url, {
      method,
      headers: { origin: BASE, "content-type": "application/json" },
      data: {},
    });
    expect(response.status(), `${method} ${url}`).toBe(403);
    expect(errorCode.parse(await response.json()).error.code).toBe("reauth_required");
  }
  // Reading is not a change: the same session still sees its settings.
  expect((await page.request.get("/api/v1/settings/chat-tools")).status()).toBe(200);
  // Connecting is a page navigation, so it goes to sign-in and comes back to Integrations.
  const connect = await page.request.get("/api/v1/integrations/google/connect", {
    maxRedirects: 0,
  });
  expect(connect.status()).toBe(303);
  expect(connect.headers()).toMatchObject({
    location: `${BASE}/api/v1/auth/github/start?return=integrations`,
  });
});

test("an old sign-in changing a permission is asked to sign in again and comes back", async ({
  page,
}) => {
  await signInLongAgo(page);
  await page.goto("/settings");
  const card = page
    .locator("section")
    .filter({ has: page.getByRole("heading", { name: "Chat tools" }) });
  const group = card.getByRole("radiogroup", { name: "Permission for Create tasks you ask for" });
  const before = (await group.getByRole("radio", { checked: true }).textContent()) ?? "";
  // Another mode than the saved one, so clicking it tries to save.
  const other = group.getByRole("radio", { checked: false }).first();
  const otherName = (await other.textContent()) ?? "";
  await other.click();
  const dialog = page.getByRole("dialog", { name: "Sign in again" });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("Nothing was changed.");
  // The dialog explains the refusal; no generic failure toast with a Retry that would fail again.
  await expect(page.getByText("Could not save.")).toHaveCount(0);
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations).toEqual([]);
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();
  await page.reload();
  await expect(group.getByRole("radio", { checked: true })).toHaveText(before);

  await group.getByRole("radio", { name: otherName }).click();
  await dialog.getByRole("button", { name: "Sign in again" }).click();
  await page.waitForURL(`${BASE}/settings`);
  await expect(page.getByRole("heading", { name: "Chat tools" })).toBeVisible();
  // The new sign-in is recent: saving the current mode again (no change for other specs) works.
  const { tools } = z
    .object({ tools: z.array(z.object({ id: z.string(), mode: z.string() })) })
    .parse(await (await page.request.get("/api/v1/settings/chat-tools")).json());
  const mode = tools.find(({ id }) => id === "tasks.create")?.mode;
  const save = await page.request.put("/api/v1/settings/chat-tools/tasks.create", {
    headers: { origin: BASE },
    data: { mode },
  });
  expect(save.status()).toBe(200);
});
