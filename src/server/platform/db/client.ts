/** The process-wide database connection, created on first use from validated configuration. */
import postgres from "postgres";
import { getConfig } from "../config/config";
import { errors } from "../http/api-error";
import type { Db } from "./tx";

let shared: Db | undefined;

export function getDb(): Db {
  if (shared === undefined) {
    const { databaseUrl } = getConfig();
    if (databaseUrl === undefined) {
      throw errors.unavailable();
    }
    shared = postgres(databaseUrl, { max: 10 });
  }
  return shared;
}
