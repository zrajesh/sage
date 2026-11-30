import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { z } from "zod";

const BASE = "http://localhost:3201";
test.use({ baseURL: BASE });

async function signIn(page: Page) {
  const response = await page.request.post("/api/v1/auth/test-sign-in", {
    headers: { origin: BASE },
  });
  expect(response.status()).toBe(200);
}

test("the app is installable: manifest, icons and theme colour for both themes", async ({
  page,
}) => {
  await signIn(page);
  await page.goto("/");
  const href = await page.locator('link[rel="manifest"]').getAttribute("href");
  expect(href).not.toBeNull();
  const manifest: unknown = await (await page.request.get(href ?? "")).json();
  expect(manifest).toMatchObject({ name: "Sage", display: "standalone", start_url: "/" });
  const { icons } = z
    .object({ icons: z.array(z.object({ src: z.string(), purpose: z.string() })) })
    .parse(manifest);
  expect(icons.map(({ purpose }) => purpose)).toContain("maskable");
  for (const { src } of icons) expect((await page.request.get(src)).status()).toBe(200);
  await expect(page.locator('meta[name="theme-color"]')).toHaveCount(2);
});

test("the service worker caches the shell only and shows the offline page without a network", async ({
  page,
  context,
}) => {
  await signIn(page);
  await page.goto("/tasks");
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  // Load once more under the worker's control, so the shell assets go through it.
  await page.reload();
  await expect(page.getByRole("heading", { name: "Tasks", level: 1 })).toBeVisible();
  const cached = await page.evaluate(async () => {
    const urls: string[] = [];
    for (const key of await caches.keys()) {
      const cache = await caches.open(key);
      for (const request of await cache.keys()) urls.push(new URL(request.url).pathname);
    }
    return urls;
  });
  expect(cached).toContain("/offline.html");
  expect(cached.some((path) => path.startsWith("/_next/static/"))).toBe(true);
  const isShell = (path: string) =>
    path === "/offline.html" || path.startsWith("/_next/static/") || path.startsWith("/icons/");
  expect(cached.filter((path) => !isShell(path))).toEqual([]);

  await context.setOffline(true);
  await expect(
    page.getByText("You're offline. Changes will sync when you reconnect."),
  ).toBeVisible();
  await page.goto("/activity").catch(() => undefined);
  await expect(page.getByRole("heading", { name: "You're offline" })).toBeVisible();
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations).toEqual([]);
  await context.setOffline(false);
  await page.getByRole("link", { name: "Try again" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: /^Good (morning|afternoon|evening)/ }),
  ).toBeVisible();
  await expect(page.getByText("You're offline.")).toHaveCount(0);
});
