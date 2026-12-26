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

test("the chat list pages with Load more and keeps its rows when a load fails", async ({
  page,
}) => {
  const row = (n: number) => ({
    id: `00000000-0000-4000-8000-00000000000${n}`,
    title: `Synthetic paged chat ${n}`,
    preview: "synthetic",
    isArchived: false,
    isPinned: false,
    project: null,
    updatedAt: new Date(Date.UTC(2026, 0, 10 - n)).toISOString(),
  });
  let failing: "none" | "more" | "all" = "none";
  await page.route(/\/api\/v1\/conversations\?/u, async (route) => {
    const cursor = new URL(route.request().url()).searchParams.get("cursor");
    if (failing === "all" || (failing === "more" && cursor !== null)) {
      return route.fulfill({
        status: 503,
        headers: { "content-type": "application/json", "x-request-id": "req_e2e_list" },
        body: JSON.stringify({
          error: { code: "unavailable", message: "x", requestId: "req_e2e_list", details: {} },
        }),
      });
    }
    const body =
      cursor === null
        ? { items: [row(1), row(2)], nextCursor: "synthetic-next", pinned: [] }
        : { items: [row(3)], nextCursor: null, pinned: [] };
    return route.fulfill({ status: 200, json: body });
  });
  await signIn(page);
  await page.goto("/chat");
  await page.getByLabel("Search chats").fill("synthetic paging");
  const list = page.getByRole("region", { name: "Conversations" });
  await expect(list.getByText("Synthetic paged chat 2")).toBeVisible();
  failing = "more";
  await list.getByRole("button", { name: "Load more" }).click();
  await expect(list.getByText("Could not load more chats.")).toBeVisible();
  await expect(list.getByText("Synthetic paged chat 1")).toBeVisible();
  failing = "none";
  await list.getByRole("button", { name: "Retry" }).click();
  await expect(list.getByText("Synthetic paged chat 3")).toBeVisible();
  await expect(list.getByRole("button", { name: "Load more" })).toHaveCount(0);
  failing = "all";
  await page.getByLabel("Search chats").fill("synthetic paging again");
  await expect(list.getByText("Could not refresh chats.", { exact: false })).toBeVisible();
  await expect(list.getByText("Synthetic paged chat 3")).toBeVisible();
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations).toEqual([]);
});
