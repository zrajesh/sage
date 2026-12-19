import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { ProviderTimeoutError, RateLimitError } from "../errors";
import { ApiError, errors, toApiError } from "./api-error";
import { route } from "./handler";
import { MAX_JSON_BYTES, readJsonBody, readLimitedForm, readLimitedText } from "./limited-form";
import { createLogger } from "./logger";
import { OutputInvalidError, parseOutput } from "./output";
import { encodeCursor, MAX_LIMIT, pageOf, parsePage } from "./pagination";
import { requestIdFor } from "./request-id";

const call = (handler: Parameters<typeof route>[0], headers: Record<string, string> = {}) =>
  route(handler)(new Request("https://app.test/api/v1/x", { headers }));

describe("error mapping", () => {
  it("keeps ApiError as is", () => {
    const error = errors.notFound();
    expect(toApiError(error)).toBe(error);
  });

  it("maps validation errors to 400 naming fields but not values", () => {
    const failure = z.object({ title: z.string() }).safeParse({ title: 5 });
    const { success } = failure;
    expect(success).toBe(false);
    const mapped = toApiError(failure.error);
    expect(mapped).toMatchObject({
      status: 400,
      code: "invalid_input",
      details: { fields: ["title"] },
    });
  });

  it("maps a response that fails its own contract to 500, not the caller's 400", () => {
    const schema = z.object({ reviewCount: z.number().int() });
    expect(parseOutput(schema, { reviewCount: 3 })).toEqual({ reviewCount: 3 });
    let thrown: unknown;
    try {
      parseOutput(schema, { reviewCount: 2.5 });
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(OutputInvalidError);
    expect(toApiError(thrown)).toMatchObject({ status: 500, code: "internal" });
  });

  it("maps provider rate limits to 429 and timeouts to 504", () => {
    expect(toApiError(new RateLimitError("x", 7))).toMatchObject({
      status: 429,
      retryAfterSeconds: 7,
    });
    expect(toApiError(new ProviderTimeoutError("x"))).toMatchObject({ status: 504 });
  });

  it("maps database deadlocks to a retryable 503 and vanished references to 409", () => {
    const databaseError = (code: string) =>
      Object.assign(new Error("detail with table names"), { name: "PostgresError", code });
    expect(toApiError(databaseError("40P01"))).toMatchObject({
      status: 503,
      retryAfterSeconds: 1,
    });
    expect(toApiError(databaseError("40001"))).toMatchObject({ status: 503 });
    expect(toApiError(databaseError("23503"))).toMatchObject({
      status: 409,
      code: "changed_concurrently",
    });
    const other = toApiError(databaseError("42P01"));
    expect(other).toMatchObject({ status: 500, code: "internal" });
    expect(other.message).not.toContain("table");
  });

  it("maps an unreachable or refusing database to a retryable 503 without details", () => {
    const socketError = (code: string) =>
      Object.assign(new Error("connect 10.0.0.5:5432 user sage"), { code });
    const serverError = (code: string) =>
      Object.assign(new Error("FATAL detail"), { name: "PostgresError", code });
    for (const error of [
      socketError("ECONNREFUSED"),
      socketError("CONNECT_TIMEOUT"),
      socketError("CONNECTION_CLOSED"),
      serverError("08006"),
      serverError("53300"),
      serverError("57P01"),
    ]) {
      const mapped = toApiError(error);
      expect(mapped).toMatchObject({ status: 503, code: "unavailable", retryAfterSeconds: 5 });
      expect(mapped.message).not.toMatch(/5432|sage|FATAL/u);
    }
    expect(toApiError(socketError("EACCES"))).toMatchObject({ status: 500 });
  });

  it("hides unknown failures behind a generic 500", () => {
    const mapped = toApiError(new Error("database password is hunter2"));
    expect(mapped).toMatchObject({
      status: 500,
      code: "internal",
      message: "Something went wrong.",
    });
  });
});

describe("request ids", () => {
  it("accepts a well-formed incoming id", () => {
    expect(requestIdFor(new Headers({ "x-request-id": "abc-12345678" }))).toBe("abc-12345678");
  });

  it("replaces a malformed or missing id", () => {
    expect(requestIdFor(new Headers({ "x-request-id": "bad id\n" }))).toMatch(/^[0-9a-f-]{36}$/);
    expect(requestIdFor(new Headers())).toMatch(/^[0-9a-f-]{36}$/);
  });
});

describe("pagination", () => {
  it("defaults to 25 with no cursor", () => {
    expect(parsePage(new URLSearchParams())).toEqual({ limit: 25, position: undefined });
  });

  it.each(["0", "101", "abc", "1.5"])("rejects limit %s", (limit) => {
    expect(() => parsePage(new URLSearchParams({ limit }))).toThrow(ApiError);
  });

  it("accepts the maximum limit", () => {
    expect(parsePage(new URLSearchParams({ limit: String(MAX_LIMIT) })).limit).toBe(MAX_LIMIT);
  });

  it("round-trips a cursor and rejects a forged one", () => {
    const cursor = encodeCursor({ id: "a1", at: 5 });
    expect(parsePage(new URLSearchParams({ cursor })).position).toEqual({ id: "a1", at: 5 });
    expect(() => parsePage(new URLSearchParams({ cursor: "not-a-cursor" }))).toThrow(/cursor/);
  });

  it("builds a next cursor only when more rows exist", () => {
    const more = pageOf([1, 2, 3], 2, (last) => ({ id: last }));
    const { items, nextCursor } = more;
    expect(items).toEqual([1, 2]);
    expect(nextCursor).not.toBeNull();
    expect(pageOf([1, 2], 2, (last) => ({ id: last })).nextCursor).toBeNull();
  });
});

describe("logger", () => {
  it("writes one JSON line and redacts sensitive field names", () => {
    const lines: string[] = [];
    const log = createLogger((line) => lines.push(line));
    log("info", "thing.happened", { requestId: "r1", authToken: "abc", messageContent: "hi" });
    const parsed = z
      .object({
        event: z.string(),
        requestId: z.string(),
        authToken: z.string(),
        messageContent: z.string(),
      })
      .parse(JSON.parse(lines[0] ?? ""));
    expect(parsed).toMatchObject({
      event: "thing.happened",
      requestId: "r1",
      authToken: "[redacted]",
      messageContent: "[redacted]",
    });
  });
});

describe("route wrapper", () => {
  it("adds the request id to successful responses", async () => {
    const response = await call(() => Response.json({ ok: true }), {
      "x-request-id": "req-12345678",
    });
    expect(response.headers.get("x-request-id")).toBe("req-12345678");
  });

  it("returns the shared error format with the request id", async () => {
    const response = await call(() => {
      throw errors.forbidden();
    });
    const body = z
      .object({ error: z.object({ code: z.string(), requestId: z.string() }) })
      .parse(await response.json());
    const { status, headers } = response;
    const { code, requestId } = body.error;
    expect(status).toBe(403);
    expect(code).toBe("forbidden");
    expect(requestId).toBe(headers.get("x-request-id"));
  });

  it("sets Retry-After on 429", async () => {
    const response = await call(() => {
      throw errors.rateLimited(30);
    });
    const { status, headers } = response;
    expect(status).toBe(429);
    expect(headers.get("retry-after")).toBe("30");
  });

  it("does not leak internal error text", async () => {
    const response = await call(() => {
      throw new Error("secret detail");
    });
    expect(JSON.stringify(await response.json())).not.toContain("secret detail");
  });
});

describe("unexpected failures", () => {
  it("logs the error class and code but never the message", async () => {
    const lines: string[] = [];
    const spy = vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
      lines.push(String(chunk));
      return true;
    });
    const failure = Object.assign(new Error("secret value 123"), { code: "23505" });
    const response = await call(() => {
      throw failure;
    });
    spy.mockRestore();
    expect(response.status).toBe(500);
    const logged = lines.join("");
    expect(logged).toContain('"causeName":"Error"');
    expect(logged).toContain('"causeCode":"23505"');
    expect(logged).not.toContain("secret value");
  });
});

