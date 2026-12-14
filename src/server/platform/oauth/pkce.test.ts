import { describe, expect, it } from "vitest";
import { pkceChallengeOf } from "./pkce";

describe("PKCE challenge", () => {
  it("matches the S256 example of RFC 7636 appendix B", () => {
    expect(pkceChallengeOf("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk")).toBe(
      "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
    );
  });
});
