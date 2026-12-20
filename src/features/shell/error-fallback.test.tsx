import { describe, expect, it } from "vitest";
import { referenceOf } from "./error-fallback";

describe("referenceOf", () => {
  it("shows the digest the server logged", () => {
    expect(referenceOf(Object.assign(new Error("secret"), { digest: "1234567" }))).toBe("1234567");
  });

  it("shows nothing for an error without a digest or a thrown non-error", () => {
    expect(referenceOf(new Error("secret"))).toBeUndefined();
    expect(referenceOf("text")).toBeUndefined();
    expect(referenceOf(null)).toBeUndefined();
    expect(referenceOf({ digest: 42 })).toBeUndefined();
  });
});
