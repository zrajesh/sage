import { describe, expect, it } from "vitest";
import { excerptOf } from "./extraction";

describe("source excerpts", () => {
  it("collapses spacing, withholds secrets and stays short", () => {
    const excerpt = excerptOf(`Call me Sam.\n\npassword: hunter22\n${"word ".repeat(200)}`) ?? "";
    expect(excerpt.startsWith("Call me Sam. [withheld]")).toBe(true);
    expect(excerpt).not.toContain("hunter22");
    expect(excerpt.length).toBeLessThanOrEqual(280);
    expect(excerpt.endsWith("…")).toBe(true);
  });

  it("withholds a whole passphrase and a whole private key block", () => {
    const phrase = excerptOf("My wifi password is correct horse battery staple. I like tea.");
    expect(phrase).toBe("My wifi [withheld]. I like tea.");
    const key = excerptOf("Here: -----BEGIN RSA PRIVATE KEY----- MIIEowIBAAKCAQEA end of text");
    expect(key).toBe("Here: [withheld]");
  });

  it("redacts before shortening, so a secret split by the cut is never shown", () => {
    const card = excerptOf(`card${" ".repeat(1106)}4111 1111 1111 1111`) ?? "";
    expect(card).not.toMatch(/4111/);
    const token = excerptOf(`tok${"\n".repeat(1110)}sk-ABCDEFGHIJKLMNOPQRSTUV`) ?? "";
    expect(token).not.toMatch(/ABCD/);
    const long = excerptOf(`${"word ".repeat(100)}sk-ABCDEFGHIJKLMNOPQRSTUV`) ?? "";
    expect(long).not.toMatch(/sk-|ABCD/);
  });

  it("gives nothing for empty text", () => {
    expect(excerptOf("  \n ")).toBeUndefined();
  });
});
