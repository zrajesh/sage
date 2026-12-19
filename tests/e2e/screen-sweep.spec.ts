/**
 * Screen sweep (design 06, sections 2 and 6). Responsibility: visit every screen at every target
 * width in both themes and check the two automated layout rules: the page never scrolls sideways,
 * and on touch devices every control is at least 44 × 44 px. Desktop at 200% browser zoom (design 06
 * section 2, patterns: text to 200% without loss) is swept as half the CSS width and height at
 * twice the pixel density, which is what zoom gives the page; there the fixed and sticky bars must
 * also leave at least half the window for content. Runs once (desktop project); each width makes
 * its own browser context so touch and size match the device class.
 */
import { expect, test, type Page } from "@playwright/test";
import * as z from "zod/mini";
import { BASE, DEVICES, openSignedIn, STATIC_SCREENS } from "../helpers/screens";

/** The most of the window that fixed and sticky bars may cover at 200% zoom. */
const MAX_CHROME_SHARE = 0.5;

type Finding = { overflow: number; small: string[]; chrome: number; sidebarPast: number };

/** Runs in the page: sideways overflow and controls under 44 px (inline links in text excepted). */
function measure(isTouch: boolean): Finding {
  // Defined inside: page.evaluate sends only this function's source to the page.
  /**
   * Runs in the page: the area that reacts to a tap. A checkbox or radio is tapped through its whole
   * label, including an invisible hit-area child that reaches past the label's own box.
   */
  function targetBox(element: Element): { width: number; height: number } {
    const label = element.tagName === "INPUT" ? element.closest("label") : null;
    if (label === null) return element.getBoundingClientRect();
    const boxes = [label, ...label.querySelectorAll("*")].map((part) =>
      part.getBoundingClientRect(),
    );
    const left = Math.min(...boxes.map((box) => box.left));
    const top = Math.min(...boxes.map((box) => box.top));
    const right = Math.max(...boxes.map((box) => box.right));
    const bottom = Math.max(...boxes.map((box) => box.bottom));
    return { width: right - left, height: bottom - top };
  }
  const small: string[] = [];
  const controls = document.querySelectorAll(
    "a[href],button,input:not([type=hidden]),select,textarea,summary,[role=button],[role=tab],[role=switch],[role=radio],[role=checkbox]",
  );
  for (const element of isTouch ? controls : []) {
    const { width, height } = targetBox(element);
    const { visibility, display } = getComputedStyle(element);
    const { tagName, textContent } = element;
    // Visually hidden (skip link, sr-only) and zero-size elements are not touch targets.
    const isHidden = width <= 1 || height <= 1 || visibility === "hidden";
    // WCAG 2.5.8 inline exception: a link inside a sentence takes the line height.
    const isInline = tagName === "A" && display === "inline";
    if (isHidden || isInline || (width >= 44 && height >= 44)) continue;
    const name = (element.getAttribute("aria-label") ?? textContent).trim().slice(0, 40);
    small.push(
      `${tagName.toLowerCase()} "${name}" ${String(Math.round(width))}x${String(Math.round(height))}`,
    );
  }
  // Height of the window covered by fixed or sticky bars (each counted once, outermost only).
  const bars = [...document.querySelectorAll("body *")].filter((element) => {
    const { position, display, visibility } = getComputedStyle(element);
    const isPinned = position === "fixed" || position === "sticky";
    return isPinned && display !== "none" && visibility !== "hidden";
  });
  const outermost = bars.filter(
    (bar) => !bars.some((other) => other !== bar && other.contains(bar)),
  );
  const { innerHeight, innerWidth } = window;
  const chrome = outermost
    .map((bar) => bar.getBoundingClientRect())
    // A side bar or an open overlay is not a strip across the window.
    .filter(({ width, height }) => width >= innerWidth / 2 && height < innerHeight)
    .reduce(
      (sum, { top, bottom }) => sum + Math.max(0, Math.min(bottom, innerHeight) - Math.max(top, 0)),
      0,
    );
  // The sidebar stays within the window (scrolling itself), so its lower links are never a page away.
  const sidebar = document.querySelector("aside[aria-label=Sidebar]");
  const sidebarBottom = sidebar === null ? 0 : sidebar.getBoundingClientRect().bottom;
  const { scrollWidth, clientWidth } = document.documentElement;
  return {
    overflow: scrollWidth - clientWidth,
    small: [...new Set(small)],
    chrome: chrome / innerHeight,
    sidebarPast: Math.max(0, Math.round(sidebarBottom - innerHeight)),
  };
}

