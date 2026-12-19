/**
 * Typed API failures and their shared wire format (architecture 02, section 5).
 * Public: ApiError, errors (factories), errorBody(), toApiError() (also maps database deadlocks
 * and vanished references from concurrent writes to 503 and 409, and an unreachable database to
 * 503), rateLimitSecondsOf().
 * Messages are safe to show the owner; internal details never leave the server.
 */
import * as z from "zod/mini";
import { ProviderError, RateLimitError } from "../errors";

export type ErrorBody = {
  error: { code: string; message: string; requestId: string; details: Record<string, unknown> };
};

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: Record<string, unknown>;
  readonly retryAfterSeconds: number | undefined;

  constructor(options: {
    status: number;
    code: string;
    message: string;
    details?: Record<string, unknown>;
    retryAfterSeconds?: number;
  }) {
    const { message, status, code, details = {}, retryAfterSeconds } = options;
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export const errors = {
  invalidInput: (message: string, details: Record<string, unknown> = {}) =>
    new ApiError({ status: 400, code: "invalid_input", message, details }),
  unauthenticated: () =>
    new ApiError({ status: 401, code: "unauthenticated", message: "Sign in to continue." }),
  forbidden: () =>
    new ApiError({ status: 403, code: "forbidden", message: "You are not allowed to do that." }),
  notFound: () => new ApiError({ status: 404, code: "not_found", message: "Not found." }),
  conflict: (code: string, message: string) => new ApiError({ status: 409, code, message }),
  rateLimited: (retryAfterSeconds: number) =>
    new ApiError({
      status: 429,
      code: "rate_limited",
      message: "Too many requests. Try again shortly.",
      retryAfterSeconds,
    }),
  unavailable: (message = "Temporarily unavailable. Try again shortly.") =>
    new ApiError({ status: 503, code: "unavailable", message }),
};

export function errorBody(error: ApiError, requestId: string): ErrorBody {
  const { code, message, details } = error;
  return { error: { code, message, requestId, details } };
}

/**
 * Seconds until a rate limit resets when `error` is one (a provider's RateLimitError, or the
 * 429 ApiError an integration turned it into); undefined for any other failure.
 */
export function rateLimitSecondsOf(error: unknown): number | undefined {
  if (error instanceof RateLimitError) {
    return error.retryAfterSeconds;
  }
  if (error instanceof ApiError) {
    const { code, retryAfterSeconds } = error;
    return code === "rate_limited" ? retryAfterSeconds : undefined;
  }
  return undefined;
}

function fromValidation(error: z.core.$ZodError): ApiError {
  const fields = error.issues.map(({ path }) => path.join("."));
  return errors.invalidInput("The request is not valid.", { fields });
}

function fromProvider(error: ProviderError): ApiError {
  const { code } = error;
  if (error instanceof RateLimitError) {
    return errors.rateLimited(error.retryAfterSeconds);
  }
  const status = code === "timeout" ? 504 : 502;
  return new ApiError({ status, code, message: "A connected service failed." });
}

/** SQLSTATE codes of database failures the owner can resolve by simply trying again. */
const TRANSIENT_DB_CODES = new Set(["40P01", "40001"]); // deadlock, serialization failure
/** A row this write points at was removed by a concurrent request (foreign key violation). */
const VANISHED_REFERENCE_CODE = "23503";

/**
 * The database cannot be reached or is refusing work (architecture 07, section 4: dependent work
 * gets a 503). Client-side codes come from the driver and the socket; server-side SQLSTATEs are
 * connection exceptions (class 08), too many connections and shutdowns in progress.
 */
const UNREACHABLE_CLIENT_CODES = new Set([
  "ECONNREFUSED",
  "ECONNRESET",
  "ETIMEDOUT",
  "EHOSTUNREACH",
  "ENOTFOUND",
  "EAI_AGAIN",
  "CONNECT_TIMEOUT",
  "CONNECTION_CLOSED",
  "CONNECTION_ENDED",
  "CONNECTION_DESTROYED",
]);
const UNREACHABLE_SERVER_CODES = new Set(["53300", "57P01", "57P02", "57P03"]);

function isDatabaseUnreachable(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false;
  }
  const code: unknown = Reflect.get(error, "code");
  if (typeof code !== "string") {
    return false;
  }
  if (error.name === "PostgresError") {
    return code.startsWith("08") || UNREACHABLE_SERVER_CODES.has(code);
  }
  return UNREACHABLE_CLIENT_CODES.has(code);
}

function databaseCode(error: unknown): string | undefined {
  if (!(error instanceof Error) || error.name !== "PostgresError") {
    return undefined;
  }
  const code: unknown = Reflect.get(error, "code");
  return typeof code === "string" ? code : undefined;
}

/**
 * Concurrency failures are expected under load, so they get a clear, safe answer instead of a 500:
 * a deadlock or serialization failure is retryable (503 with Retry-After), and a write whose
 * target was deleted meanwhile is a conflict (409). Other database errors stay internal.
 */
function fromDatabase(code: string): ApiError | undefined {
  if (TRANSIENT_DB_CODES.has(code)) {
    return new ApiError({
      status: 503,
      code: "unavailable",
      message: "Something else changed this at the same time. Try again.",
      retryAfterSeconds: 1,
    });
  }
  if (code === VANISHED_REFERENCE_CODE) {
    return errors.conflict(
      "changed_concurrently",
      "Something this refers to was just removed. Reload and try again.",
    );
  }
  return undefined;
}

/** Maps any thrown value to an ApiError; unknown failures become a generic 500. */
export function toApiError(error: unknown): ApiError {
  if (error instanceof ApiError) {
    return error;
  }
  if (error instanceof z.core.$ZodError) {
    return fromValidation(error);
  }
  if (error instanceof ProviderError) {
    return fromProvider(error);
  }
  const dbCode = databaseCode(error);
  const fromDb = dbCode === undefined ? undefined : fromDatabase(dbCode);
  if (fromDb !== undefined) {
    return fromDb;
  }
  if (isDatabaseUnreachable(error)) {
    return new ApiError({
      status: 503,
      code: "unavailable",
      message: "Sage cannot reach its database right now. Try again shortly.",
      retryAfterSeconds: 5,
    });
  }
  return new ApiError({ status: 500, code: "internal", message: "Something went wrong." });
}
