/**
 * Multipart form, text and JSON reading with a hard byte limit.
 * Public: readLimitedForm, readLimitedText, readJsonBody, MAX_JSON_BYTES.
 * The body is counted while it streams in, so a request without a Content-Length (chunked) or with
 * a false one is cut off at the limit instead of being buffered whole in memory.
 */
import { errors } from "./api-error";

async function readCapped(
  body: ReadableStream<Uint8Array>,
  maxBytes: number,
): Promise<Uint8Array<ArrayBuffer>> {
  const reader = body.getReader();
  const parts: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw errors.invalidInput("That request is too large.");
    }
    parts.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    bytes.set(part, offset);
    offset += part.byteLength;
  }
  return bytes;
}

function assertDeclaredSize(request: Request, maxBytes: number): void {
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (!Number.isFinite(declared) || declared > maxBytes) {
    throw errors.invalidInput("That request is too large.");
  }
}

/** The request body as UTF-8 text ("" when empty). Throws past maxBytes. */
export async function readLimitedText(request: Request, maxBytes: number): Promise<string> {
  assertDeclaredSize(request, maxBytes);
  const { body } = request;
  if (body === null) return "";
  return new TextDecoder().decode(await readCapped(body, maxBytes));
}

/** The request's form data, or undefined when it is not a readable form. Throws past maxBytes. */
export async function readLimitedForm(
  request: Request,
  maxBytes: number,
): Promise<FormData | undefined> {
  assertDeclaredSize(request, maxBytes);
  const { body, headers } = request;
  if (body === null) return undefined;
  const bytes = await readCapped(body, maxBytes);
  const contentType = headers.get("content-type") ?? "";
  return await new Response(bytes, { headers: { "content-type": contentType } })
    .formData()
    .catch(() => undefined);
}

/** JSON request bodies are small settings and texts; files go through readLimitedForm. */
export const MAX_JSON_BYTES = 1024 * 1024;

/**
 * The request body parsed as JSON, or undefined when it is empty or not JSON (callers validate it
 * with a schema). Throws past maxBytes, so an endpoint never buffers an unbounded body.
 */
export async function readJsonBody(
  request: Request,
  maxBytes: number = MAX_JSON_BYTES,
): Promise<unknown> {
  const text = await readLimitedText(request, maxBytes);
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}
