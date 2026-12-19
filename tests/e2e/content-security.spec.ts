/**
 * Content security policy (architecture 06 section 8, ADR-140). Responsibility: every screen, the
 * sign-in page and a missing page answer with a nonce policy whose nonce is fresh per request and
 * on every script of the served page, and the browser reports no violation while the screen loads
 * and runs. Runs once (desktop project).
 */
import { expect, test, type Page } from "@playwright/test";
import { BASE, DEVICES, openSignedIn, STATIC_SCREENS } from "../helpers/screens";

const POLICY_HEADER = "content-security-policy";

/** Collects the browser's console reports of policy violations (report-only and enforced). */
function watchViolations(page: Page): () => string[] {
  const seen: string[] = [];
  page.on("console", (message) => {
    const text = message.text();
    if (text.includes("Content Security Policy")) seen.push(text);
  });
  return () => seen.splice(0);
}

function nonceOf(policy: string | undefined): string | undefined {
  return /'nonce-([^']+)'/.exec(policy ?? "")?.[1];
}

test("every screen carries a fresh nonce on its scripts and reports no violation", async ({
  browser,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "runs once");
  test.setTimeout(180_000);
  const device = DEVICES.find(({ name }) => name === "small laptop") ?? DEVICES[0];
  if (device === undefined) throw new Error("no device");
  const { context, page } = await openSignedIn(browser, device, { colorScheme: "light" });
  const violations = watchViolations(page);
  const nonces = new Set<string>();
  for (const path of [...STATIC_SCREENS, "/this-page-does-not-exist"]) {
    const response = await page.goto(`${BASE}${path}`, { waitUntil: "networkidle" });
    const nonce = nonceOf(response?.headers()[POLICY_HEADER]);
    expect(nonce, path).toBeDefined();
    nonces.add(nonce ?? "");
    // Scripts in the served HTML need the nonce; chunks they add later run under 'strict-dynamic'.
    const tags = (await response?.text())?.match(/<script\b[^>]*>/g) ?? [];
    expect(tags.length, path).toBeGreaterThan(0);
    expect(
      tags.filter((tag) => !tag.includes(`nonce="${nonce ?? ""}"`)),
      path,
    ).toEqual([]);
    expect(violations(), path).toEqual([]);
  }
  expect(nonces.size).toBe(STATIC_SCREENS.length + 1);
  await context.close();
});

test("the sign-in page carries the policy for visitors", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "runs once");
  const violations = watchViolations(page);
  const response = await page.goto(`${BASE}/sign-in`, { waitUntil: "networkidle" });
  const policy = response?.headers()[POLICY_HEADER] ?? "";
  // Enforced, not only reported (ADR-143).
  expect(response?.headers()["content-security-policy-report-only"]).toBeUndefined();
  expect(nonceOf(policy)).toBeDefined();
  expect(policy).toContain("frame-ancestors 'none'");
  expect(response?.headers()["permissions-policy"]).toContain("camera=()");
  expect(violations()).toEqual([]);
});
