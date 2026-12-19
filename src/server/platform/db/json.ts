/** Validates a value is JSON-safe before it is stored in a jsonb column. */
import * as z from "zod/mini";

const jsonSchema = z.json();

export function toJsonValue(value: unknown): z.infer<typeof jsonSchema> {
  return jsonSchema.parse(value);
}
