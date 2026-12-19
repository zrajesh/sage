/**
 * Cursor pagination (architecture 02): opaque cursors, default page 25, maximum 100, never
 * unbounded. Public: parsePage(searchParams), encodeCursor(position), pageOf(rows, limit, cursorOf),
 * createdBefore(position) for lists ordered newest first by creation time and id.
 * A cursor is base64url JSON of a position the repository understands; it is validated on decode.
 */
import * as z from "zod/mini";
import { errors } from "./api-error";

export const DEFAULT_LIMIT = 25;
export const MAX_LIMIT = 100;

const cursorSchema = z.record(z.string(), z.union([z.string(), z.number()]));
export type CursorPosition = z.infer<typeof cursorSchema>;

const limitSchema = z.pipe(z.coerce.number(), z.int().check(z.gte(1), z.lte(MAX_LIMIT)));

export type PageRequest = { limit: number; position: CursorPosition | undefined };
export type Page<T> = { items: T[]; nextCursor: string | null };

export function encodeCursor(position: CursorPosition): string {
  return Buffer.from(JSON.stringify(position)).toString("base64url");
}

function decodeCursor(cursor: string): CursorPosition {
  try {
    return cursorSchema.parse(JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")));
  } catch {
    throw errors.invalidInput("The cursor is not valid.", { fields: ["cursor"] });
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function badCursor(): never {
  throw errors.invalidInput("The cursor is not valid.", { fields: ["cursor"] });
}

/** Reads a timestamp field of a cursor; a missing field is allowed, a malformed one is a 400. */
export function cursorTimestamp(value: string | number | undefined): string | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (typeof value !== "string" || Number.isNaN(Date.parse(value))) {
    return badCursor();
  }
  return new Date(value).toISOString();
}

/** Reads an id field of a cursor; a missing field is allowed, a malformed one is a 400. */
export function cursorUuid(value: string | number | undefined): string | undefined {
  if (value === undefined) {
    return undefined;
  }
  return typeof value === "string" && UUID.test(value) ? value : badCursor();
}

function parseLimit(raw: string | null): number {
  if (raw === null) {
    return DEFAULT_LIMIT;
  }
  try {
    return limitSchema.parse(raw);
  } catch {
    throw errors.invalidInput(`limit must be between 1 and ${MAX_LIMIT}.`, { fields: ["limit"] });
  }
}

export function parsePage(params: URLSearchParams): PageRequest {
  const cursor = params.get("cursor");
  return {
    limit: parseLimit(params.get("limit")),
    position: cursor === null ? undefined : decodeCursor(cursor),
  };
}

/** Repositories fetch limit + 1 rows; this trims the extra one and builds the next cursor. */
export function pageOf<T>(
  rows: T[],
  limit: number,
  cursorOf: (lastItem: T) => CursorPosition,
): Page<T> {
  const items = rows.slice(0, limit);
  const last = items.at(-1);
  const hasMore = rows.length > limit && last !== undefined;
  return { items, nextCursor: hasMore ? encodeCursor(cursorOf(last)) : null };
}

/** Where a newest-first page continues: the `{ at, id }` of the last item seen, checked. */
export function createdBefore(
  position: CursorPosition | undefined,
): { at: string; id: string } | undefined {
  const { at, id } = position ?? {};
  const cursorAt = cursorTimestamp(at);
  const cursorId = cursorUuid(id);
  return cursorAt === undefined || cursorId === undefined
    ? undefined
    : { at: cursorAt, id: cursorId };
}
