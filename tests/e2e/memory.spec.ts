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

test("a memory can be added, is listed as stated by the owner, and can be deleted", async ({
  page,
}) => {
  const fact = `I prefer short answers ${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  await signIn(page);
  await page.goto("/memory");
  await page.getByLabel("Add a memory").fill(fact);
  await page.getByRole("button", { name: "Add memory" }).click();
  const list = page.getByRole("list", { name: "Memories" });
  const row = list.getByRole("listitem").filter({ hasText: fact });
  await expect(row).toBeVisible();
  await expect(row.getByText("You said this")).toBeVisible();
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations).toEqual([]);
  await row.getByRole("button", { name: /Delete memory/ }).click();
  await page.getByRole("button", { name: "Delete memory", exact: true }).click();
  await expect(row).toHaveCount(0);
});

test("a memory keeps its validity dates and adding the same words again keeps one copy", async ({
  page,
}) => {
  const tag = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const fact = `Is training for a marathon ${tag}`;
  const lastDay = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);
  await signIn(page);
  await page.goto("/memory");
  const list = page.getByRole("list", { name: "Memories" });

  // Dates out of order are refused before anything is sent.
  await page.getByLabel("Add a memory").fill(fact);
  await page.getByLabel("Use from").fill(lastDay);
  await page.getByLabel("Use until").fill("2026-01-01");
  await expect(page.getByText("The last day must not be before the first day.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Add memory" })).toBeDisabled();
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations).toEqual([]);

  await page.getByLabel("Use from").fill("");
  await page.getByLabel("Use until").fill(lastDay);
  await page.getByRole("button", { name: "Add memory" }).click();
  const row = list.getByRole("listitem").filter({ hasText: tag });
  await expect(row).toHaveCount(1);
  await expect(page.getByLabel("Use until")).toHaveValue("");

  await page.getByLabel("Add a memory").fill(`  ${fact.toUpperCase()} `);
  await page.getByRole("button", { name: "Add memory" }).click();
  await expect(page.getByText("You already have this memory")).toBeVisible();
  await expect(row).toHaveCount(1);

  await row.getByRole("button").first().click();
  const sheet = page.getByRole("dialog", { name: "Memory" });
  await expect(sheet.getByText(/^Valid until /)).toBeVisible();
});

test("memories need a signed-in owner", async ({ request }) => {
  expect((await request.get("/api/v1/memories")).status()).toBe(401);
});

test("the explorer filters by type, searches, and a correction keeps the old version in history", async ({
  page,
}) => {
  const tag = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const original = `Lives in Oslo ${tag}`;
  await signIn(page);
  await page.goto("/memory");
  await page.getByLabel("Add a memory").fill(original);
  await page.getByRole("button", { name: "Add memory" }).click();
  const list = page.getByRole("list", { name: "Memories" });
  await expect(list.getByText(original)).toBeVisible();

  await page.getByRole("tab", { name: "Procedural" }).click();
  await expect(list.getByText(original)).toHaveCount(0);
  await page.getByRole("tab", { name: "All" }).click();
  await page.getByLabel("Search memories").fill(`oslo ${tag}`);
  await expect(list.getByText(original)).toBeVisible();

  await list.getByRole("listitem").filter({ hasText: tag }).getByRole("button").first().click();
  const sheet = page.getByRole("dialog", { name: "Memory" });
  await expect(sheet.getByText("Version 1")).toBeVisible();
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations).toEqual([]);
  await sheet.getByLabel("Memory", { exact: true }).fill(`Lives in Bergen ${tag}`);
  await sheet.getByRole("button", { name: "Save changes" }).click();
  await expect(sheet).toBeHidden();
  await page.getByLabel("Search memories").fill(tag);
  await expect(list.getByText(`Lives in Bergen ${tag}`)).toBeVisible();
  await expect(list.getByText(original)).toHaveCount(0);

  await list.getByRole("listitem").filter({ hasText: tag }).getByRole("button").first().click();
  await expect(sheet.getByText("Version 1")).toBeVisible();
  await expect(sheet.getByText("superseded")).toBeVisible();
  // Both versions' sources are listed: typed by the owner, then corrected by the owner.
  const sources = sheet.getByRole("region", { name: "Sources" });
  await expect(sources.getByText(/Added by you/)).toBeVisible();
  await expect(sources.getByText(/Your correction/)).toBeVisible();
  await sheet.getByRole("button", { name: "Mark expired" }).click();
  await expect(list.getByText(`Lives in Bergen ${tag}`)).toHaveCount(0);
});

test("source and status filters narrow the list, inline on wide screens and in a sheet on phones", async ({
  page,
  isMobile,
}) => {
  const tag = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const kept = `Runs on Thursdays ${tag}`;
  const old = `Swims on Mondays ${tag}`;
  await signIn(page);
  await page.goto("/memory");
  const list = page.getByRole("list", { name: "Memories" });
  for (const content of [kept, old]) {
    await page.getByLabel("Add a memory").fill(content);
    await page.getByRole("button", { name: "Add memory" }).click();
    await expect(list.getByText(content)).toBeVisible();
  }
  await page.getByLabel("Search memories").fill(tag);
  await expect(list.getByRole("listitem")).toHaveCount(2);
  await list.getByRole("listitem").filter({ hasText: old }).getByRole("button").first().click();
  await page
    .getByRole("dialog", { name: "Memory" })
    .getByRole("button", { name: "Mark expired" })
    .click();
  await expect(list.getByText(old)).toHaveCount(0);

  const choose = async (filters: { source?: string; status?: string }) => {
    const { source, status } = filters;
    let scope = page.getByRole("group", { name: "Filters" });
    if (isMobile) {
      await page.getByRole("button", { name: /^Filters/ }).click();
      scope = page.getByRole("dialog", { name: "Filter memories" });
      await expect(scope).toBeVisible();
    }
    if (source !== undefined) await scope.getByLabel("Source").selectOption({ label: source });
    if (status !== undefined) await scope.getByLabel("Status").selectOption({ label: status });
    if (isMobile) {
      const { violations } = await new AxeBuilder({ page }).analyze();
      expect(violations).toEqual([]);
      await scope.getByRole("button", { name: "Show memories" }).click();
      await expect(scope).toBeHidden();
    }
  };

  await choose({ status: "Expired" });
  await expect(list.getByText(old)).toBeVisible();
  await expect(list.getByText(kept)).toHaveCount(0);
  if (isMobile) await expect(page.getByRole("button", { name: "Filters (1)" })).toBeVisible();

  await choose({ status: "In use", source: "Sage inferred this" });
  await expect(page.getByText("No memories match these filters")).toBeVisible();
  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(page.getByLabel("Search memories")).toHaveValue("");
  await page.getByLabel("Search memories").fill(tag);
  await expect(list.getByText(kept)).toBeVisible();
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations).toEqual([]);
});

test("the project filter asks only for that project's memories, inline or in the phone sheet", async ({
  page,
  isMobile,
}) => {
  await signIn(page);
  const name = `Memory filter project ${String(Date.now())}`;
  const created = await page.request.post("/api/v1/projects", {
    headers: { origin: BASE, "idempotency-key": crypto.randomUUID() },
    data: { name },
  });
  expect(created.status()).toBe(201);
  const { id } = z.object({ id: z.uuid() }).parse(await created.json());
  const asked: string[] = [];
  page.on("request", (request) => {
    const { pathname, searchParams } = new URL(request.url());
    if (pathname === "/api/v1/memories") asked.push(searchParams.get("project") ?? "");
  });
  await page.goto("/memory");
  let scope = page.getByRole("group", { name: "Filters" });
  if (isMobile) {
    await page.getByRole("button", { name: /^Filters/ }).click();
    scope = page.getByRole("dialog", { name: "Filter memories" });
  }
  const project = scope.getByLabel("Project");
  await expect(project.getByRole("option", { name })).toHaveCount(1);
  await project.selectOption({ label: name });
  if (isMobile) await scope.getByRole("button", { name: "Show memories" }).click();
  await expect.poll(() => asked.at(-1)).toBe(id);
  // A new project has no memories yet.
  await expect(page.getByText("No memories match these filters")).toBeVisible();
  if (isMobile) await expect(page.getByRole("button", { name: "Filters (1)" })).toBeVisible();
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations).toEqual([]);
  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect.poll(() => asked.at(-1)).toBe("");
});
