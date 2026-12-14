import { describe, expect, it } from "vitest";
import { nameUuid, uuidv7 } from "./ids";

describe("uuidv7", () => {
  it("has version 7 and the RFC variant", () => {
    expect(uuidv7()).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
  });

  it("sorts by creation time", () => {
    const earlier = uuidv7(1_700_000_000_000);
    const later = uuidv7(1_700_000_001_000);
    expect(earlier < later).toBe(true);
  });

  it("is unique within the same millisecond", () => {
    const ids = new Set(Array.from({ length: 1000 }, () => uuidv7(1_700_000_000_000)));
    expect(ids.size).toBe(1000);
  });

  it("rises within the same millisecond, in creation order", () => {
    const ids = Array.from({ length: 500 }, () => uuidv7(1_700_000_002_000));
    expect([...ids].sort()).toEqual(ids);
  });

  it("starts a fresh counter when the millisecond changes, even backwards", () => {
    const later = uuidv7(1_700_000_003_000);
    const earlier = uuidv7(1_700_000_000_500);
    expect(earlier < later).toBe(true);
    expect(earlier.slice(14, 18) < "7800").toBe(true);
  });
});

describe("nameUuid", () => {
  it("gives the same version 5 id for the same name and different ids for different names", () => {
    const id = nameUuid("reindex:model-a:version-1");
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(nameUuid("reindex:model-a:version-1")).toBe(id);
    expect(nameUuid("reindex:model-b:version-1")).not.toBe(id);
  });
});
