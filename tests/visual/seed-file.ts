import { tmpdir } from "node:os";
import { join } from "node:path";

/** Where the seed step leaves the detail screen paths for the comparison run. */
export const VISUAL_SEED_FILE = join(tmpdir(), "sage-visual-seed.json");

/**
 * The one signed-in session every comparison reuses: a sign-in per test would add a session row
 * per test to the Settings list, in whatever order the tests finish.
 */
export const VISUAL_SESSION_FILE = join(tmpdir(), "sage-visual-session.json");
