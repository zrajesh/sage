/** Validates a value is JSON-safe before it is stored in a jsonb column. */
import { z } from "zod";

const jsonSchema = z.json();

export function toJsonValue(value: unknown): z.infer<typeof jsonSchema> {
  return jsonSchema.parse(value);
}
