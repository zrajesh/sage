// Bundle budget: fails when the gzip size of all client JavaScript exceeds the limit.
// Run after `next build`. The limit is deliberately tight for a personal app; raise it only with
// a written reason in the commit.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";

const BUDGET_BYTES = 350 * 1024;
const root = join(".next", "static", "chunks");

function listFiles(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? listFiles(path) : [path];
  });
}

const total = listFiles(root)
  .filter((path) => path.endsWith(".js"))
  .reduce((sum, path) => sum + gzipSync(readFileSync(path)).length, 0);

const kb = (total / 1024).toFixed(1);
console.log(`Client JavaScript: ${kb} KB gzip (budget ${BUDGET_BYTES / 1024} KB)`);
if (total > BUDGET_BYTES) {
  console.error("Bundle budget exceeded");
  process.exit(1);
}
