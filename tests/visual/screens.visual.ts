/**
 * Visual comparison (design 06, section 5). Responsibility: photograph every screen at every target
 * size in both themes and compare each with the approved image (ADR-129). Times change between
 * runs ("just now", "3 min ago", "9:05" or "10:05"), and a longer time can wrap the text beside it,
 * so for the photograph every time gets the same fixed-width box and is masked. Every test reuses the seed step's session. A failure leaves the actual, expected and diff
 * images under test-results for review; approve intended changes with `pnpm test:visual:approve`.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import * as z from "zod/mini";
import { BASE, DEVICES, openSignedIn, STATIC_SCREENS } from "../helpers/screens";
import { VISUAL_SEED_FILE, VISUAL_SESSION_FILE } from "./seed-file";

/** Same box for every time, whatever it says; applied only while the screenshot is taken. */
const STEADY_TIMES = fileURLToPath(new URL("./steady-times.css", import.meta.url));

const seeded = z.object({ project: z.string(), task: z.string(), automation: z.string() });

/** A file-name-safe name for a screen path, e.g. "/memory/review" → "memory-review". */
function screenName(path: string): string {
  return path === "/" ? "home" : path.slice(1).replaceAll("/", "-");
}

function slug(text: string): string {
  return text.replaceAll(/[^a-z0-9]+/gi, "-").toLowerCase();
}

test.describe.configure({ mode: "parallel" });

for (const device of DEVICES) {
  for (const colorScheme of ["light", "dark"] as const) {
    test(`${device.name} in ${colorScheme} matches the approved images`, async ({ browser }) => {
      test.setTimeout(300_000);
      const { project, task, automation } = seeded.parse(
        JSON.parse(readFileSync(VISUAL_SEED_FILE, "utf8")),
      );
      const screens: [string, string][] = [
        ...STATIC_SCREENS.map((path): [string, string] => [screenName(path), path]),
        ["project-detail", project],
        ["task-detail", task],
        ["automation-detail", automation],
      ];
      const { context, page } = await openSignedIn(browser, device, {
        colorScheme,
        storageState: VISUAL_SESSION_FILE,
      });
      for (const [name, path] of screens) {
        await page.goto(`${BASE}${path}`, { waitUntil: "networkidle" });
        await expect
          .soft(page)
          .toHaveScreenshot(`${slug(device.name)}-${colorScheme}-${name}.png`, {
            fullPage: true,
            mask: [page.locator("time")],
            stylePath: STEADY_TIMES,
          });
      }
      await context.close();
    });
  }
}
