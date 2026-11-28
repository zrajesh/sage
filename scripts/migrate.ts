/** Applies migrations to DATABASE_URL (export it in the shell first). Run with `pnpm db:migrate`. */
import { runMigrations } from "../src/server/platform/db/migrate";

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  throw new Error("DATABASE_URL is not set");
}
await runMigrations(databaseUrl);
