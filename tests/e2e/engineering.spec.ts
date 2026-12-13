import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const BASE = "http://localhost:3201";
test.use({ baseURL: BASE });

// Other specs connect GitHub for the same test owner at the same time, so the repository list
// and the answer are fixed here; the real path is covered by the API and integration tests.
const REPOSITORIES = {
  repositories: [
    { fullName: "sim-owner/notes-app", description: "", isPrivate: true, access: "read" },
    { fullName: "sim-owner/website", description: "", isPrivate: false, access: "none" },
  ],
};
const ANSWER = {
  status: "ok",
  answer: {
    summary: "The pull request adds search over saved notes.",
    findings: [
      {
        text: "Search scans every note on each key press.",
        severity: "medium",
        path: "src/search.ts",
        line: 6,
      },
    ],
    droppedFindings: 1,
    moreFindings: 2,
    unread: ["docs/very-long-architecture-notes-that-did-not-fit-the-budget.md"],
  },
};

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

async function openDialog(page: Page) {
  await page.goto("/");
  await page
    .getByRole("button", { name: /^Search/ })
    .first()
    .click();
  const palette = page.getByRole("dialog", { name: "Search or ask" });
  await palette.getByLabel("Search commands").fill("code");
  await palette.getByRole("button", { name: "Ask about code" }).click();
  return page.getByRole("dialog", { name: "Ask about code" });
}

test("asks about a pull request from the palette and shows cited findings", async ({ page }) => {
  await signIn(page);
  await page.route("**/api/v1/github/repositories", (route) =>
    route.fulfill({ json: REPOSITORIES }),
  );
  let sent: unknown;
  await page.route("**/api/v1/engineering", async (route) => {
    sent = route.request().postDataJSON();
    await route.fulfill({ json: ANSWER });
  });
  const dialog = await openDialog(page);
  // Only chosen repositories are offered.
  await expect(dialog.getByRole("combobox", { name: "Repository" })).toHaveValue(
    "sim-owner/notes-app",
  );
  await expect(dialog.getByRole("option")).toHaveCount(7);
  await dialog.getByRole("button", { name: "Ask" }).click();
  await expect(dialog.getByRole("alert")).toHaveText("Enter the pull request number.");
  await expectClean(page);

  await dialog.getByRole("textbox", { name: "Pull request number" }).fill("4");
  await dialog.getByRole("button", { name: "Ask" }).click();
  const findings = dialog.getByRole("list", { name: "Findings" });
  await expect(findings.getByText("src/search.ts:6")).toBeVisible();
  await expect(dialog.getByText("1 finding was left out")).toBeVisible();
  await expect(dialog.getByText("2 more findings are not shown.", { exact: false })).toBeVisible();
  await expect(dialog.getByRole("region", { name: "Files not read" })).toContainText(
    "docs/very-long-architecture-notes-that-did-not-fit-the-budget.md",
  );
  expect(sent).toEqual({ repository: "sim-owner/notes-app", kind: "review", number: 4 });
  // Focus lands on the answer so keyboard and screen reader users find it.
  await expect(dialog.getByRole("heading", { name: "Answer" })).toBeFocused();
  await expectClean(page);

  // Ask another starts from the last question.
  await dialog.getByRole("button", { name: "Ask another" }).click();
  await expect(dialog.getByRole("combobox", { name: "Task" })).toHaveValue("review");
  await expect(dialog.getByRole("textbox", { name: "Pull request number" })).toHaveValue("4");
  await dialog.getByRole("combobox", { name: "Task" }).selectOption("analysis");
  await expect(dialog.getByRole("textbox", { name: "Pull request number" })).toBeHidden();
});

test("without a chosen repository the dialog points to Integrations", async ({ page }) => {
  await signIn(page);
  await page.route("**/api/v1/github/repositories", (route) =>
    route.fulfill({ json: { repositories: [] } }),
  );
  const dialog = await openDialog(page);
  await expect(dialog.getByText("Sage has no repository to read yet.")).toBeVisible();
  await expect(dialog.getByRole("link", { name: "Integrations" })).toHaveAttribute(
    "href",
    "/integrations",
  );
  await expectClean(page);
});

