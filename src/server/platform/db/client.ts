/** The process-wide database connection, created on first use from validated configuration. */
import postgres from "postgres";
import { getConfig } from "../config/config";
import { errors } from "../http/api-error";
import type { Db } from "./tx";

let shared: Db | undefined;
const STATEMENT_TIMEOUT_MS = 5_000;

export function getDb(): Db {
  if (shared === undefined) {
    const { databaseUrl } = getConfig();
    if (databaseUrl === undefined) {
      throw errors.unavailable();
    }
    // A database that does not answer fails fast as a 503 instead of holding the request open.
    // Statements stop after 5 s (architecture 02), so one stuck query cannot hold a connection
    // and its locks for long (audit B6); long jobs raise it for their own transaction.
    shared = postgres(databaseUrl, {
      max: 10,
      connect_timeout: 10,
      connection: { statement_timeout: STATEMENT_TIMEOUT_MS },
    });
  }
  return shared;
}