describe("readLimitedForm", () => {
  const formRequest = (size: number, headers: Record<string, string> = {}) => {
    const form = new FormData();
    form.set("file", new File([new Uint8Array(size)], "a.txt"));
    const { body, headers: formHeaders } = new Request("https://sage.test/x", {
      method: "POST",
      body: form,
    });
    return new Request("https://sage.test/x", {
      method: "POST",
      body,
      headers: { "content-type": formHeaders.get("content-type") ?? "", ...headers },
      duplex: "half",
    } as RequestInit);
  };

  it("reads a form under the limit", async () => {
    const form = await readLimitedForm(formRequest(100), 10_000);
    expect(form?.get("file")).toBeInstanceOf(File);
  });

  it("stops a streamed body without a length once it passes the limit", async () => {
    await expect(readLimitedForm(formRequest(50_000), 10_000)).rejects.toThrow();
  });

  it("refuses an invalid or oversized declared length", async () => {
    await expect(
      readLimitedForm(formRequest(10, { "content-length": "abc" }), 10_000),
    ).rejects.toThrow();
  });
});

describe("readLimitedText", () => {
  const textRequest = (text: string, headers: Record<string, string> = {}) =>
    new Request("https://sage.test/x", { method: "POST", body: text, headers });

  it("reads text under the limit", async () => {
    expect(await readLimitedText(textRequest('{"a":1}'), 100)).toBe('{"a":1}');
  });

  it("refuses text over the limit, declared or streamed", async () => {
    await expect(readLimitedText(textRequest("x".repeat(200)), 100)).rejects.toThrow();
    await expect(
      readLimitedText(textRequest("x", { "content-length": "5000" }), 100),
    ).rejects.toThrow();
  });
});

describe("readJsonBody", () => {
  const post = (body: BodyInit | null) =>
    new Request("https://sage.test/x", { method: "POST", body });

  it("parses JSON and leaves empty or broken bodies to the caller's schema", async () => {
    expect(await readJsonBody(post('{"mode":"ask"}'))).toEqual({ mode: "ask" });
    expect(await readJsonBody(post(null))).toBeUndefined();
    expect(await readJsonBody(post("{not json"))).toBeUndefined();
  });

  it("refuses a body over 1 MB, even when streamed without a length", async () => {
    const big = `"${"x".repeat(MAX_JSON_BYTES)}"`;
    await expect(readJsonBody(post(big))).rejects.toMatchObject({ status: 400 });
    const chunk = new TextEncoder().encode("x".repeat(64 * 1024));
    let sent = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        sent += 1;
        if (sent > 40) controller.close();
        else controller.enqueue(chunk);
      },
    });
    const streamed = new Request("https://sage.test/x", {
      method: "POST",
      body: stream,
      duplex: "half",
    } as RequestInit);
    await expect(readJsonBody(streamed)).rejects.toMatchObject({ status: 400 });
    expect(sent).toBeLessThan(40);
  });
});