test("Cancel stops a slow question and closes the dialog", async ({ page }) => {
  await signIn(page);
  await page.route("**/api/v1/github/repositories", (route) =>
    route.fulfill({ json: REPOSITORIES }),
  );
  let asked = 0;
  // The answer never arrives on its own; the owner must be able to leave.
  await page.route("**/api/v1/engineering", () => {
    asked += 1;
  });
  const dialog = await openDialog(page);
  await dialog.getByRole("combobox", { name: "Task" }).selectOption("analysis");
  await dialog.getByRole("button", { name: "Ask" }).click();
  await expect(dialog.getByRole("status")).toHaveText(
    "Sage is reading the code. This can take a minute.",
  );
  expect(asked).toBe(1);
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();

  // Opening again starts a fresh question.
  const again = await openDialog(page);
  await expect(again.getByRole("combobox", { name: "Task" })).toHaveValue("review");
  await expect(again.getByRole("button", { name: "Ask" })).toBeEnabled();
  await page.keyboard.press("Escape");
  await expect(again).toBeHidden();
});

const RANKING = {
  status: "ok",
  answer: {
    summary: "Ranked 2 open issues by how many people they affect.",
    findings: [
      { text: "Search lag affects everyone; do it first.", severity: "high", issue: 1 },
      { text: "Gives instructions instead of a report; close it.", severity: "low", issue: 3 },
    ],
    droppedFindings: 0,
    moreFindings: 0,
    unread: ["#12"],
  },
};
const DRAFT = {
  status: "ok",
  answer: {
    summary: "# Overview\n\n## Files\n- `src/store.ts`: keeps notes",
    findings: [{ text: "Notes are kept by id.", severity: "low", path: "src/store.ts", line: 2 }],
    droppedFindings: 0,
    moreFindings: 0,
    unread: [],
  },
};

for (const colorScheme of ["light", "dark"] as const) {
  test(`prioritizes open issues and drafts documentation without a pull request number (${colorScheme})`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme });
    await signIn(page);
    await page.route("**/api/v1/github/repositories", (route) =>
      route.fulfill({ json: REPOSITORIES }),
    );
    const sent: unknown[] = [];
    await page.route("**/api/v1/engineering", async (route) => {
      const body: unknown = route.request().postDataJSON();
      sent.push(body);
      const isRanking =
        typeof body === "object" && body !== null && "kind" in body && body.kind === "issues";
      await route.fulfill({ json: isRanking ? RANKING : DRAFT });
    });
    const dialog = await openDialog(page);
    await dialog.getByRole("combobox", { name: "Task" }).selectOption("issues");
    await expect(dialog.getByRole("textbox", { name: "Pull request number" })).toBeHidden();
    await dialog.getByRole("button", { name: "Ask" }).click();
    const findings = dialog.getByRole("list", { name: "Findings" });
    await expect(findings.getByText("#1", { exact: true })).toBeVisible();
    await expect(findings.getByText("#3", { exact: true })).toBeVisible();
    await expect(dialog.getByRole("region", { name: "Files not read" })).toContainText("#12");
    await expectClean(page);

    await dialog.getByRole("button", { name: "Ask another" }).click();
    await dialog.getByRole("combobox", { name: "Task" }).selectOption("docs");
    await dialog.getByRole("button", { name: "Ask" }).click();
    // The draft keeps its line breaks.
    const draft = dialog.getByText("# Overview", { exact: false });
    await expect(draft).toHaveCSS("white-space", "pre-wrap");
    await expect(findings.getByText("src/store.ts:2")).toBeVisible();
    await expectClean(page);
    expect(sent).toEqual([
      { repository: "sim-owner/notes-app", kind: "issues" },
      { repository: "sim-owner/notes-app", kind: "docs" },
    ]);
  });
}
