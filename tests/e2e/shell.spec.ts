import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";

const BASE = "http://localhost:3201";
test.use({ baseURL: BASE });

async function signIn(page: Page) {
  const response = await page.request.post("/api/v1/auth/test-sign-in", {
    headers: { origin: BASE },
  });
  expect(response.status()).toBe(200);
}

for (const colorScheme of ["light", "dark"] as const) {
  test(`home inside the shell is accessible in ${colorScheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    await signIn(page);
    await page.goto("/");
    await expect(
      page.getByRole("heading", { name: /^Good (morning|afternoon|evening)/, level: 1 }),
    ).toBeVisible();
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(violations).toEqual([]);
  });
}

test("navigation adapts: sidebar on wide screens, bottom bar on phones", async ({ page }) => {
  await signIn(page);
  await page.goto("/");
  const wide = (page.viewportSize()?.width ?? 0) >= 640;
  await expect(page.getByRole("navigation", { name: "Primary" })).toBeVisible({ visible: wide });
  await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible({ visible: !wide });
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
  );
  expect(overflow).toBe(false);
});

test("the command palette navigates and the page title follows", async ({ page }) => {
  await signIn(page);
  await page.goto("/");
  await page
    .getByRole("button", { name: /^Search/ })
    .first()
    .click();
  const palette = page.getByRole("dialog", { name: "Search or ask" });
  await palette.getByLabel("Search commands").fill("tasks");
  await palette.getByRole("button", { name: "Go to Tasks" }).click();
  await expect(page).toHaveURL(`${BASE}/tasks`);
  await expect(page.getByRole("heading", { name: "Tasks", level: 1 })).toBeVisible();
});

test("the breadcrumb names the page and links back to its section", async ({ page, isMobile }) => {
  await signIn(page);
  await page.goto("/memory/review");
  const crumbs = page.getByRole("navigation", { name: "Breadcrumb" });
  if (isMobile) {
    // Phones show the section's title alone (design 03 section 4).
    await expect(crumbs).toBeHidden();
    const title = page.getByRole("banner").getByText("Memory", { exact: true });
    await expect(title.filter({ visible: true })).toHaveCount(1);
    return;
  }
  await expect(crumbs.getByRole("listitem")).toHaveCount(2);
  await expect(crumbs.locator('[aria-current="page"]')).toHaveText("Review");
  const { violations } = await new AxeBuilder({ page }).include("header").analyze();
  expect(violations).toEqual([]);
  await crumbs.getByRole("link", { name: "Memory" }).click();
  await expect(page).toHaveURL(`${BASE}/memory`);
  await expect(crumbs.getByRole("listitem")).toHaveCount(1);
  await expect(crumbs.locator('[aria-current="page"]')).toHaveText("Memory");
});

test("unknown sections are not found", async ({ page }) => {
  await signIn(page);
  expect((await page.goto("/nope"))?.status()).toBe(404);
});

test("quick capture opens from the top bar and saves a note", async ({ page, isMobile }) => {
  test.skip(isMobile, "phones capture on the full-screen page (capture.spec)");
  await signIn(page);
  await page.goto("/");
  await page.waitForLoadState("networkidle");
  await page
    .getByRole("button", { name: /^Capture$/ })
    .first()
    .click();
  const dialog = page.getByRole("dialog", { name: "Quick capture" });
  await dialog.getByRole("textbox", { name: "Capture" }).fill(`synthetic note ${Date.now()}`);
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Note saved")).toBeVisible();
  await expect(dialog).toBeHidden();
});

test("keyboard shortcuts open help and go-to navigation works", async ({ page, isMobile }) => {
  test.skip(isMobile, "keyboard shortcuts are a desktop feature");
  await signIn(page);
  await page.goto("/");
  await page.waitForLoadState("networkidle"); // listeners attach on hydration
  await page.keyboard.press("?");
  await expect(page.getByRole("dialog", { name: "Keyboard shortcuts" })).toBeVisible();
  await page.keyboard.press("Escape");
  await page.keyboard.press("g");
  await page.keyboard.press("m");
  await expect(page).toHaveURL(`${BASE}/memory`);
});

async function expectOnScreen(page: Page, element: Locator) {
  const { x, y, width, height } = (await element.boundingBox()) ?? {
    x: -1,
    y: -1,
    width: 0,
    height: 0,
  };
  const { width: viewWidth, height: viewHeight } = page.viewportSize() ?? { width: 0, height: 0 };
  expect(x).toBeGreaterThanOrEqual(0);
  expect(y).toBeGreaterThanOrEqual(0);
  expect(x + width).toBeLessThanOrEqual(viewWidth);
  expect(y + height).toBeLessThanOrEqual(viewHeight);
}

async function openAccountMenu(page: Page) {
  await page.getByRole("button", { name: /^Account/ }).click();
  return page.getByRole("menu", { name: /^Account/ });
}

test("the theme can be switched and is remembered", async ({ page }) => {
  await signIn(page);
  await page.goto("/");
  const menu = await openAccountMenu(page);
  await menu.getByRole("menuitem", { name: "Theme: system" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
});

for (const path of ["/", "/sign-in"]) {
  test(`the stored theme is set before the first paint on ${path}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: "light" });
    await page.addInitScript(() => {
      window.localStorage.setItem("sage-theme", "dark");
      // Record the theme the moment the body starts, before anything can paint or hydrate.
      const observer = new MutationObserver(() => {
        if (document.querySelector("body") === null) return;
        document.documentElement.setAttribute(
          "data-theme-at-body",
          document.documentElement.dataset.theme ?? "none",
        );
        observer.disconnect();
      });
      observer.observe(document, { childList: true, subtree: true });
    });
    if (path === "/") await signIn(page);
    await page.goto(path);
    await expect(page.locator("html")).toHaveAttribute("data-theme-at-body", "dark");
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  });
}