const created = z.object({ id: z.string() });

/** A project, task, memory and automation, so lists have rows and detail screens are swept. */
async function seedDetailScreens(page: Page): Promise<string[]> {
  const headers = { origin: BASE, "idempotency-key": crypto.randomUUID() };
  const project = await page.request.post(`${BASE}/api/v1/projects`, {
    headers,
    data: {
      name: `Sweep project with a long name that has to wrap cleanly ${crypto.randomUUID()}`,
    },
  });
  const task = await page.request.post(`${BASE}/api/v1/tasks`, {
    headers: { ...headers, "idempotency-key": crypto.randomUUID() },
    data: { title: "Sweep task with a deliberately long title to test wrapping on phones" },
  });
  const memory = await page.request.post(`${BASE}/api/v1/memories`, {
    headers: { origin: BASE },
    data: { content: `Sweep memory ${crypto.randomUUID()}`, memoryType: "profile" },
  });
  const automation = await page.request.post(`${BASE}/api/v1/automations`, {
    headers: { origin: BASE, "idempotency-key": crypto.randomUUID() },
    data: {
      name: `Sweep automation ${crypto.randomUUID()}`,
      trigger: { type: "schedule", schedule: { frequency: "weekdays", time: "08:00" } },
      action: { type: "create_task", title: "Plan the day" },
      permissions: ["create_tasks"],
    },
  });
  expect(project.status()).toBe(201);
  expect(task.status()).toBe(201);
  expect(memory.ok()).toBe(true);
  expect(automation.status()).toBe(201);
  const { id: automationId } = created.parse(await automation.json());
  const { id: projectId } = created.parse(await project.json());
  const { id: taskId } = created.parse(await task.json());
  return [`/projects/${projectId}`, `/tasks/${taskId}`, `/automations/${automationId}`];
}

test.describe.configure({ mode: "parallel" });

for (const device of DEVICES) {
  const { name, width, height, isTouch, zoom } = device;
  for (const colorScheme of ["light", "dark"] as const) {
    test(`${name} ${String(width)}×${String(height)} in ${colorScheme}: no sideways scroll, touch targets`, async ({
      browser,
    }, testInfo) => {
      test.skip(testInfo.project.name !== "desktop", "sizes are set per device here");
      test.setTimeout(180_000);
      const { context, page } = await openSignedIn(browser, device, { colorScheme });
      const screens = [...STATIC_SCREENS, ...(await seedDetailScreens(page)), "/sign-in"];
      const problems: string[] = [];
      for (const screen of screens) {
        await page.goto(`${BASE}${screen}`, { waitUntil: "networkidle" });
        const { overflow, small, chrome, sidebarPast } = await page.evaluate(measure, isTouch);
        if (sidebarPast > 0)
          problems.push(`${screen}: sidebar runs ${String(sidebarPast)} px past the window`);
        if (overflow > 0)
          problems.push(`${screen}: page scrolls sideways by ${String(overflow)} px`);
        if (zoom !== undefined && chrome > MAX_CHROME_SHARE)
          problems.push(`${screen}: bars cover ${String(Math.round(chrome * 100))}% of the window`);
        for (const item of small) problems.push(`${screen}: ${item}`);
      }
      await context.close();
      expect(problems).toEqual([]);
    });
  }
}
