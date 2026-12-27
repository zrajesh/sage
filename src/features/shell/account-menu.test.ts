import { describe, expect, it } from "vitest";
import { initialsOf } from "./account-menu";

describe("initialsOf", () => {
  it("takes the first letters of the first and last words", () => {
    expect(initialsOf("Ada Byron Lovelace")).toBe("AL");
    expect(initialsOf("  grace   hopper ")).toBe("GH");
  });

  it("uses one letter for one word and a mark for no name", () => {
    expect(initialsOf("synthetic-owner")).toBe("S");
    expect(initialsOf("   ")).toBe("?");
  });

  it("keeps a letter made of several code points whole", () => {
    expect(initialsOf("Émile Zoë")).toBe("ÉZ");
    expect(initialsOf("👩🏽‍💻 Coder")).toBe("👩🏽‍💻C");
  });
});
