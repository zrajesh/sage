/**
 * Typed API failures and their shared wire format (architecture 02, section 5).
 * Public: ApiError, errors (factories), errorBody(), toApiError().
 * Messages are safe to show the owner; internal details never leave the server.
 */
import { ZodError } from "zod";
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

function fromValidation(error: ZodError): ApiError {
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

/** Maps any thrown value to an ApiError; unknown failures become a generic 500. */
export function toApiError(error: unknown): ApiError {
  if (error instanceof ApiError) {
    return error;
  }
  if (error instanceof ZodError) {
    return fromValidation(error);
  }
  if (error instanceof ProviderError) {
    return fromProvider(error);
  }
  return new ApiError({ status: 500, code: "internal", message: "Something went wrong." });
}
