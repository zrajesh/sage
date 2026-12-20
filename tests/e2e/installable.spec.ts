import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import * as z from "zod/mini";

const BASE = "http://localhost:3201";
// This spec checks the service worker itself, which the config blocks for every other spec.
test.use({ baseURL: BASE, serviceWorkers: "allow" });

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

/**
 * Headless Chromium has no push service, so the browser's subscribe call is replaced by one that
 * returns a synthetic subscription and the permission prompt is simulated; everything after it
 * (server, settings, worker, the shown notification) is real.
 */
async function fakePushService(page: Page) {
  await page.addInitScript(() => {
    const endpoint = `https://push.example.test/send/${crypto.randomUUID()}`;
    let current: object | null = null;
    const fake = {
      endpoint,
      toJSON: () => ({ endpoint, keys: { p256dh: "BSyntheticKey", auth: "SyntheticAuth" } }),
      unsubscribe: () => {
        current = null;
        return Promise.resolve(true);
      },
    };
    // Headless Chromium answers "denied" without asking; this stands in for the real prompt and
    // counts how often it was shown.
    let permission: NotificationPermission = "default";
    Object.assign(window, { permissionPrompts: 0 });
    Object.defineProperty(Notification, "permission", { get: () => permission });
    Notification.requestPermission = () => {
      Object.assign(window, { permissionPrompts: 1 });
      permission = "granted";
      return Promise.resolve(permission);
    };
    Object.assign(PushManager.prototype, {
      subscribe: () => {
        current = fake;
        return Promise.resolve(fake);
      },
      getSubscription: () => Promise.resolve(current),
    });
  });
}

test("push is turned on for this device only from Turn on, and a pushed message shows its title", async ({
  page,
  context,
}) => {
  await fakePushService(page);
  await signIn(page);
  await page.goto("/notifications/rules");
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  const card = page
    .locator("section")
    .filter({ has: page.getByRole("heading", { name: "Get notified on this device" }) });
  await expect(card.getByRole("button", { name: "Turn on" })).toBeVisible();
  // Never asked on page load.
  const prompts = () => page.evaluate(() => Reflect.get(window, "permissionPrompts") as unknown);
  expect(await prompts()).toBe(0);
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations).toEqual([]);

  await context.grantPermissions(["notifications"], { origin: BASE });
  await card.getByRole("button", { name: "Turn on" }).click();
  expect(await prompts()).toBe(1);
  await expect(card.getByText("This device gets push notifications.")).toBeVisible();
  await expect(page.getByText(/Push goes to \d+ devices?\./)).toBeVisible();

  // Headless Chromium keeps no list of shown notifications, so the worker's call is recorded.
  const [worker] = context.serviceWorkers();
  if (worker === undefined) throw new Error("no service worker");
  await worker.evaluate(() => {
    const shown: unknown[] = [];
    Object.assign(self, { shownNotifications: shown });
    const record = (...args: unknown[]) => {
      shown.push(args);
      return Promise.resolve();
    };
    // In the worker, `self.registration` is the worker's own registration.
    Object.assign(ServiceWorkerRegistration.prototype, { showNotification: record });
  });
  const client = await context.newCDPSession(page);
  const registered = new Promise<string>((resolve) => {
    client.on("ServiceWorker.workerRegistrationUpdated", ({ registrations }) => {
      const [first] = registrations;
      if (first !== undefined) resolve(first.registrationId);
    });
  });
  await client.send("ServiceWorker.enable");
  const registrationId = await registered;
  const push = async (message: unknown) => {
    const data = JSON.stringify(message);
    await client.send("ServiceWorker.deliverPushMessage", { origin: BASE, registrationId, data });
  };
  await push({ title: "Synthetic plan paused", url: "/automations" });
  // A link off the app is never opened from a notification.
  await push({ title: "Synthetic hostile link", url: "//evil.example/steal" });
  await expect
    .poll(() => worker.evaluate(() => Reflect.get(self, "shownNotifications") as unknown))
    .toEqual([
      ["Synthetic plan paused", { icon: "/icons/icon-192.png", data: { url: "/automations" } }],
      ["Synthetic hostile link", { icon: "/icons/icon-192.png", data: { url: "/notifications" } }],
    ]);

  await card.getByRole("button", { name: "Turn off" }).click();
  await expect(card.getByRole("button", { name: "Turn on" })).toBeVisible();
});
