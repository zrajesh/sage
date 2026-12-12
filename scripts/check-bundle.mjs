// Bundle budgets, run after `next build`. Two checks (ADR-068):
// 1. First-load JavaScript per app route (what a browser downloads to open that route) may not
//    exceed ROUTE_CEILING_BYTES. The ceiling is a ratchet at today's heaviest route; the target in
//    docs/architecture/05-frontend.md is 170 KB and is worked down in task 9.5. Lower the ceiling as
//    routes get lighter; never raise it.
// 2. The gzip size of all client JavaScript (every route and lazy chunk together) may not exceed
//    TOTAL_BUDGET_BYTES. It grows with each feature; raise it only with a written reason in the
//    commit.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";

const TOTAL_BUDGET_BYTES = 405 * 1024;
const ROUTE_CEILING_BYTES = 215 * 1024;
const ROUTE_TARGET_BYTES = 170 * 1024;
const NEXT_DIR = ".next";

function listFiles(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? listFiles(path) : [path];
  });
}

const gzipCache = new Map();
function gzipBytes(path) {
  if (!gzipCache.has(path)) gzipCache.set(path, gzipSync(readFileSync(path)).length);
  return gzipCache.get(path);
}

const kb = (bytes) => `${(bytes / 1024).toFixed(1)} KB`;

function readRouteManifests() {
  const manifests = {};
  const files = listFiles(join(NEXT_DIR, "server", "app")).filter((path) =>
    path.endsWith("page_client-reference-manifest.js"),
  );
  for (const file of files) {
    const scope = { __RSC_MANIFEST: {} };
    new Function("globalThis", readFileSync(file, "utf8"))(scope);
    Object.assign(manifests, scope.__RSC_MANIFEST);
  }
  return manifests;
}

function routeSizes() {
  const buildManifest = JSON.parse(readFileSync(join(NEXT_DIR, "build-manifest.json"), "utf8"));
  const rootFiles = buildManifest.rootMainFiles ?? [];
  const manifests = readRouteManifests();
  const routes = Object.entries(manifests).map(([route, manifest]) => {
    const entryFiles = Object.values(manifest.entryJSFiles ?? {}).flat();
    const files = new Set([...rootFiles, ...entryFiles]);
    const bytes = [...files].reduce((sum, file) => sum + gzipBytes(join(NEXT_DIR, file)), 0);
    return { route, bytes };
  });
  return routes.sort((a, b) => b.bytes - a.bytes);
}

const total = listFiles(join(NEXT_DIR, "static", "chunks"))
  .filter((path) => path.endsWith(".js"))
  .reduce((sum, path) => sum + gzipBytes(path), 0);
const routes = routeSizes();
let failed = false;

if (routes.length === 0) {
  console.error("No route manifests found; run `next build` first");
  failed = true;
}

console.log(`Client JavaScript: ${kb(total)} gzip (budget ${kb(TOTAL_BUDGET_BYTES)})`);
if (total > TOTAL_BUDGET_BYTES) {
  console.error("Total bundle budget exceeded");
  failed = true;
}

const heaviest = routes[0];
if (heaviest) {
  console.log(
    `Heaviest first load: ${heaviest.route} ${kb(heaviest.bytes)} (ceiling ${kb(ROUTE_CEILING_BYTES)}, target ${kb(ROUTE_TARGET_BYTES)})`,
  );
  const overTarget = routes.filter((entry) => entry.bytes > ROUTE_TARGET_BYTES).length;
  console.log(`Routes above the target: ${overTarget} of ${routes.length}`);
}
for (const entry of routes.filter((item) => item.bytes > ROUTE_CEILING_BYTES)) {
  console.error(`First-load ceiling exceeded: ${entry.route} ${kb(entry.bytes)}`);
  failed = true;
}

if (failed) process.exit(1);
