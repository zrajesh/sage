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

const TASK_TOOL = {
  id: "tasks.create",
  label: "Create tasks you ask for",
  risk: "internal_write",
  canAllow: true,
} as const;

/**
 * Every spec shares one test owner, and chat specs create tasks, so the screen test answers the
 * reads and saves itself (the real endpoint and its effect on chat have integration tests).
 */
test("the owner sets creating tasks from chat to ask every time (ADR-130)", async ({ page }) => {
  await signIn(page);
  let mode = "allow";
  await page.route("**/api/v1/settings/chat-tools", async (route) => {
    await route.fulfill({ json: { tools: [{ ...TASK_TOOL, mode }] } });
  });
  const saves: string[] = [];
  await page.route("**/api/v1/settings/chat-tools/*", async (route) => {
    const request = route.request();
    const toolId = decodeURIComponent(request.url().split("/").pop() ?? "");
    ({ mode } = z.object({ mode: z.string() }).parse(request.postDataJSON()));
    saves.push(`${toolId}=${mode}`);
    await route.fulfill({ json: { tool: { ...TASK_TOOL, mode } } });
  });
  await page.goto("/settings");
  const card = page
    .locator("section")
    .filter({ has: page.getByRole("heading", { name: "Chat tools" }) });
  const list = card.getByRole("list", { name: "Chat tools" });
  await expect(list.getByRole("listitem")).toHaveCount(1);
  const group = list.getByRole("radiogroup", { name: "Permission for Create tasks you ask for" });
  await expect(group.getByRole("radio", { name: "Automatic" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await group.getByRole("radio", { name: "Ask every time" }).click();
  await expect(group.getByRole("radio", { name: "Ask every time" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  expect(saves).toEqual(["tasks.create=ask"]);
  const results = await new AxeBuilder({ page }).include("main").analyze();
  expect(results.violations).toEqual([]);
});

test("the chat tools API lists the task tool and refuses tools it does not hold", async ({
  page,
}) => {
  await signIn(page);
  const listed = await page.request.get("/api/v1/settings/chat-tools");
  const body = z
    .object({ tools: z.array(z.object({ id: z.string(), canAllow: z.boolean() })) })
    .parse(await listed.json());
  expect(body.tools.map(({ id, canAllow }) => [id, canAllow])).toEqual([["tasks.create", true]]);
  const other = await page.request.put("/api/v1/settings/chat-tools/sandbox.run_code", {
    headers: { origin: BASE },
    data: { mode: "off" },
  });
  expect(other.status()).toBe(404);
  const foreign = await page.request.put("/api/v1/settings/chat-tools/tasks.create", {
    headers: { origin: "https://elsewhere.example" },
    data: { mode: "off" },
  });
  expect(foreign.status()).toBe(403);
  const visitor = await page.context().browser()?.newContext({ baseURL: BASE });
  const anonymous = await visitor?.request.get("/api/v1/settings/chat-tools");
  expect(anonymous?.status()).toBe(401);
  await visitor?.close();
});
