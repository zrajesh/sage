/**
 * Idempotency keys (architecture 02, section 5): a write carries an Idempotency-Key; the key,
 * request hash and response are stored for 24 hours. The same key with different content is a
 * 409; a finished request replays its stored response; a request still running is a 409.
 * Public: beginIdempotent(tx, input), completeIdempotent(tx, input), hashRequest(parts).
 * Call inside withOwner(), so row-level security scopes keys to the owner.
 */
import { createHash } from "node:crypto";
import type { TransactionSql } from "postgres";
import * as z from "zod/mini";
import { errors } from "./api-error";

// Stored responses must be JSON; parsing here rejects anything else before it reaches the database.
const jsonSchema = z.json();

const TTL_HOURS = 24;

export type IdempotencyStart =
  { kind: "proceed" } | { kind: "replay"; statusCode: number; response: unknown };

export function hashRequest(parts: readonly string[]): string {
  return createHash("sha256").update(JSON.stringify(parts)).digest("hex");
}

type Input = { userId: string; key: string; requestHash: string };

type StoredRow = { request_hash: string; status_code: number | null; response: unknown };

export async function beginIdempotent(tx: TransactionSql, input: Input): Promise<IdempotencyStart> {
  const { userId, key, requestHash } = input;
  const inserted = await tx`
    insert into idempotency_keys (user_id, key, request_hash, expires_at)
    values (${userId}, ${key}, ${requestHash}, now() + make_interval(hours => ${TTL_HOURS}))
    on conflict (user_id, key) do nothing
    returning key`;
  if (inserted.length > 0) {
    return { kind: "proceed" };
  }
  const [stored] = await tx<StoredRow[]>`
    select request_hash, status_code, response from idempotency_keys
    where user_id = ${userId} and key = ${key} and expires_at > now()`;
  if (stored === undefined) {
    // The old record has expired; replace it and treat this as a new request.
    await tx`delete from idempotency_keys where user_id = ${userId} and key = ${key}`;
    return await beginIdempotent(tx, input);
  }
  const { request_hash: storedHash, status_code: statusCode, response } = stored;
  if (storedHash !== requestHash) {
    throw errors.conflict(
      "idempotency_conflict",
      "This key was already used for a different request.",
    );
  }
  if (statusCode === null) {
    throw errors.conflict("request_in_progress", "This request is still being processed.");
  }
  return { kind: "replay", statusCode, response };
}

export async function completeIdempotent(
  tx: TransactionSql,
  input: Input & { statusCode: number; response: unknown },
): Promise<void> {
  const { userId, key, statusCode, response } = input;
  await tx`
    update idempotency_keys
    set status_code = ${statusCode}, response = ${tx.json(jsonSchema.parse(response))}
    where user_id = ${userId} and key = ${key}`;
}

const keySchema = z.string().check(z.trim(), z.minLength(8), z.maxLength(200));

/** The request's Idempotency-Key header; a write that creates records refuses to run without one. */
export function requireIdempotencyKey(request: Request): string {
  const { success, data } = keySchema.safeParse(request.headers.get("idempotency-key") ?? "");
  if (!success) {
    throw errors.invalidInput("An Idempotency-Key header is required.", {
      fields: ["Idempotency-Key"],
    });
  }
  return data;
}
