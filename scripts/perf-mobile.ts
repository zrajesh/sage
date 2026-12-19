/**
 * Throttled mobile lab test (PRD 04 web performance; design 06 "Phone performance"; task 9.5).
 * Opens each main screen cold (empty cache, new browser context) on a Pixel 7 profile with the
 * throttling Lighthouse applies for its mobile run: 4x CPU slowdown, 562.5 ms request latency,
 * 1.44 Mbps down and 675 kbps up. Measures LCP and CLS on load, and INP from a tap on the screen's
 * main navigation control. Run against a production build started with test sign-in on, e.g.
 *   pnpm perf-mobile http://localhost:3201
 * Exits 1 when a budget (LCP 2.5 s, INP 200 ms, CLS 0.1) is missed.
 */
import { chromium, devices, type BrowserContext, type Page } from "@playwright/test";

type Screen = { name: string; path: string };
type Result = { name: string; lcpMs: number; inpMs: number; cls: number };
type Perf = { lcp: number; cls: number; inp: number };

const BASE = process.argv[2] ?? "http://localhost:3201";
const BUDGET = { lcpMs: 2500, inpMs: 200, cls: 0.1 };
const CPU_SLOWDOWN = 4;
const NETWORK = {
  offline: false,
  latency: 562.5,
  downloadThroughput: (1440 * 1024) / 8,
  uploadThroughput: (675 * 1024) / 8,
};
const SETTLE_MS = 1500;

const OBSERVERS = `
  window.__perf = { lcp: 0, cls: 0, inp: 0 };
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) window.__perf.lcp = entry.startTime;
  }).observe({ type: "largest-contentful-paint", buffered: true });
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) {
      if (!entry.hadRecentInput) window.__perf.cls += entry.value;
    }
  }).observe({ type: "layout-shift", buffered: true });
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) {
      if (entry.interactionId) window.__perf.inp = Math.max(window.__perf.inp, entry.duration);
    }
  }).observe({ type: "event", durationThreshold: 16, buffered: true });
`;

async function signedInState(): Promise<{
  cookies: Awaited<ReturnType<BrowserContext["cookies"]>>;
}> {
  const browser = await chromium.launch();
  const context = await browser.newContext();
  const response = await context.request.post(`${BASE}/api/v1/auth/test-sign-in`, {
    headers: { origin: BASE },
  });
  if (response.status() !== 200) {
    throw new Error(
      `test sign-in answered ${String(response.status())}; is ENABLE_TEST_SIGN_IN on?`,
    );
  }
  const project = await context.request.post(`${BASE}/api/v1/projects`, {
    headers: { origin: BASE, "idempotency-key": crypto.randomUUID() },
    data: { name: `Garden planning ${String(Date.now())}`, objective: "Plan the spring beds" },
  });
  const body: unknown = await project.json().catch(() => undefined);
  const id = typeof body === "object" && body !== null && "id" in body ? body.id : undefined;
  if (typeof id === "string") SCREENS.push({ name: "project", path: `/projects/${id}` });
  else write(`Project screen skipped: creating a project answered ${String(project.status())}`);
  const cookies = await context.cookies();
  await browser.close();
  return { cookies };
}

const SCREENS: Screen[] = [
  { name: "home", path: "/" },
  { name: "chat", path: "/chat" },
  { name: "tasks", path: "/tasks" },
  { name: "projects", path: "/projects" },
  { name: "memory", path: "/memory" },
  { name: "knowledge", path: "/knowledge" },
  { name: "activity", path: "/activity" },
  { name: "settings", path: "/settings" },
];

async function throttle(page: Page): Promise<void> {
  const session = await page.context().newCDPSession(page);
  await session.send("Network.enable");
  await session.send("Network.setCacheDisabled", { cacheDisabled: true });
  await session.send("Network.emulateNetworkConditions", NETWORK);
  await session.send("Emulation.setCPUThrottlingRate", { rate: CPU_SLOWDOWN });
}

/** A tap that opens the command palette (top bar search) and closes it again. */
async function interact(page: Page): Promise<void> {
  const trigger = page.getByRole("button", { name: /search|command/i }).first();
  if ((await trigger.count()) === 0) return;
  await trigger.tap();
  await page.waitForTimeout(500);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(500);
}

async function measure(
  screen: Screen,
  state: Awaited<ReturnType<typeof signedInState>>,
): Promise<Result> {
  const browser = await chromium.launch();
  const context = await browser.newContext({ ...devices["Pixel 7"] });
  await context.addCookies(state.cookies);
  await context.addInitScript(OBSERVERS);
  const page = await context.newPage();
  await throttle(page);
  const { name, path } = screen;
  await page.goto(`${BASE}${path}`, { waitUntil: "load", timeout: 60_000 });
  await page.waitForTimeout(SETTLE_MS);
  await interact(page);
  const { lcp, inp, cls } = await page.evaluate<Perf>("window.__perf");
  await browser.close();
  return { name, lcpMs: Math.round(lcp), inpMs: Math.round(inp), cls };
}

function write(line: string): void {
  process.stdout.write(`${line}\n`);
}

function isWithinBudget({ lcpMs, inpMs, cls }: Result): boolean {
  const { lcpMs: lcpBudget, inpMs: inpBudget, cls: clsBudget } = BUDGET;
  return lcpMs <= lcpBudget && inpMs <= inpBudget && cls <= clsBudget;
}

async function main(): Promise<void> {
  const state = await signedInState();
  const results: Result[] = [];
  for (const screen of SCREENS) results.push(await measure(screen, state));
  write("screen       LCP ms   INP ms   CLS");
  for (const result of results) {
    const { name, lcpMs, inpMs, cls } = result;
    const mark = isWithinBudget(result) ? "" : "  over budget";
    write(
      `${name.padEnd(12)} ${String(lcpMs).padStart(6)}   ${String(inpMs).padStart(6)}   ${cls.toFixed(3)}${mark}`,
    );
  }
  const isOk = results.every(isWithinBudget);
  write(isOk ? "\nAll budgets met." : "\nA budget was missed.");
  process.exitCode = isOk ? 0 : 1;
}

main().catch((error: unknown) => {
  process.stderr.write(`${String(error)}\n`);
  process.exitCode = 1;
});
