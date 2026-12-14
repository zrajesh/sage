import { expect, test, type Page } from "@playwright/test";

const BASE = "http://localhost:3201";
const KEYBOARD_PX = 340;
test.use({ baseURL: BASE });

async function signIn(page: Page) {
  const response = await page.request.post("/api/v1/auth/test-sign-in", {
    headers: { origin: BASE },
  });
  expect(response.status()).toBe(200);
}

/**
 * Headless browsers have no on-screen keyboard. A stand-in visual viewport shrinks the way iOS
 * Safari's does when the keyboard opens: the window keeps its height, the visible part gets shorter.
 */
async function standInViewport(page: Page) {
  await page.addInitScript(() => {
    class StandIn extends EventTarget {
      height = window.innerHeight;
      offsetTop = 0;
    }
    const viewport = new StandIn();
    Object.defineProperty(window, "visualViewport", { value: viewport });
    window.addEventListener("test-keyboard", (event) => {
      viewport.height =
        window.innerHeight - (event instanceof CustomEvent ? Number(event.detail) : 0);
      viewport.dispatchEvent(new Event("resize"));
    });
  });
}

const setKeyboard = async (page: Page, px: number) => {
  await page.evaluate((value) => {
    window.dispatchEvent(new CustomEvent("test-keyboard", { detail: value }));
  }, px);
};

test("the chat composer stays above the on-screen keyboard and the bottom bar steps aside", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "mobile", "the on-screen keyboard is a phone concern");
  await standInViewport(page);
  await signIn(page);
  await page.goto("/chat");
  await page.getByRole("button", { name: "New chat" }).first().click();
  await expect(page).toHaveURL(/\/chat\/[0-9a-f-]{36}$/);
  const composer = page.getByLabel("Message", { exact: true });
  const bottomBar = page.getByRole("navigation", { name: "Main" });
  await expect(bottomBar).toBeVisible();
  await composer.focus();
  await setKeyboard(page, KEYBOARD_PX);

  await expect(bottomBar).toBeHidden();
  const visibleBottom = (page.viewportSize()?.height ?? 0) - KEYBOARD_PX;
  const form = page.locator("form").filter({ has: composer });
  await expect
    .poll(async () => {
      const box = await form.boundingBox();
      if (box === null) return Infinity;
      const { y, height } = box;
      return y + height;
    })
    .toBeLessThanOrEqual(visibleBottom + 1);
  await expect(page.getByRole("button", { name: "Send" })).toBeInViewport();

  await setKeyboard(page, 0);
  await expect(bottomBar).toBeVisible();
});
