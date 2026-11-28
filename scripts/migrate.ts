import { runMigrations } from "../src/server/platform/db/migrate";

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  throw new Error("DATABASE_URL is not set");
}
await runMigrations(databaseUrl);