test("the account menu opens from the avatar, stays on screen and works by keyboard", async ({
  page,
  isMobile,
}) => {
  await signIn(page);
  await page.goto("/");
  await page.waitForLoadState("networkidle");
  const trigger = page.getByRole("button", { name: /^Account/ });
  await expect(trigger).toHaveAttribute("aria-haspopup", "menu");
  const menu = await openAccountMenu(page);
  await expect(menu.getByRole("menuitem", { name: /^Theme:/ })).toBeFocused();
  await expect(menu.getByRole("menuitem", { name: "Sign out" })).toBeVisible();
  // Phones have no keyboard shortcuts (design 03); wide screens list them.
  await expect(menu.getByRole("menuitem", { name: "Keyboard shortcuts" })).toHaveCount(
    isMobile ? 0 : 1,
  );
  await expectOnScreen(page, menu);
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations).toEqual([]);
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(trigger).toBeFocused();
  if (!isMobile) {
    await (
      await openAccountMenu(page)
    )
      .getByRole("menuitem", { name: "Keyboard shortcuts" })
      .click();
    await expect(page.getByRole("dialog", { name: "Keyboard shortcuts" })).toBeVisible();
  }
});

test("the collapsed rail keeps the account menu on screen and New chat its icon", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "the rail is a wide-screen layout");
  await signIn(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Collapse sidebar" }).click();
  // The rail's New chat icon keeps its size (it was squeezed to a dot by the button's padding).
  const plus = page.getByRole("button", { name: "New chat" }).locator("svg");
  expect((await plus.boundingBox())?.width ?? 0).toBeGreaterThanOrEqual(16);
  const menu = await openAccountMenu(page);
  await expect(menu.getByRole("menuitem", { name: "Sign out" })).toBeVisible();
  await expectOnScreen(page, menu);
});

test("mobile More sheet lists the other destinations", async ({ page, isMobile }) => {
  test.skip(!isMobile, "bottom bar is a phone layout");
  await signIn(page);
  await page.goto("/");
  await page.getByRole("button", { name: "More" }).click();
  const sheet = page.getByRole("dialog", { name: "More" });
  await expect(sheet.getByRole("link", { name: "Memory" })).toBeVisible();
  await sheet.getByRole("link", { name: "Settings" }).click();
  await expect(page).toHaveURL(`${BASE}/settings`);
});

test("sign out ends the session and clears notes kept on this device", async ({
  page,
  isMobile,
}) => {
  await signIn(page);
  await page.goto("/");
  await page.evaluate(() => {
    window.localStorage.setItem("sage-capture-queue", '[{"text":"synthetic"}]');
  });
  if (isMobile) {
    await page.getByRole("button", { name: "More" }).click();
    await page.getByRole("button", { name: "Sign out" }).click();
  } else {
    const menu = await openAccountMenu(page);
    await menu.getByRole("menuitem", { name: "Sign out" }).click();
  }
  await page.waitForURL("**/sign-in");
  const kept = await page.evaluate(() => window.localStorage.getItem("sage-capture-queue"));
  expect(kept).toBeNull();
  await page.goto("/chat");
  await expect(page).toHaveURL(/sign-in/);
});

test("an expired session sends the owner to sign-in on the next request", async ({
  page,
  context,
}) => {
  await signIn(page);
  await page.goto("/");
  // Home's sections load after the page; let them finish so the expired session is met by the
  // palette's request, not by a section load that is still running.
  await page.waitForLoadState("networkidle");
  await context.clearCookies();
  await page.keyboard.press("Control+k");
  await page.getByRole("dialog").getByLabel("Search commands").fill("New chat");
  await page.keyboard.press("Enter");
  await page.waitForURL("**/sign-in**");
});
