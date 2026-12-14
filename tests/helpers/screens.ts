/**
 * The screens and target sizes of design 06 (section 2), shared by the screen sweep (layout rules)
 * and the visual comparison (approved images). Responsibility: one list of widths and screens, and
 * a signed-in browser context per device class.
 */
import { expect, type Browser } from "@playwright/test";

export const BASE = "http://localhost:3201";

export type Device = {
  name: string;
  width: number;
  height: number;
  isTouch: boolean;
  zoom?: number;
};

export const DEVICES: readonly Device[] = [
  { name: "narrowest", width: 320, height: 640, isTouch: true },
  { name: "small phone", width: 360, height: 740, isTouch: true },
  { name: "phone", width: 390, height: 844, isTouch: true },
  { name: "large phone", width: 430, height: 932, isTouch: true },
  { name: "landscape phone", width: 844, height: 390, isTouch: true },
  { name: "tablet portrait", width: 768, height: 1024, isTouch: true },
  { name: "tablet landscape", width: 1024, height: 768, isTouch: true },
  { name: "small laptop", width: 1280, height: 800, isTouch: false },
  { name: "desktop", width: 1440, height: 900, isTouch: false },
  { name: "large desktop", width: 1920, height: 1080, isTouch: false },
  { name: "small laptop at 200% zoom", width: 640, height: 400, isTouch: false, zoom: 2 },
  { name: "desktop at 200% zoom", width: 720, height: 450, isTouch: false, zoom: 2 },
];

export const STATIC_SCREENS = [
  "/",
  "/chat",
  "/tasks",
  "/projects",
  "/memory",
  "/memory/review",
  "/knowledge",
  "/automations",
  "/automations/new",
  "/activity",
  "/monitoring",
  "/integrations",
  "/notifications",
  "/notifications/rules",
  "/briefing",
  "/capture",
  "/settings",
  "/onboarding",
];

/**
 * A browser context sized and equipped like the device class. With `storageState` it reuses a
 * session signed in elsewhere; without it, it signs in itself.
 */
export async function openSignedIn(
  browser: Browser,
  device: Device,
  options: { colorScheme: "light" | "dark"; storageState?: string },
) {
  const { width, height, isTouch, zoom = 1 } = device;
  const { colorScheme, storageState } = options;
  const context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: zoom,
    colorScheme,
    hasTouch: isTouch,
    isMobile: isTouch && width < 640,
    ...(storageState === undefined ? {} : { storageState }),
  });
  const page = await context.newPage();
  if (storageState === undefined) {
    const response = await page.request.post(`${BASE}/api/v1/auth/test-sign-in`, {
      headers: { origin: BASE },
    });
    expect(response.status()).toBe(200);
  }
  return { context, page };
}
