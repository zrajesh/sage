import { describe, expect, it } from "vitest";
import { createReplyGuard } from "./reply-guard";

describe("createReplyGuard", () => {
  it("holds a conversation until its reply releases it", () => {
    const guard = createReplyGuard();
    const release = guard.claim("c1", (done) => done);
    expect(guard.isActive("c1")).toBe(true);
    expect(guard.isActive("c2")).toBe(false);
    release();
    expect(guard.isActive("c1")).toBe(false);
  });

  it("ignores a second release once a newer reply holds the conversation", () => {
    const guard = createReplyGuard();
    const first = guard.claim("c1", (done) => done);
    first();
    guard.claim("c1", (done) => done);
    first();
    expect(guard.isActive("c1")).toBe(true);
  });

  it("releases the conversation when setting up the reply throws", () => {
    const guard = createReplyGuard();
    expect(() =>
      guard.claim("c1", () => {
        throw new Error("ports failed");
      }),
    ).toThrow("ports failed");
    expect(guard.isActive("c1")).toBe(false);
  });
});
