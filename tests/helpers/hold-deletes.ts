/**
 * Holds the page's DELETE requests until the returned function is called, so a test can see the
 * progress state of a destructive action before it settles.
 */
import type { Page } from "@playwright/test";

export async function holdDeletes(page: Page): Promise<() => void> {
  const gate: { open: () => void } = { open: () => undefined };
  const released = new Promise<undefined>((resolve) => {
    gate.open = () => {
      resolve(undefined);
    };
  });
  await page.route("**/api/v1/**", async (route) => {
    if (route.request().method() === "DELETE") {
      await released;
    }
    await route.continue();
  });
  return () => {
    gate.open();
  };
}
