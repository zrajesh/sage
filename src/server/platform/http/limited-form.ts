/**
 * Multipart form reading with a hard byte limit. Public: readLimitedForm.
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

/** The request's form data, or undefined when it is not a readable form. Throws past maxBytes. */
export async function readLimitedForm(
  request: Request,
  maxBytes: number,
): Promise<FormData | undefined> {
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (!Number.isFinite(declared) || declared > maxBytes) {
    throw errors.invalidInput("That request is too large.");
  }
  const { body, headers } = request;
  if (body === null) return undefined;
  const bytes = await readCapped(body, maxBytes);
  const contentType = headers.get("content-type") ?? "";
  return await new Response(bytes, { headers: { "content-type": contentType } })
    .formData()
    .catch(() => undefined);
}
