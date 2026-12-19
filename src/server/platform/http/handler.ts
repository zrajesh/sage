/**
 * Route handler wrapper. Responsibility: request ID, one log line, and error-to-response mapping,
 * so handlers only parse, call one service and return data.
 * Public: route(handler), causeOf(error). Adds `x-request-id` to every response and `Retry-After`
 * on 429 and 503.
 */
import { ApiError, errorBody, toApiError } from "./api-error";
import { log } from "./logger";
import { requestIdFor } from "./request-id";

export type RouteContext = { requestId: string };
export type RouteHandler = (
  request: Request,
  context: RouteContext,
) => Promise<Response> | Response;

/** Safe description of an unexpected failure: class name and error code, never the message. */
export function causeOf(error: unknown): Record<string, unknown> {
  if (error instanceof ApiError) {
    return {};
  }
  if (error instanceof Error) {
    const { name } = error;
    const code: unknown = Reflect.get(error, "code");
    return { causeName: name, causeCode: typeof code === "string" ? code : undefined };
  }
  return { causeName: typeof error };
}

export function route(handler: RouteHandler): (request: Request) => Promise<Response> {
  return async (request) => {
    const { method, headers: requestHeaders, url } = request;
    const requestId = requestIdFor(requestHeaders);
    const { pathname } = new URL(url);
    const started = performance.now();
    try {
      const response = await handler(request, { requestId });
      const { headers: responseHeaders, status } = response;
      responseHeaders.set("x-request-id", requestId);
      log("info", "request.completed", {
        requestId,
        method,
        pathname,
        status,
        ms: Math.round(performance.now() - started),
      });
      return response;
    } catch (error) {
      const apiError = toApiError(error);
      const { status, code, retryAfterSeconds } = apiError;
      const level = status >= 500 ? "error" : "warn";
      log(level, "request.failed", {
        requestId,
        method,
        pathname,
        status,
        code,
        ...causeOf(error),
        ms: Math.round(performance.now() - started),
      });
      const headers = new Headers({ "x-request-id": requestId });
      if (retryAfterSeconds !== undefined) {
        headers.set("retry-after", String(retryAfterSeconds));
      }
      return Response.json(errorBody(apiError, requestId), { status, headers });
    }
  };
}
