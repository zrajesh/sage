/**
 * Output validation. Responsibility: check data the server is about to send against its contract.
 * Public: parseOutput, OutputInvalidError.
 * A response that fails its own contract is a server fault (500), never the caller's invalid input
 * (400), so the Zod error is wrapped instead of being thrown as it is.
 */
import type * as z from "zod/mini";

export class OutputInvalidError extends Error {
  constructor(options: { cause: unknown }) {
    super("A response did not match its contract.", options);
    this.name = "OutputInvalidError";
  }
}

export function parseOutput<T extends z.ZodMiniType>(schema: T, value: unknown): z.output<T> {
  const { success, error, data } = schema.safeParse(value);
  if (!success) {
    throw new OutputInvalidError({ cause: error });
  }
  return data;
}
