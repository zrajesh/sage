import { describe, expect, it } from "vitest";
import * as z from "zod/mini";
import { ownerProfileSchema, updateOwnerProfileBodySchema } from "./profile";

const firstMessage = (body: unknown) => {
  const { error } = z.partial(ownerProfileSchema).safeParse(body);
  return error?.issues[0]?.message;
};

describe("owner profile schema", () => {
  it("states its own message for every check the Profile card shows", () => {
    expect(firstMessage({ displayName: "" })).toBe("Enter your name.");
    expect(firstMessage({ displayName: "n".repeat(121) })).toBe("Use 120 characters or fewer.");
    expect(firstMessage({ workStart: "9am" })).toBe("Use a time like 09:00.");
  });

  it("trims text and refuses an empty or unknown update", () => {
    expect(updateOwnerProfileBodySchema.parse({ role: "  Writer  " })).toEqual({ role: "Writer" });
    expect(updateOwnerProfileBodySchema.safeParse({}).success).toBe(false);
    expect(updateOwnerProfileBodySchema.safeParse({ role: "x", extra: 1 }).success).toBe(false);
  });
});
