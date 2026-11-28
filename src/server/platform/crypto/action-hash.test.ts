import { describe, expect, it } from "vitest";
import { actionHash, canonicalJson } from "./action-hash";

const base = { toolId: "email.send", toolVersion: 1, input: { to: "a@example.test", body: "hi" } };

describe("action hash", () => {
  it("ignores key order", () => {
    const reordered = { ...base, input: { body: "hi", to: "a@example.test" } };
    expect(actionHash(reordered).equals(actionHash(base))).toBe(true);
  });

  it("changes when any input value changes", () => {
    const changed = { ...base, input: { ...base.input, to: "b@example.test" } };
    expect(actionHash(changed).equals(actionHash(base))).toBe(false);
  });

  it("changes with the tool and with the tool version", () => {
    expect(actionHash({ ...base, toolId: "email.draft" }).equals(actionHash(base))).toBe(false);
    expect(actionHash({ ...base, toolVersion: 2 }).equals(actionHash(base))).toBe(false);
  });

  it("canonicalises nested structures and drops undefined fields", () => {
    expect(canonicalJson({ b: [1, { d: 1, c: undefined }], a: null })).toBe(
      '{"a":null,"b":[1,{"d":1}]}',
    );
  });

  it("is 32 bytes", () => {
    expect(actionHash(base)).toHaveLength(32);
  });
});
