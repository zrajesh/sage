/** Request IDs: accept a well-formed incoming ID so traces join up, otherwise mint one. */
import { randomUUID } from "node:crypto";

const VALID_ID = /^[A-Za-z0-9._-]{8,64}$/;

export function requestIdFor(headers: Headers): string {
  const incoming = headers.get("x-request-id");
  return incoming !== null && VALID_ID.test(incoming) ? incoming : randomUUID();
}
