/**
 * Load test for the main endpoints (architecture 07, section 8; PRD 04: warm API p99 300 ms or
 * less, excluding models). Run against a production build started with test sign-in on, e.g.
 *   pnpm load-test http://localhost:3201
 * Expected personal use is about 2 requests a second at peak (one owner, a screen loading a few
 * lists at once); each endpoint is driven at ten times that, from 4 parallel clients, then all
 * endpoints at once. Prints p50, p95 and p99 per endpoint and exits 1 when a target is missed.
 * Chat sends use the simulated model, so their latency is the server's own work around it.
 */

type Target = { name: string; path: string; method: "GET" | "POST"; body?: unknown };
type Result = {
  name: string;
  count: number;
  failures: number;
  p50: number;
  p95: number;
  p99: number;
};

const BASE = process.argv[2] ?? "http://localhost:3201";
const RATE_PER_SECOND = 20; // ten times the expected peak
const SECONDS = 10;
const CLIENTS = 4;
const P99_TARGET_MS = 300;

const READS: Target[] = [
  { name: "health", path: "/api/v1/health", method: "GET" },
  { name: "conversations", path: "/api/v1/conversations", method: "GET" },
  { name: "memories", path: "/api/v1/memories", method: "GET" },
  { name: "activity", path: "/api/v1/activity", method: "GET" },
  { name: "tasks", path: "/api/v1/tasks", method: "GET" },
  { name: "approvals", path: "/api/v1/approvals", method: "GET" },
  { name: "notifications", path: "/api/v1/notifications", method: "GET" },
  { name: "projects", path: "/api/v1/projects", method: "GET" },
];

async function signIn(): Promise<string> {
  const response = await fetch(`${BASE}/api/v1/auth/test-sign-in`, {
    method: "POST",
    headers: { origin: BASE },
  });
  const { status, headers } = response;
  if (status !== 200) {
    throw new Error(`test sign-in answered ${String(status)}; is ENABLE_TEST_SIGN_IN on?`);
  }
  return headers
    .getSetCookie()
    .map((cookie) => cookie.split(";")[0])
    .join("; ");
}

function percentile(sorted: number[], share: number): number {
  const index = Math.min(sorted.length - 1, Math.ceil(share * sorted.length) - 1);
  return Math.round(sorted[Math.max(0, index)] ?? 0);
}

async function timedCall(target: Target, cookie: string): Promise<{ ms: number; ok: boolean }> {
  const { path, method, body } = target;
  const started = performance.now();
  const response = await fetch(`${BASE}${path}`, {
    method,
    headers: { cookie, origin: BASE, "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  await response.arrayBuffer();
  return { ms: performance.now() - started, ok: response.ok };
}

/** Paced clients: each sends its share of the rate, waiting for the previous answer first. */
async function drive(
  target: Target,
  cookie: string,
  pace: { ratePerSecond: number; clients: number },
): Promise<Result> {
  const { ratePerSecond, clients } = pace;
  const gapMs = (1000 * clients) / ratePerSecond;
  const perClient = Math.round((ratePerSecond * SECONDS) / clients);
  const timings: number[] = [];
  let failures = 0;
  const client = async (offset: number): Promise<void> => {
    await new Promise((resolve) => setTimeout(resolve, offset));
    for (let call = 0; call < perClient; call += 1) {
      const { ms, ok } = await timedCall(target, cookie);
      timings.push(ms);
      failures += ok ? 0 : 1;
      await new Promise((resolve) => setTimeout(resolve, Math.max(0, gapMs - ms)));
    }
  };
  await Promise.all(
    Array.from({ length: clients }, (_, index) => client((index * gapMs) / clients)),
  );
  const sorted = timings.toSorted((left, right) => left - right);
  return {
    name: target.name,
    count: sorted.length,
    failures,
    p50: percentile(sorted, 0.5),
    p95: percentile(sorted, 0.95),
    p99: percentile(sorted, 0.99),
  };
}

async function chatTarget(cookie: string): Promise<Target> {
  const response = await fetch(`${BASE}/api/v1/conversations`, {
    method: "POST",
    headers: { cookie, origin: BASE, "content-type": "application/json" },
    body: JSON.stringify({ title: "Load test" }),
  });
  const body: unknown = await response.json();
  const id: unknown =
    typeof body === "object" && body !== null ? Reflect.get(body, "id") : undefined;
  if (typeof id !== "string") {
    throw new Error(`could not create a conversation (${String(response.status)})`);
  }
  return {
    name: "chat send (simulated model)",
    path: `/api/v1/conversations/${id}/messages`,
    method: "POST",
    body: { content: "Load test message" },
  };
}

function write(line: string): void {
  process.stdout.write(`${line}
`);
}

function report(title: string, results: Result[]): boolean {
  write(`
${title}`);
  write("endpoint                      calls  failed  p50  p95  p99 (ms)");
  for (const { name, count, failures, p50, p95, p99 } of results) {
    const numbers = [count, failures, p50, p95, p99].map((value, index) =>
      String(value).padStart(index < 2 ? 6 : 5),
    );
    write(`${name.padEnd(28)}${numbers.join("")}`);
  }
  return results.every(({ failures, p99 }) => failures === 0 && p99 <= P99_TARGET_MS);
}

async function main(): Promise<void> {
  const cookie = await signIn();
  for (const target of READS) {
    await timedCall(target, cookie); // warm each route once
  }
  const single: Result[] = [];
  for (const target of READS) {
    single.push(await drive(target, cookie, { ratePerSecond: RATE_PER_SECOND, clients: CLIENTS }));
  }
  const readsOk = report(
    `Each read endpoint at ${String(RATE_PER_SECOND)} requests a second`,
    single,
  );
  const mixed = await Promise.all(
    READS.map((target) =>
      drive(target, cookie, { ratePerSecond: RATE_PER_SECOND / READS.length, clients: 1 }),
    ),
  );
  const mixedOk = report(
    `All read endpoints at once, ${String(RATE_PER_SECOND)} a second in total`,
    mixed,
  );
  const chat = await chatTarget(cookie);
  // One reply per conversation at a time (ADR-016), so chat runs one client at expected pace.
  const chatResults = [await drive(chat, cookie, { ratePerSecond: 1, clients: 1 })];
  report("Chat send, one client, 1 a second (not part of the latency target)", chatResults);
  const isOk = readsOk && mixedOk && chatResults.every(({ failures }) => failures === 0);
  write(isOk ? "\nAll targets met." : "\nA target was missed.");
  process.exitCode = isOk ? 0 : 1;
}

main().catch((error: unknown) => {
  process.stderr.write(`${String(error)}\n`);
  process.exitCode = 1;
});
