import { workflow } from "@workflow/vitest";
import tsconfigPaths from "vite-tsconfig-paths";
import { defineConfig } from "vitest/config";

// Separate config: the workflow plugin compiles "use workflow" and "use step" directives.
export default defineConfig({
  plugins: [tsconfigPaths(), workflow()],
  test: { include: ["src/workflows/**/*.workflow.test.ts"], testTimeout: 60_000 },
});
