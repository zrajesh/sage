import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const BASE = "http://localhost:3201";
test.use({ baseURL: BASE });

async function signIn(page: Page) {
  const response = await page.request.post("/api/v1/auth/test-sign-in", {
    headers: { origin: BASE },
  });
  expect(response.status()).toBe(200);
}

async function expectClean(page: Page) {
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations).toEqual([]);
  const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(scrollWidth).toBeLessThanOrEqual(page.viewportSize()?.width ?? 0);
}

const unique = () => `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

test("research starts from the palette with an estimate and shows its progress", async ({
  page,
}) => {
  await signIn(page);
  await page.goto("/");
  await page
    .getByRole("button", { name: /^Search/ })
    .first()
    .click();
  const palette = page.getByRole("dialog", { name: "Search or ask" });
  await palette.getByLabel("Search commands").fill("research");
  await palette.getByRole("button", { name: "Start research" }).click();

  const dialog = page.getByRole("dialog", { name: "Start research" });
  await expect(dialog.getByText(/About [\d,]+ tokens · \d+ search credits/)).toBeVisible();
  await dialog.getByRole("radio", { name: "Quick" }).click();
  await expect(dialog.getByText(/About [\d,]+ tokens/)).toBeVisible();
  await expectClean(page);

  // A topic that says nothing is refused before anything starts.
  await dialog.getByRole("button", { name: "Start research" }).click();
  await expect(dialog.getByRole("alert")).toHaveText("Describe the topic in a few words.");

  const topic = `Release cadence ${unique()}`;
  await dialog.getByRole("textbox", { name: "Topic" }).fill(topic);
  await dialog.getByRole("button", { name: "Start research" }).click();
  await expect(dialog).toBeHidden();
  await page.getByRole("button", { name: "View progress" }).click();
  await expect(page).toHaveURL(/\/knowledge(\/research)?\/[0-9a-f-]{36}$/);
  // The run may finish on the simulators before the page loads; then the report opens instead.
  await expect(page.getByRole("heading", { level: 1 })).toContainText(topic);
  if (page.url().includes("/research/")) {
    await expect(page.getByRole("list", { name: "Steps" })).toBeVisible();
  }
  // After a client navigation the title can lag the heading for a moment; scan once it is set.
  await expect(page).toHaveTitle(/\S/u);
  await expectClean(page);
});

test("an empty chat offers Research… which opens the start dialog", async ({ page }) => {
  await signIn(page);
  await page.goto("/chat");
  await page.getByRole("button", { name: "New chat" }).first().click();
  await expect(page).toHaveURL(/\/chat\/[0-9a-f-]{36}$/);
  await page.getByRole("button", { name: "Research…" }).click();
  const dialog = page.getByRole("dialog", { name: "Start research" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();
});

test("weekly monitoring makes a research automation that shows its topic", async ({ page }) => {
  await signIn(page);
  await page.goto("/");
  await page
    .getByRole("button", { name: /^Search/ })
    .first()
    .click();
  const palette = page.getByRole("dialog", { name: "Search or ask" });
  await palette.getByLabel("Search commands").fill("research");
  await palette.getByRole("button", { name: "Start research" }).click();

  const dialog = page.getByRole("dialog", { name: "Start research" });
  const topic = `Battery recycling ${unique()}`;
  await dialog.getByRole("textbox", { name: "Topic" }).fill(topic);
  await dialog.getByRole("radio", { name: "Quick" }).click();
  await dialog.getByRole("checkbox", { name: "Check this topic again every week" }).check();
  await dialog.getByRole("button", { name: "Start research" }).click();
  await expect(dialog).toBeHidden();
  await expect(
    page.getByText("Sage checks this topic again every week.", { exact: false }),
  ).toBeVisible();

  await page.goto("/automations");
  await page.getByRole("link", { name: `Watch: ${topic}` }).click();
  await expect(page).toHaveURL(/\/automations\/[0-9a-f-]{36}$/);
  await expect(page.getByText("Research a topic")).toBeVisible();
  await expect(page.getByText(topic, { exact: true })).toBeVisible();
  // The summary shows a research run's tokens per run (a side card, or a collapsed bar on phones).
  await expect(page.getByText(/About [\d,]+ tokens/).first()).toBeAttached();
  await expectClean(page);
});

test("the research dialog opens with a fresh form each time (F11)", async ({ page }) => {
  await signIn(page);
  await page.goto("/");
  const openDialog = async () => {
    await page
      .getByRole("button", { name: /^Search/ })
      .first()
      .click();
    const palette = page.getByRole("dialog", { name: "Search or ask" });
    await palette.getByLabel("Search commands").fill("research");
    await palette.getByRole("button", { name: "Start research" }).click();
    return page.getByRole("dialog", { name: "Start research" });
  };
  const first = await openDialog();
  const weekly = first.getByRole("checkbox", { name: "Check this topic again every week" });
  await first.getByRole("textbox", { name: "Topic" }).fill("Something left behind");
  await weekly.check();
  await first.getByRole("button", { name: "Cancel" }).click();
  await expect(first).toBeHidden();

  const second = await openDialog();
  await expect(second.getByRole("textbox", { name: "Topic" })).toHaveValue("");
  await expect(
    second.getByRole("checkbox", { name: "Check this topic again every week" }),
  ).not.toBeChecked();
});

test("a running research shows its elapsed time, which stops once it ends (WF-2)", async ({
  page,
}) => {
  await signIn(page);
  const id = "0b8e7a52-3c1d-4f6e-9a2b-1c3d5e7f9a0c";
  let status = "running";
  const createdAt = new Date(Date.now() - 3_780_000).toISOString();
  await page.route(`**/api/v1/research/${id}`, (route) =>
    route.fulfill({
      json: {
        ...{ id, topic: "Tide tables", depth: "quick", status, step: "search" },
        ...{ questions: [], sourcesFound: 2, estimatedTokens: 1000, resumeAt: null },
        ...{ failureCode: null, documentId: null, monitorWeekly: false },
        ...{ createdAt, finishedAt: status === "running" ? null : new Date().toISOString() },
        report: null,
      },
    }),
  );
  await page.goto(`/knowledge/research/${id}`);
  await expect(page.getByText("Elapsed 1 h 3 min")).toBeVisible();
  await expectClean(page);
  status = "cancelled";
  // The page asks again by itself every 3 s while the run is going.
  await expect(page.getByText("This research was cancelled.")).toBeVisible({ timeout: 8000 });
  await expect(page.getByText(/^Elapsed/)).toHaveCount(0);
});

test("a failed research says why in plain words (F9)", async ({ page }) => {
  await signIn(page);
  const id = "0b8e7a52-3c1d-4f6e-9a2b-1c3d5e7f9a0b";
  await page.route(`**/api/v1/research/${id}`, (route) =>
    route.fulfill({
      json: {
        ...{ id, topic: "Tide tables", depth: "quick", status: "failed", step: "failed" },
        ...{ questions: [], sourcesFound: 0, estimatedTokens: 1000, resumeAt: null },
        ...{ failureCode: "no_sources", documentId: null, monitorWeekly: false },
        ...{ createdAt: "2026-12-06T09:00:00.000Z", finishedAt: "2026-12-06T09:01:00.000Z" },
        report: null,
      },
    }),
  );
  await page.goto(`/knowledge/research/${id}`);
  await expect(
    page.getByText(
      "This research stopped before it finished. No source could be found or read for this topic.",
    ),
  ).toBeVisible();
  await expect(page.getByText("no_sources")).toHaveCount(0);
  await expectClean(page);
});
