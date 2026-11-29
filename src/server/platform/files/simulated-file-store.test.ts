import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { createSimulatedFileStore } from "./simulated-file-store";

const directory = await mkdtemp(path.join(os.tmpdir(), "sage-files-"));
const store = createSimulatedFileStore(directory);
afterAll(() => rm(directory, { recursive: true, force: true }));

describe("simulated file store", () => {
  it("stores, reads back and removes bytes under a random key", async () => {
    const key = await store.put(new TextEncoder().encode("hello"));
    expect(new TextDecoder().decode(await store.get(key))).toBe("hello");
    await store.remove(key);
    expect(await store.get(key)).toBeUndefined();
  });

  it("never builds a path from a key that is not one of its own", async () => {
    expect(await store.get("../../etc/passwd")).toBeUndefined();
    await expect(store.remove("../x")).resolves.toBeUndefined();
  });
});
